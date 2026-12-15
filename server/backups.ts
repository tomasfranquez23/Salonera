import { createHash, randomUUID } from 'node:crypto';
import { backup as sqliteBackup, DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { Store, AppError } from './database.ts';
import { validatePublicSchedule } from './student-files.ts';
interface BackupTable {
    columns: string[];
    rows: (string | number | null)[][];
}
interface BackupFile {
    format: 'fic-salonera-backup';
    version: 1;
    schema: string;
    created_at: string;
    tables: Record<string, BackupTable>;
}
const quoted = (name: string) => '"' + name.replace(/"/g, '""') + '"';
const record = (value: unknown): value is Record<string, any> => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const strings = (value: unknown): value is string[] => Array.isArray(value) && value.every(v => typeof v === 'string');
function validImportPlan(value: Record<string, any>) {
    if (!Number.isSafeInteger(value.year) || value.year < 2000 || value.year > 2200 || !['Par', 'Impar'].includes(value.kind) || !['pending', 'careers', 'master'].includes(value.authority) || !Array.isArray(value.lessons) || !Array.isArray(value.files) || !strings(value.ignored) || !strings(value.comparison))
        return false;
    if (value.files.some((file: unknown) => !record(file) || typeof file.name !== 'string' || typeof file.hash !== 'string' || !strings(file.sheets)))
        return false;
    return value.lessons.every((row: unknown) => record(row) && ['id', 'code', 'name', 'group', 'cycle', 'notes', 'raw_day', 'raw_time', 'raw_room'].every(key => typeof row[key] === 'string') && typeof row.selected === 'boolean' && ['Presencial', 'Virtual', 'Externo'].includes(row.modality) && strings(row.room_ids) && strings(row.warnings) && record(row.career_kinds) && record(row.career_cycles) && Object.values(row.career_kinds).every(v => typeof v === 'string') && Object.values(row.career_cycles).every(v => typeof v === 'string') && ['day', 'start', 'end'].every(key => row[key] === null || Number.isSafeInteger(row[key])) && Array.isArray(row.sources) && row.sources.every((source: unknown) => record(source) && typeof source.file === 'string' && typeof source.sheet === 'string' && Number.isSafeInteger(source.row)));
}
function tableNames(store: Store) { return store.all("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").map(r => r.name as string); }
export function exportBackup(store: Store): BackupFile {
    return store.transaction(() => ({ format: 'fic-salonera-backup', version: 1, schema: store.one("SELECT value FROM meta WHERE key='schema_version'")!.value, created_at: new Date().toISOString(), tables: Object.fromEntries(tableNames(store).map(name => { const columns = store.all(`PRAGMA table_info(${quoted(name)})`).map(r => r.name as string); return [name, { columns, rows: store.all(`SELECT * FROM ${quoted(name)} ORDER BY rowid`).map(row => columns.map(c => row[c])) }]; })) }));
}
function fingerprint(store: Store) { return createHash('sha256').update(JSON.stringify(exportBackup(store).tables)).digest('hex'); }
function nextRevision(store: Store, file: BackupFile) {
    let maximum = 0;
    for (const name of tableNames(store)) {
        const column = file.tables[name].columns.indexOf('revision');
        if (column < 0)
            continue;
        maximum = Math.max(maximum, store.one(`SELECT MAX(revision) AS revision FROM ${quoted(name)}`)?.revision ?? 0);
        for (const row of file.tables[name].rows)
            maximum = Math.max(maximum, row[column] as number);
    }
    if (!Number.isSafeInteger(maximum) || maximum >= Number.MAX_SAFE_INTEGER - 1)
        throw new AppError('El respaldo contiene versiones de registros inválidas.');
    return maximum + 1;
}
function load(store: Store, file: BackupFile) {
    store.transaction(() => {
        store.db.exec('PRAGMA defer_foreign_keys=ON');
        for (const name of tableNames(store))
            store.db.prepare(`DELETE FROM ${quoted(name)}`).run();
        for (const name of tableNames(store)) {
            const { columns, rows } = file.tables[name], insert = store.db.prepare(`INSERT INTO ${quoted(name)} (${columns.map(quoted).join(',')}) VALUES (${columns.map(() => '?').join(',')})`);
            for (const row of rows)
                insert.run(...row);
        }
        if (store.all('PRAGMA foreign_key_check').length)
            throw new AppError('El respaldo contiene relaciones inválidas. No se restauró.');
        const active = store.active();
        if (active && !store.one('SELECT id FROM semesters WHERE id=?', active))
            throw new AppError('El semestre activo del respaldo no existe.');
        for (const semester of store.all('SELECT id FROM semesters'))
            store.state(semester.id);
    });
}
function validate(input: unknown): BackupFile {
    const file = input as BackupFile;
    if (!file || file.format !== 'fic-salonera-backup' || file.version !== 1 || file.schema !== '9' || typeof file.created_at !== 'string' || !Number.isFinite(Date.parse(file.created_at)) || !file.tables || typeof file.tables !== 'object' || Array.isArray(file.tables))
        throw new AppError('Elegí un respaldo completo compatible de Salonera. PDF, Excel y planillas no son respaldos de la aplicación.');
    const memory = new Store(':memory:');
    try {
        const names = tableNames(memory);
        if (JSON.stringify(Object.keys(file.tables).sort()) !== JSON.stringify(names))
            throw new AppError('El respaldo no contiene todas las tablas de la aplicación.');
        let total = 0;
        for (const name of names) {
            const table = file.tables[name], info = memory.all(`PRAGMA table_info(${quoted(name)})`), columns = info.map(r => r.name);
            if (!table || JSON.stringify(table.columns) !== JSON.stringify(columns) || !Array.isArray(table.rows))
                throw new AppError('La estructura del respaldo no es compatible.');
            total += table.rows.length;
            if (total > 250000)
                throw new AppError('El respaldo supera el tamaño admitido.');
            if (table.rows.some(row => !Array.isArray(row) || row.length !== columns.length || row.some(v => v !== null && typeof v !== 'string' && (typeof v !== 'number' || !Number.isFinite(v)))))
                throw new AppError('El respaldo contiene valores inválidos.');
            for (const row of table.rows)
                for (let i = 0; i < columns.length; i++) {
                    const value = row[i];
                    if (value === null)
                        continue;
                    if (info[i].type === 'INTEGER' && !Number.isSafeInteger(value) || info[i].type === 'TEXT' && typeof value !== 'string')
                        throw new AppError('El respaldo contiene tipos de datos inválidos.');
                    if (columns[i].endsWith('_json')) {
                        const parsed = JSON.parse(value as string);
                        if (columns[i] === 'sources_json' && !Array.isArray(parsed))
                            throw new AppError('El respaldo contiene referencias inválidas.');
                        if (['snapshot_json', 'payload_json', 'details_json', 'summary_json', 'issue_json', 'response_json'].includes(columns[i]) && (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)))
                            throw new AppError('El respaldo contiene registros incompletos.');
                        if (name === 'publications' && columns[i] === 'snapshot_json')
                            validatePublicSchedule(parsed);
                        if (name === 'distribution_imports' && columns[i] === 'payload_json' && !validImportPlan(parsed))
                            throw new AppError('El respaldo contiene propuestas de importación inválidas.');
                        if (name === 'semester_expected' && columns[i] === 'details_json' && (!strings(parsed.career_ids) || !record(parsed.career_kinds) || !record(parsed.career_cycles)))
                            throw new AppError('El respaldo contiene materias pendientes inválidas.');
                        if (name === 'catalog_issues' && columns[i] === 'issue_json' && (typeof parsed.description !== 'string' || !Array.isArray(parsed.rows) || parsed.rows.some((r: unknown) => !record(r) || ['code', 'name', 'section'].some(key => typeof r[key] !== 'string'))))
                            throw new AppError('El respaldo contiene revisiones de catálogo inválidas.');
                    }
                }
            const revision = columns.indexOf('revision');
            if (revision >= 0 && table.rows.some(row => !Number.isSafeInteger(row[revision]) || (row[revision] as number) < 1))
                throw new AppError('El respaldo contiene versiones de registros inválidas.');
        }
        memory.db.exec('PRAGMA trusted_schema=OFF');
        load(memory, file);
        if (memory.one("SELECT value FROM meta WHERE key='schema_version'")?.value !== '9')
            throw new AppError('La versión interna del respaldo no es compatible.');
        return file;
    }
    catch (error) {
        if (error instanceof AppError)
            throw error;
        throw new AppError('El archivo está incompleto o contiene datos inválidos. No se restauró nada.');
    }
    finally {
        memory.close();
    }
}
function summary(file: BackupFile) { return { created_at: file.created_at, catalog: file.tables.academic_catalog.rows.length, semesters: file.tables.semesters.rows.length, classes: file.tables.meetings.rows.length, teachers: file.tables.teachers.rows.length, rooms: file.tables.rooms.rows.length }; }
export function previewBackup(store: Store, input: unknown) { const file = validate(input); return { ...summary(file), current_fingerprint: fingerprint(store) }; }
export async function restoreBackup(store: Store, data: Record<string, any>) {
    if (data.confirm !== true)
        throw new AppError('Confirmá que querés reemplazar los datos de la aplicación.');
    const file = validate(data.backup);
    if (data.current_fingerprint !== fingerprint(store))
        throw new AppError('Los datos cambiaron desde la vista previa. Volvé a revisar el respaldo.', 409);
    const filename = store.one('PRAGMA database_list')?.file;
    if (!filename)
        throw new AppError('No se puede crear el respaldo previo. No se reemplazó ningún dato.');
    const directory = resolve(process.env.SALONERA_BACKUP_DIR ?? resolve(dirname(filename), '..', 'backups'));
    mkdirSync(directory, { recursive: true });
    const previous = resolve(directory, 'antes-restaurar-' + randomUUID() + '.sqlite');
    await sqliteBackup(store.db, previous);
    const copy = new DatabaseSync(previous, { readOnly: true });
    try {
        if (copy.prepare('PRAGMA integrity_check').get()!.integrity_check !== 'ok')
            throw new AppError('Falló la comprobación del respaldo previo.');
    }
    finally {
        copy.close();
    }
    return store.transaction(() => {
        if (data.current_fingerprint !== fingerprint(store))
            throw new AppError('Los datos cambiaron durante la confirmación. No se restauró el respaldo.', 409);
        const revision = nextRevision(store, file);
        load(store, file);
        for (const name of tableNames(store))
            if (file.tables[name].columns.includes('revision'))
                store.db.prepare(`UPDATE ${quoted(name)} SET revision=?`).run(revision);
        store.audit('backup', 'restore', 'restore', null, { ...summary(file), previous_backup: previous });
        return { restored: true, ...summary(file) };
    });
}
