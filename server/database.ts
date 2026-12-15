import { DatabaseSync } from 'node:sqlite';
import { randomUUID, createHash } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { mkdirSync } from 'node:fs';
import { DAYS } from '../src/types.ts';
import type { State, Subject, Commission, Meeting, Room, Teacher, Entity, SubjectStatus } from '../src/types.ts';
import { findConflicts, roomProblem } from '../src/conflicts.ts';
import { ficRooms } from './fic-rooms.ts';
import { onGrid } from '../src/scheduling.ts';
import { normalizeName } from './catalog-import.ts';
import { validClassUrl } from '../src/locations.ts';
import { canonicalGroup } from '../src/groups.ts';
import { editedActualTimes, reservationBounds } from '../src/class-times.ts';
import { inactiveStatus } from '../src/teaching.ts';
import type { CatalogAnalysis, CatalogIssue } from './catalog-import.ts';
import { catalogCurriculum, saveCatalogCurriculum, seedCatalogCurriculum } from './catalog-curriculum.ts';
import { periodPosition, classificationReady, referenceData } from '../src/period-curriculum.ts';
export class AppError extends Error {
    status: number;
    constructor(message: string, status = 400) { super(message); this.status = status; }
}
type Row = Record<string, any>;
export class Store {
    db: DatabaseSync;
    transactionDepth = 0;
    constructor(filename: string) {
        if (filename !== ':memory:')
            mkdirSync(dirname(resolve(filename)), { recursive: true });
        this.db = new DatabaseSync(filename);
        this.db.exec(`PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS careers (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE);
      CREATE TABLE IF NOT EXISTS semesters (id TEXT PRIMARY KEY, year INTEGER NOT NULL CHECK(year BETWEEN 2000 AND 2200), kind TEXT NOT NULL CHECK(kind IN ('Par','Impar')), demo INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE(year,kind,demo));
      CREATE TABLE IF NOT EXISTS academics (id TEXT PRIMARY KEY);
      CREATE TABLE IF NOT EXISTS teachers (id TEXT PRIMARY KEY, name TEXT NOT NULL, notes TEXT NOT NULL DEFAULT '', revision INTEGER NOT NULL DEFAULT 1);
      CREATE TABLE IF NOT EXISTS rooms (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, floor TEXT NOT NULL, capacity INTEGER NOT NULL CHECK(capacity>=0), notes TEXT NOT NULL DEFAULT '', revision INTEGER NOT NULL DEFAULT 1);
      CREATE TABLE IF NOT EXISTS semester_rooms (semester_id TEXT NOT NULL REFERENCES semesters(id), room_id TEXT NOT NULL REFERENCES rooms(id), active INTEGER NOT NULL DEFAULT 1, PRIMARY KEY(semester_id,room_id));
      CREATE TABLE IF NOT EXISTS room_restrictions (id TEXT PRIMARY KEY, semester_id TEXT NOT NULL REFERENCES semesters(id), room_id TEXT NOT NULL REFERENCES rooms(id), day INTEGER NOT NULL CHECK(day BETWEEN 0 AND 5), start INTEGER NOT NULL, end INTEGER NOT NULL, notes TEXT NOT NULL DEFAULT '', CHECK(start>=480 AND end<=1380 AND start<end));
      CREATE TABLE IF NOT EXISTS subjects (id TEXT PRIMARY KEY, semester_id TEXT NOT NULL REFERENCES semesters(id), academic_id TEXT NOT NULL REFERENCES academics(id), code TEXT NOT NULL, name TEXT NOT NULL, cycle TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('Obligatoria','Optativa')), notes TEXT NOT NULL DEFAULT '', revision INTEGER NOT NULL DEFAULT 1, UNIQUE(semester_id,academic_id));
      CREATE TABLE IF NOT EXISTS subject_careers (subject_id TEXT NOT NULL REFERENCES subjects(id) ON DELETE CASCADE, career_id TEXT NOT NULL REFERENCES careers(id), PRIMARY KEY(subject_id,career_id));
      CREATE TABLE IF NOT EXISTS subject_teachers (subject_id TEXT NOT NULL REFERENCES subjects(id) ON DELETE CASCADE, teacher_id TEXT NOT NULL REFERENCES teachers(id), PRIMARY KEY(subject_id,teacher_id));
      CREATE TABLE IF NOT EXISTS commissions (id TEXT PRIMARY KEY, subject_id TEXT NOT NULL REFERENCES subjects(id) ON DELETE CASCADE, name TEXT NOT NULL, notes TEXT NOT NULL DEFAULT '', revision INTEGER NOT NULL DEFAULT 1, UNIQUE(subject_id,name));
      CREATE TABLE IF NOT EXISTS commission_teachers (commission_id TEXT NOT NULL REFERENCES commissions(id) ON DELETE CASCADE, teacher_id TEXT NOT NULL REFERENCES teachers(id), PRIMARY KEY(commission_id,teacher_id));
      CREATE TABLE IF NOT EXISTS meetings (id TEXT PRIMARY KEY, commission_id TEXT NOT NULL REFERENCES commissions(id) ON DELETE CASCADE, day INTEGER NOT NULL CHECK(day BETWEEN 0 AND 5), room_id TEXT NOT NULL REFERENCES rooms(id), start INTEGER NOT NULL, end INTEGER NOT NULL, notes TEXT NOT NULL DEFAULT '', revision INTEGER NOT NULL DEFAULT 1, CHECK(start>=480 AND end<=1380 AND start<end));
      CREATE TABLE IF NOT EXISTS meeting_teachers (meeting_id TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE, teacher_id TEXT NOT NULL REFERENCES teachers(id), PRIMARY KEY(meeting_id,teacher_id));
      CREATE TABLE IF NOT EXISTS audit (id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, entity_id TEXT NOT NULL, action TEXT NOT NULL, before_json TEXT, after_json TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
      CREATE TABLE IF NOT EXISTS reservation_requests (id TEXT PRIMARY KEY, payload_hash TEXT NOT NULL, response_json TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS academic_catalog (academic_id TEXT PRIMARY KEY REFERENCES academics(id), code TEXT NOT NULL UNIQUE COLLATE NOCASE, name TEXT NOT NULL, sources_json TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS catalog_imports (source_hash TEXT PRIMARY KEY, name TEXT NOT NULL, summary_json TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
      CREATE TABLE IF NOT EXISTS catalog_issues (id TEXT PRIMARY KEY, source_hash TEXT NOT NULL REFERENCES catalog_imports(source_hash), issue_json TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS meetings_room_day ON meetings(room_id,day,start,end);
      CREATE INDEX IF NOT EXISTS subjects_semester ON subjects(semester_id);
    `);
        this.db.prepare("INSERT OR IGNORE INTO meta VALUES ('schema_version','1')").run();
        const version = this.one("SELECT value FROM meta WHERE key='schema_version'")!.value;
        if (!['1', '2', '3', '4', '5', '6', '7', '8', '9'].includes(version)) {
            this.db.close();
            throw new Error('Versión de base de datos no compatible.');
        }
        this.db.exec('PRAGMA foreign_keys=OFF');
        this.transaction(() => {
            if (!this.all('PRAGMA table_info(subject_careers)').some(c => c.name === 'kind')) {
                this.db.exec("ALTER TABLE subject_careers ADD COLUMN kind TEXT NOT NULL DEFAULT 'Obligatoria' CHECK(kind IN ('Obligatoria','Optativa'))");
                this.db.exec('UPDATE subject_careers SET kind=(SELECT kind FROM subjects WHERE subjects.id=subject_careers.subject_id)');
            }
            for (const [table, column, definition] of [['rooms', 'retired', 'INTEGER NOT NULL DEFAULT 0'], ['academic_catalog', 'revision', 'INTEGER NOT NULL DEFAULT 1']])
                if (!this.all(`PRAGMA table_info(${table})`).some(c => c.name === column))
                    this.db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
            if (!this.all('PRAGMA table_info(meetings)').some(c => c.name === 'modality')) {
                this.db.exec(`CREATE TABLE meetings_v5 (id TEXT PRIMARY KEY,commission_id TEXT NOT NULL REFERENCES commissions(id) ON DELETE CASCADE,day INTEGER NOT NULL CHECK(day BETWEEN 0 AND 5),room_id TEXT REFERENCES rooms(id),start INTEGER NOT NULL,end INTEGER NOT NULL,notes TEXT NOT NULL DEFAULT '',revision INTEGER NOT NULL DEFAULT 1,modality TEXT NOT NULL DEFAULT 'Presencial' CHECK(modality IN ('Presencial','Virtual')),CHECK(start>=480 AND end<=1380 AND start<end),CHECK((modality='Virtual' AND room_id IS NULL) OR (modality='Presencial' AND room_id IS NOT NULL)));
          INSERT INTO meetings_v5(id,commission_id,day,room_id,start,end,notes,revision) SELECT id,commission_id,day,room_id,start,end,notes,revision FROM meetings;
          DROP TABLE meetings; ALTER TABLE meetings_v5 RENAME TO meetings;
          CREATE INDEX meetings_room_day ON meetings(room_id,day,start,end);`);
            }
            this.db.exec(`CREATE TABLE IF NOT EXISTS meeting_rooms(meeting_id TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,room_id TEXT NOT NULL REFERENCES rooms(id),PRIMARY KEY(meeting_id,room_id));
        INSERT OR IGNORE INTO meeting_rooms SELECT id,room_id FROM meetings WHERE room_id IS NOT NULL;
        CREATE TABLE IF NOT EXISTS distribution_imports(id TEXT PRIMARY KEY,payload_json TEXT NOT NULL,revision INTEGER NOT NULL DEFAULT 1,semester_id TEXT REFERENCES semesters(id),created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
        CREATE TABLE IF NOT EXISTS publications(id TEXT PRIMARY KEY,semester_id TEXT NOT NULL REFERENCES semesters(id),snapshot_json TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);`);
            if (!this.all('PRAGMA table_info(subject_careers)').some(c => c.name === 'cycle'))
                this.db.exec("ALTER TABLE subject_careers ADD COLUMN cycle TEXT NOT NULL DEFAULT ''; UPDATE subject_careers SET cycle=(SELECT cycle FROM subjects WHERE subjects.id=subject_careers.subject_id)");
            if (!this.all('PRAGMA table_info(meetings)').some(c => c.name === 'virtual_url')) {
                this.db.exec(`CREATE TABLE meetings_v6 (id TEXT PRIMARY KEY,commission_id TEXT NOT NULL REFERENCES commissions(id) ON DELETE CASCADE,day INTEGER NOT NULL CHECK(day BETWEEN 0 AND 5),room_id TEXT REFERENCES rooms(id),start INTEGER NOT NULL,end INTEGER NOT NULL,notes TEXT NOT NULL DEFAULT '',revision INTEGER NOT NULL DEFAULT 1,modality TEXT NOT NULL DEFAULT 'Presencial' CHECK(modality IN ('Presencial','Virtual','Externo')),virtual_url TEXT NOT NULL DEFAULT '',external_location TEXT NOT NULL DEFAULT '',special_room_use INTEGER NOT NULL DEFAULT 0 CHECK(special_room_use IN (0,1)),CHECK(start>=480 AND end<=1380 AND start<end),CHECK((modality IN ('Virtual','Externo') AND room_id IS NULL) OR (modality='Presencial' AND room_id IS NOT NULL)));
          INSERT INTO meetings_v6(id,commission_id,day,room_id,start,end,notes,revision,modality) SELECT id,commission_id,day,room_id,start,end,notes,revision,modality FROM meetings;
          DROP TABLE meetings; ALTER TABLE meetings_v6 RENAME TO meetings;
          CREATE INDEX meetings_room_day ON meetings(room_id,day,start,end);`);
            }
            for (const [table, column, definition] of [['rooms', 'special_use', 'INTEGER NOT NULL DEFAULT 0'], ['academic_catalog', 'notes', "TEXT NOT NULL DEFAULT ''"], ['subject_careers', 'orientation_seminar', 'INTEGER NOT NULL DEFAULT 0']])
                if (!this.all(`PRAGMA table_info(${table})`).some(c => c.name === column))
                    this.db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
            if (Number(version) < 6) {
                this.db.prepare("UPDATE rooms SET special_use=1,notes='Uso exclusivo de clases que necesitan el laboratorio de restauración.',revision=revision+1 WHERE name='Lab. de restauración'").run();
                this.db.prepare("UPDATE semester_rooms SET active=1 WHERE room_id IN (SELECT id FROM rooms WHERE name='Lab. de restauración' AND retired=0)").run();
            }
            this.db.exec("CREATE TABLE IF NOT EXISTS semester_subject_status(year INTEGER NOT NULL CHECK(year BETWEEN 2000 AND 2200),kind TEXT NOT NULL CHECK(kind IN ('Par','Impar')),academic_id TEXT NOT NULL REFERENCES academics(id),not_taught INTEGER NOT NULL DEFAULT 0 CHECK(not_taught IN (0,1)),reason TEXT NOT NULL DEFAULT '',revision INTEGER NOT NULL DEFAULT 1,PRIMARY KEY(year,kind,academic_id))");
            for (const [table, column, definition] of [['meetings', 'actual_start', 'INTEGER'], ['meetings', 'actual_end', 'INTEGER'], ['subject_careers', 'curricular_semester', 'INTEGER CHECK(curricular_semester BETWEEN 1 AND 8)'], ['semester_subject_status', 'pending', 'INTEGER NOT NULL DEFAULT 0 CHECK(pending IN (0,1))'], ['semester_subject_status', 'previous_reason', "TEXT NOT NULL DEFAULT ''"]])
                if (!this.all(`PRAGMA table_info(${table})`).some(c => c.name === column))
                    this.db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
            this.db.exec(`CREATE TABLE IF NOT EXISTS conflict_approvals(semester_id TEXT NOT NULL REFERENCES semesters(id) ON DELETE CASCADE,key TEXT NOT NULL,fingerprint TEXT NOT NULL,reason TEXT NOT NULL,PRIMARY KEY(semester_id,key));
        CREATE TABLE IF NOT EXISTS schedule_rules(academic_id TEXT NOT NULL REFERENCES academics(id),kind TEXT NOT NULL CHECK(kind IN ('Par','Impar')),parity INTEGER NOT NULL CHECK(parity IN (0,1)),group_name TEXT NOT NULL DEFAULT '',day INTEGER CHECK(day BETWEEN 0 AND 5),start INTEGER,end INTEGER,revision INTEGER NOT NULL DEFAULT 1,PRIMARY KEY(academic_id,kind,parity));
        CREATE TABLE IF NOT EXISTS academic_aliases(code TEXT PRIMARY KEY COLLATE NOCASE,academic_id TEXT NOT NULL REFERENCES academics(id),source TEXT NOT NULL);`);
            this.db.exec('CREATE TABLE IF NOT EXISTS semester_expected(semester_id TEXT NOT NULL REFERENCES semesters(id) ON DELETE CASCADE,academic_id TEXT NOT NULL REFERENCES academics(id),details_json TEXT NOT NULL,PRIMARY KEY(semester_id,academic_id))');
            this.db.exec(`CREATE TABLE IF NOT EXISTS catalog_curriculum(academic_id TEXT NOT NULL REFERENCES academic_catalog(academic_id) ON DELETE CASCADE,career_id TEXT NOT NULL REFERENCES careers(id),kind TEXT CHECK(kind IN ('Obligatoria','Optativa')),curricular_semester INTEGER CHECK(curricular_semester BETWEEN 1 AND 8),review_reason TEXT NOT NULL DEFAULT '',source_label TEXT NOT NULL DEFAULT '',PRIMARY KEY(academic_id,career_id));`);
            if (!this.all('PRAGMA table_info(subjects)').some(c => c.name === 'period_exception'))
                this.db.exec('ALTER TABLE subjects ADD COLUMN period_exception INTEGER NOT NULL DEFAULT 0 CHECK(period_exception IN (0,1))');
            if (!this.all('PRAGMA table_info(subjects)').some(c => c.name === 'curriculum_ack'))
                this.db.exec("ALTER TABLE subjects ADD COLUMN curriculum_ack TEXT NOT NULL DEFAULT ''");
            if (Number(version) < 9)
                seedCatalogCurriculum(this);
            this.db.prepare("UPDATE meta SET value='9' WHERE key='schema_version'").run();
        });
        this.db.exec('PRAGMA foreign_keys=ON');
        for (const [id, name] of [['com', 'Comunicación'], ['bib', 'Bibliotecología'], ['arc', 'Archivología']])
            this.db.prepare('INSERT OR IGNORE INTO careers VALUES (?,?)').run(id, name);
    }
    close() { this.db.close(); }
    all(sql: string, ...args: any[]): Row[] { return this.db.prepare(sql).all(...args) as Row[]; }
    one(sql: string, ...args: any[]): Row | undefined { return this.db.prepare(sql).get(...args) as Row | undefined; }
    transaction<T>(fn: () => T): T {
        if (this.transactionDepth > 0)
            return fn();
        this.db.exec('BEGIN IMMEDIATE');
        this.transactionDepth++;
        try {
            const result = fn();
            this.db.exec('COMMIT');
            return result;
        }
        catch (error) {
            this.db.exec('ROLLBACK');
            throw error;
        }
        finally {
            this.transactionDepth--;
        }
    }
    active(): string { return this.one("SELECT value FROM meta WHERE key='active_semester'")?.value ?? ''; }
    statusesForPeriod(year: number, kind: string): SubjectStatus[] {
        return this.all(`SELECT st.*,coalesce(c.code,(SELECT s.code FROM subjects s JOIN semesters se ON se.id=s.semester_id WHERE s.academic_id=st.academic_id AND se.year=st.year AND se.kind=st.kind LIMIT 1),'') AS code,coalesce(c.name,(SELECT s.name FROM subjects s JOIN semesters se ON se.id=s.semester_id WHERE s.academic_id=st.academic_id AND se.year=st.year AND se.kind=st.kind LIMIT 1),'Materia') AS name FROM semester_subject_status st LEFT JOIN academic_catalog c ON c.academic_id=st.academic_id WHERE st.year=? AND st.kind=? ORDER BY name`, year, kind) as SubjectStatus[];
    }
    statusesForSemester(id: string): SubjectStatus[] {
        const semester = this.one('SELECT year,kind,demo FROM semesters WHERE id=?', id);
        return semester && !semester.demo ? this.statusesForPeriod(semester.year, semester.kind) : [];
    }
    setSubjectStatus(data: Row) {
        return this.transaction(() => {
            const year = integer(data.year, 'Año', 2000, 2200), kind = data.kind;
            if (!['Par', 'Impar'].includes(kind) || ![true, false, 0, 1].includes(data.not_taught))
                throw new AppError('Estado de dictado inválido.');
            const academic = text(data.academic_id, 'Materia'), known = this.one('SELECT academic_id FROM academic_catalog WHERE academic_id=?', academic) ?? this.one('SELECT s.academic_id FROM subjects s JOIN semesters se ON se.id=s.semester_id WHERE s.academic_id=? AND se.year=? AND se.kind=? AND se.demo=0', academic, year, kind);
            if (!known)
                throw new AppError('La materia no existe en el catálogo ni en este semestre.', 404);
            const before = this.one('SELECT * FROM semester_subject_status WHERE year=? AND kind=? AND academic_id=?', year, kind, academic);
            if (data.revision !== (before?.revision ?? 0))
                throw new AppError('El estado de esta materia cambió en otra ventana. Cerrá y volvé a abrir la decisión.', 409);
            if (data.pending !== undefined && ![true, false, 0, 1].includes(data.pending))
                throw new AppError('Estado pendiente inválido.');
            const pending = data.pending ? 1 : 0, notTaught = data.not_taught ? 1 : 0;
            if (pending && notTaught)
                throw new AppError('Elegí un único estado de dictado.');
            const reason = text(data.reason ?? before?.reason ?? '', 'Motivo público o resolución', !notTaught, 2000);
            const semester = this.one('SELECT id FROM semesters WHERE year=? AND kind=? AND demo=0', year, kind);
            const previousConflicts = semester ? findConflicts(this.state(semester.id)) : [];
            this.db.prepare('INSERT INTO semester_subject_status(year,kind,academic_id,not_taught,reason,pending) VALUES (?,?,?,?,?,?) ON CONFLICT(year,kind,academic_id) DO UPDATE SET not_taught=excluded.not_taught,reason=excluded.reason,pending=excluded.pending,revision=revision+1').run(year, kind, academic, notTaught, reason, pending);
            const introduced = semester ? findConflicts(this.state(semester.id)).filter(c => !previousConflicts.some(p => p.key === c.key)) : [];
            const unavailable = introduced.find(c => c.type === 'Disponibilidad');
            if (!notTaught && unavailable)
                throw new AppError(`No se puede reactivar: ${unavailable.message} Corregí sus horarios conservados desde Materias antes de reactivarla.`, 409);
            if (!notTaught && introduced.length && data.accept_conflicts !== true)
                throw new AppError(`Reactivar la materia genera ${introduced.length} conflicto${introduced.length === 1 ? '' : 's'}: ${introduced.map(c => c.message).join(' ')} Podés conservarlos explícitamente para revisarlos en la salonera.`, 409);
            const after = this.statusesForPeriod(year, kind).find(s => s.academic_id === academic)!;
            this.audit('subject-status', academic, 'update', before ?? null, after);
            return { status: after, conflicts: introduced };
        });
    }
    setActive(id: string) {
        if (!this.one('SELECT id FROM semesters WHERE id=?', id))
            throw new AppError('El semestre no existe.', 404);
        this.db.prepare("INSERT INTO meta VALUES ('active_semester',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(id);
    }
    createSemester(data: Row): Row {
        const year = integer(data.year, 'Año', 2000, 2200);
        if (!['Par', 'Impar'].includes(data.kind))
            throw new AppError('Elegí Par o Impar.');
        if (this.one('SELECT id FROM semesters WHERE year=? AND kind=? AND demo=0', year, data.kind))
            throw new AppError('Ya existe una distribución para ese período.', 409);
        return this.transaction(() => {
            const source = data.source_id ? this.one('SELECT * FROM semesters WHERE id=? AND demo=0', text(data.source_id, 'Distribución de origen')) : undefined;
            if (data.source_id && !source)
                throw new AppError('La distribución de origen no existe.');
            const id = randomUUID();
            this.db.prepare('INSERT INTO semesters(id,year,kind) VALUES (?,?,?)').run(id, year, data.kind);
            this.db.prepare('INSERT INTO semester_rooms(semester_id,room_id,active) SELECT ?,id,1-retired FROM rooms').run(id);
            this.defaultRoomRules(id);
            if (source)
                this.copyDistribution(source.id, id);
            this.setActive(id);
            const catalog = data.populate_catalog === true ? this.populateSemester(id) : { added: 0, pending: 0 };
            this.audit('semesters', id, 'create', null, { id, year, kind: data.kind, source_id: source?.id ?? null });
            return { ...this.one('SELECT * FROM semesters WHERE id=?', id)!, catalog_added: catalog.added, catalog_pending: catalog.pending };
        });
    }
    workspace(): State {
        return this.transaction(() => {
            const id = this.active(), period = this.one('SELECT demo FROM semesters WHERE id=?', id);
            const result = period && !period.demo ? this.populateSemester(id, true) : undefined;
            return { ...this.state(id), catalog_sync_issues: result?.issues ?? [] };
        });
    }
    populateSemester(id: string, automatic = false) {
        return this.transaction(() => {
            const state = this.state(id), period = state.semesters.find(s => s.id === id);
            if (!period || period.demo)
                throw new AppError('Elegí un semestre de trabajo.');
            const removed = new Set(this.all("SELECT json_extract(after_json,'$.academic_id') AS academic_id FROM audit WHERE entity='period-subject' AND action='remove' AND json_valid(after_json) AND json_extract(after_json,'$.semester_id')=?", id).map(row => row.academic_id));
            let added = 0;
            const issues: {
                academic_id: string;
                message: string;
            }[] = [];
            for (const entry of state.catalog) {
                if (removed.has(entry.academic_id) || state.subjects.some(s => s.academic_id === entry.academic_id) || !classificationReady(entry) || periodPosition(entry, period.kind, undefined, period.year) !== 'current')
                    continue;
                if (automatic && state.subjects.some(s => s.code.toLocaleLowerCase('es') === entry.code.toLocaleLowerCase('es'))) {
                    issues.push({ academic_id: entry.academic_id, message: `${entry.code} · ${entry.name}: el código ya está usado por otra materia del semestre. Revisá ambas fichas.` });
                    continue;
                }
                this.save('subjects', { semester_id: id, catalog_id: entry.academic_id, ...referenceData(entry, period.kind), teacher_ids: [] });
                added++;
            }
            const pending = state.catalog.filter(c => !classificationReady(c) && periodPosition(c, period.kind, undefined, period.year) !== 'other').length;
            if (added || !automatic)
                this.audit('period-subject', id, automatic ? 'sync-from-catalog' : 'prepare-from-catalog', null, { semester_id: id, added, pending });
            return { added, pending, issues };
        });
    }
    copyDistribution(source: string, target: string) {
        this.db.prepare('INSERT INTO semester_expected SELECT ?,academic_id,details_json FROM semester_expected WHERE semester_id=?').run(target, source);
        const origin = this.one('SELECT year,kind FROM semesters WHERE id=?', source)!, destination = this.one('SELECT year,kind FROM semesters WHERE id=?', target)!;
        this.db.prepare("INSERT OR IGNORE INTO semester_subject_status(year,kind,academic_id,not_taught,pending,reason,previous_reason) SELECT ?,?,academic_id,0,CASE WHEN not_taught=1 OR pending=1 THEN 1 ELSE 0 END,CASE WHEN not_taught=1 OR pending=1 THEN '' ELSE reason END,CASE WHEN reason<>'' THEN reason ELSE previous_reason END FROM semester_subject_status WHERE year=? AND kind=?").run(destination.year, destination.kind, origin.year, origin.kind);
        this.db.prepare('DELETE FROM room_restrictions WHERE semester_id=?').run(target);
        for (const r of this.all('SELECT * FROM room_restrictions WHERE semester_id=?', source))
            this.db.prepare('INSERT INTO room_restrictions VALUES (?,?,?,?,?,?,?)').run(randomUUID(), target, r.room_id, r.day, r.start, r.end, r.notes);
        for (const r of this.all('SELECT * FROM semester_rooms WHERE semester_id=?', source))
            this.db.prepare('UPDATE semester_rooms SET active=? WHERE semester_id=? AND room_id=?').run(r.active, target, r.room_id);
        for (const s of this.all('SELECT * FROM subjects WHERE semester_id=?', source)) {
            const sid = randomUUID();
            this.db.prepare('INSERT INTO subjects(id,semester_id,academic_id,code,name,cycle,kind,notes) VALUES (?,?,?,?,?,?,?,?)').run(sid, target, s.academic_id, s.code, s.name, s.cycle, s.kind, s.notes);
            this.db.prepare('INSERT INTO subject_careers(subject_id,career_id,kind,cycle,orientation_seminar,curricular_semester) SELECT ?,career_id,kind,cycle,orientation_seminar,curricular_semester FROM subject_careers WHERE subject_id=?').run(sid, s.id);
            this.db.prepare('INSERT INTO subject_teachers SELECT ?,teacher_id FROM subject_teachers WHERE subject_id=?').run(sid, s.id);
            for (const c of this.all('SELECT * FROM commissions WHERE subject_id=?', s.id)) {
                const cid = randomUUID();
                this.db.prepare('INSERT INTO commissions(id,subject_id,name,notes) VALUES (?,?,?,?)').run(cid, sid, c.name, c.notes);
                this.db.prepare('INSERT INTO commission_teachers SELECT ?,teacher_id FROM commission_teachers WHERE commission_id=?').run(cid, c.id);
                for (const m of this.all('SELECT * FROM meetings WHERE commission_id=?', c.id)) {
                    const mid = randomUUID();
                    this.db.prepare('INSERT INTO meetings(id,commission_id,day,room_id,start,end,notes,modality,virtual_url,external_location,special_room_use,actual_start,actual_end) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)').run(mid, cid, m.day, m.room_id, m.start, m.end, m.notes, m.modality, m.virtual_url, m.external_location, m.special_room_use, m.actual_start, m.actual_end);
                    this.db.prepare('INSERT INTO meeting_teachers SELECT ?,teacher_id FROM meeting_teachers WHERE meeting_id=?').run(mid, m.id);
                    this.db.prepare('INSERT INTO meeting_rooms SELECT ?,room_id FROM meeting_rooms WHERE meeting_id=?').run(mid, m.id);
                }
            }
        }
    }
    refs(table: string, field: string, id: string, target: string): string[] { return this.all(`SELECT ${target} AS id FROM ${table} WHERE ${field}=?`, id).map(r => r.id); }
    hydrate(entity: Entity, row: Row): Row {
        if (entity === 'subjects')
            return { ...row, career_ids: this.refs('subject_careers', 'subject_id', row.id, 'career_id'), career_kinds: Object.fromEntries(this.all('SELECT career_id,kind FROM subject_careers WHERE subject_id=?', row.id).map(c => [c.career_id, c.kind])), career_cycles: Object.fromEntries(this.all('SELECT career_id,cycle FROM subject_careers WHERE subject_id=?', row.id).map(c => [c.career_id, c.cycle || row.cycle])), career_semesters: Object.fromEntries(this.all('SELECT career_id,curricular_semester FROM subject_careers WHERE subject_id=?', row.id).map(c => [c.career_id, c.curricular_semester])), career_orientation_seminars: Object.fromEntries(this.all('SELECT career_id,orientation_seminar FROM subject_careers WHERE subject_id=?', row.id).map(c => [c.career_id, Boolean(c.orientation_seminar)])), teacher_ids: this.refs('subject_teachers', 'subject_id', row.id, 'teacher_id') };
        if (entity === 'commissions')
            return { ...row, teacher_ids: this.refs('commission_teachers', 'commission_id', row.id, 'teacher_id') };
        if (entity === 'meetings')
            return { ...row, room_ids: this.refs('meeting_rooms', 'meeting_id', row.id, 'room_id'), teacher_ids: this.refs('meeting_teachers', 'meeting_id', row.id, 'teacher_id') };
        return row;
    }
    state(semester = this.active()): State {
        const subjects = this.all('SELECT * FROM subjects WHERE semester_id=? ORDER BY name', semester).map(s => this.hydrate('subjects', s));
        const commissions = this.all('SELECT c.* FROM commissions c JOIN subjects s ON s.id=c.subject_id WHERE s.semester_id=? ORDER BY c.name', semester).map(c => this.hydrate('commissions', c));
        const meetings = this.all('SELECT m.* FROM meetings m JOIN commissions c ON c.id=m.commission_id JOIN subjects s ON s.id=c.subject_id WHERE s.semester_id=? ORDER BY m.day,m.start', semester).map(m => this.hydrate('meetings', m));
        return {
            semesters: this.all('SELECT * FROM semesters WHERE demo=0 ORDER BY year DESC,kind') as any,
            active_semester: semester, careers: this.all('SELECT * FROM careers') as any,
            rooms: this.all('SELECT r.*,coalesce(sr.active,0) AS active FROM rooms r LEFT JOIN semester_rooms sr ON sr.room_id=r.id AND sr.semester_id=? WHERE r.retired=0 ORDER BY r.floor,r.name', semester).map(r => ({ ...r, restrictions: this.all('SELECT day,start,end,notes FROM room_restrictions WHERE semester_id=? AND room_id=? ORDER BY day,start', semester, r.id) })) as Room[],
            teachers: this.all("SELECT * FROM teachers WHERE notes<>'Docente ficticio de demostración.' ORDER BY name") as Teacher[],
            subjects: subjects as Subject[], commissions: commissions as Commission[], meetings: meetings as Meeting[],
            history: this.recentHistory(semester) as any,
            subject_statuses: this.statusesForSemester(semester),
            expected_courses: this.all('SELECT e.*,c.code,c.name FROM semester_expected e JOIN academic_catalog c ON c.academic_id=e.academic_id WHERE e.semester_id=? AND NOT EXISTS(SELECT 1 FROM subjects s WHERE s.semester_id=e.semester_id AND s.academic_id=e.academic_id)', semester).map(e => ({ ...JSON.parse(e.details_json), academic_id: e.academic_id, code: e.code, name: e.name })),
            conflict_approvals: this.all('SELECT key,fingerprint,reason FROM conflict_approvals WHERE semester_id=?', semester) as any,
            schedule_rules: this.all('SELECT * FROM schedule_rules WHERE kind=(SELECT kind FROM semesters WHERE id=?)', semester) as any,
            academic_alternatives: this.all("SELECT value FROM meta WHERE key LIKE 'academic-alternative:%'").map(row => JSON.parse(row.value)),
            catalog: this.all('SELECT * FROM academic_catalog ORDER BY name COLLATE NOCASE').map(c => ({ academic_id: c.academic_id, code: c.code, name: c.name, notes: c.notes, revision: c.revision, aliases: this.all('SELECT code FROM academic_aliases WHERE academic_id=?', c.academic_id).map(a => a.code), sources: JSON.parse(c.sources_json), ...catalogCurriculum(this, c.academic_id), career_periods: JSON.parse(this.one('SELECT value FROM meta WHERE key=?', `catalog-periods:${c.academic_id}`)?.value ?? '{}') })),
            catalog_issues: this.all('SELECT * FROM catalog_issues ORDER BY rowid').map(c => ({ id: c.id, ...JSON.parse(c.issue_json) })),
        };
    }
    recentHistory(semester: string) {
        const rows = this.all(`SELECT * FROM audit WHERE
      (entity='subjects' AND entity_id IN (SELECT id FROM subjects WHERE semester_id=?)) OR
      (entity='commissions' AND entity_id IN (SELECT c.id FROM commissions c JOIN subjects s ON s.id=c.subject_id WHERE s.semester_id=?)) OR
      (entity='meetings' AND coalesce(json_extract(after_json,'$.commission_id'),json_extract(before_json,'$.commission_id')) IN (SELECT c.id FROM commissions c JOIN subjects s ON s.id=c.subject_id WHERE s.semester_id=?)) OR
      (entity='semesters' AND entity_id=?) OR
      (entity='availability' AND coalesce(json_extract(after_json,'$.semester_id'),json_extract(before_json,'$.semester_id'))=?) OR
      (entity='rooms' AND entity_id IN (SELECT id FROM rooms WHERE retired=0)) OR
      (entity='subject-status' AND json_extract(after_json,'$.year')=(SELECT year FROM semesters WHERE id=? ) AND json_extract(after_json,'$.kind')=(SELECT kind FROM semesters WHERE id=?)) OR
      (entity='teachers' AND entity_id IN (SELECT id FROM teachers WHERE notes<>'Docente ficticio de demostración.')) OR entity='catalog'
      ORDER BY id DESC LIMIT 100`, semester, semester, semester, semester, semester, semester, semester);
        const latestMeeting = rows.find(r => r.entity === 'meetings' && !['create', 'import'].includes(r.action));
        return rows.map(r => {
            const snapshot = JSON.parse(r.after_json) ?? JSON.parse(r.before_json) ?? {};
            const current = r.entity === 'meetings' ? this.one('SELECT revision FROM meetings WHERE id=?', r.entity_id) : undefined;
            const before = r.before_json ? JSON.parse(r.before_json) : null;
            const changedSlot = before && ['day', 'start', 'end', 'room_id', 'modality', 'actual_start', 'actual_end'].some(key => before[key] !== snapshot[key]) || before && JSON.stringify([...(before.room_ids ?? [])].sort()) !== JSON.stringify([...(snapshot.room_ids ?? [])].sort());
            const subject = r.entity === 'meetings' ? this.one('SELECT s.code,s.name FROM subjects s JOIN commissions c ON c.subject_id=s.id WHERE c.id=?', snapshot.commission_id) : undefined;
            const description = subject ? `${subject.code} · ${subject.name} · ${DAYS[snapshot.day]} ${clock(snapshot.start)}–${clock(snapshot.end)} · Salón ${this.one('SELECT name FROM rooms WHERE id=?', snapshot.room_id)?.name ?? ''}` : r.entity === 'subject-status' ? `${snapshot.code} · ${snapshot.name} · ${snapshot.not_taught ? 'No se dicta' : 'Reactivada'} · ${snapshot.reason}` : snapshot.name ?? '';
            return { id: r.id, entity: r.entity, entity_id: r.entity_id, action: r.action, created_at: r.created_at, description, can_undo: r.id === latestMeeting?.id && r.entity === 'meetings' && r.action === 'update' && changedSlot && current?.revision === snapshot.revision ? 1 : 0 };
        });
    }
    audit(entity: string, id: string, action: string, before: unknown, after: unknown) {
        this.db.prepare('INSERT INTO audit(entity,entity_id,action,before_json,after_json) VALUES (?,?,?,?,?)').run(entity, id, action, JSON.stringify(before), JSON.stringify(after));
    }
    undoMeeting(auditId: number) {
        return this.transaction(() => {
            const entry = this.one("SELECT * FROM audit WHERE id=? AND entity='meetings' AND action='update'", auditId);
            if (!entry)
                throw new AppError('Este cambio no se puede deshacer.', 404);
            const current = this.one('SELECT * FROM meetings WHERE id=?', entry.entity_id), after = JSON.parse(entry.after_json), before = JSON.parse(entry.before_json);
            if (!current || current.revision !== after.revision)
                throw new AppError('La clase tuvo cambios posteriores. Revisá su versión actual.', 409);
            const semester = this.one('SELECT s.semester_id FROM commissions c JOIN subjects s ON s.id=c.subject_id WHERE c.id=?', current.commission_id)!.semester_id;
            if (!this.recentHistory(semester).some(a => a.id === auditId && a.can_undo))
                throw new AppError('Solo se puede deshacer el último cambio de una clase en este semestre.', 409);
            const restored = this.save('meetings', { ...before, revision: current.revision }, current.id);
            this.audit('meetings', current.id, 'undo', after, restored);
            return restored;
        });
    }
    save(entity: Entity, data: Row, id?: string): Row {
        if (!['subjects', 'commissions', 'meetings', 'teachers', 'rooms'].includes(entity))
            throw new AppError('Recurso desconocido.', 404);
        return this.transaction(() => {
            const existing = id ? this.one(`SELECT * FROM ${entity} WHERE id=?`, id) : undefined;
            if (id && !existing)
                throw new AppError('El registro ya no existe.', 404);
            const before = existing ? this.hydrate(entity, existing) : null;
            if (existing && data.revision !== existing.revision)
                throw new AppError('Este registro cambió en otra ventana. Cerrá el panel y volvé a abrirlo para revisar la versión actual.', 409);
            const rowId = id ?? randomUUID();
            const affectedSemester = entity === 'subjects' ? (existing?.semester_id ?? data.semester_id) : entity === 'commissions' ? this.one('SELECT semester_id FROM subjects WHERE id=?', existing?.subject_id ?? data.subject_id)?.semester_id : entity === 'meetings' ? this.one('SELECT s.semester_id FROM commissions c JOIN subjects s ON s.id=c.subject_id WHERE c.id=?', existing?.commission_id ?? data.commission_id)?.semester_id : undefined;
            const previousConflicts = affectedSemester ? findConflicts(this.state(affectedSemester)) : [];
            const fields: Row = {};
            let roomIds: string[] = [];
            if (entity === 'subjects') {
                fields.semester_id = existing?.semester_id ?? text(data.semester_id, 'Semestre');
                if (!this.one('SELECT id FROM semesters WHERE id=?', fields.semester_id))
                    throw new AppError('Semestre inexistente.');
                const catalog = !existing && data.catalog_id ? this.one('SELECT * FROM academic_catalog WHERE academic_id=?', text(data.catalog_id, 'Materia del catálogo')) : undefined;
                if (!existing && data.catalog_id && !catalog)
                    throw new AppError('La materia del catálogo no existe.');
                fields.academic_id = existing?.academic_id ?? catalog?.academic_id ?? randomUUID();
                if (!existing && !catalog)
                    this.db.prepare('INSERT INTO academics(id) VALUES (?)').run(fields.academic_id);
                if (!existing && this.one('SELECT id FROM subjects WHERE semester_id=? AND academic_id=?', fields.semester_id, fields.academic_id))
                    throw new AppError('La materia ya está incluida en este semestre. Seleccionala como materia existente.', 409);
                fields.name = catalog?.name ?? text(data.name, 'Nombre');
                fields.code = catalog?.code ?? text(data.code, 'Código académico');
                fields.cycle = text(data.cycle, 'Ciclo');
                if (!ids(data.career_ids).length)
                    throw new AppError('Seleccioná al menos una carrera.');
                const kinds = careerKinds(data);
                fields.kind = kinds[ids(data.career_ids)[0]];
                if (this.one('SELECT id FROM subjects WHERE semester_id=? AND code=? COLLATE NOCASE AND id<>?', fields.semester_id, fields.code, rowId))
                    throw new AppError('Ese código ya está incluido en esta distribución. Revisá si corresponde a otro grupo de la misma materia.', 409);
            }
            if (entity === 'teachers')
                fields.name = text(data.name, 'Nombre y apellido');
            if (entity === 'rooms') {
                fields.name = text(data.name, 'Salón');
                fields.floor = text(data.floor, 'Piso');
                fields.capacity = integer(data.capacity, 'Capacidad', 0, 10000);
                if (this.one('SELECT id FROM rooms WHERE name=? AND id<>?', fields.name, rowId))
                    throw new AppError('Ya existe un salón con ese nombre.', 409);
            }
            if (entity === 'commissions') {
                fields.subject_id = existing?.subject_id ?? text(data.subject_id, 'Materia');
                if (!this.one('SELECT id FROM subjects WHERE id=?', fields.subject_id))
                    throw new AppError('Materia inexistente.');
                fields.name = canonicalGroup(text(data.name, 'Grupo/turno'));
                if (this.one('SELECT id FROM commissions WHERE subject_id=? AND name=? AND id<>?', fields.subject_id, fields.name, rowId))
                    throw new AppError('Ya existe un grupo con ese nombre.', 409);
            }
            if (entity === 'meetings') {
                fields.commission_id = existing?.commission_id ?? text(data.commission_id, 'Grupo/turno');
                const commission = this.one('SELECT s.semester_id,s.academic_id FROM commissions c JOIN subjects s ON s.id=c.subject_id WHERE c.id=?', fields.commission_id);
                if (!commission)
                    throw new AppError('Grupo/turno inexistente.');
                const notTaught = this.statusesForSemester(commission.semester_id).some(s => s.academic_id === commission.academic_id && inactiveStatus(s));
                if (notTaught && !existing)
                    throw new AppError('Esta materia no se dicta en este semestre. Reactivala antes de reservar nuevas clases.', 409);
                fields.day = integer(data.day, 'Día', 0, 5);
                fields.modality = data.modality ?? existing?.modality ?? 'Presencial';
                if (!['Presencial', 'Virtual', 'Externo'].includes(fields.modality))
                    throw new AppError('Modalidad inválida.');
                fields.virtual_url = fields.modality === 'Virtual' ? text(data.virtual_url ?? existing?.virtual_url ?? '', 'Enlace de la clase', true, 2048) : '';
                if (!validClassUrl(fields.virtual_url))
                    throw new AppError('Ingresá un enlace de clase válido (http o https).');
                fields.external_location = fields.modality === 'Externo' ? text(data.external_location ?? existing?.external_location, 'Espacio externo') : '';
                fields.special_room_use = data.special_room_use === true || data.special_room_use === 1 ? 1 : 0;
                roomIds = fields.modality !== 'Presencial' ? [] : data.room_ids !== undefined ? ids(data.room_ids) : [text(data.room_id, 'Salón')];
                if (fields.modality === 'Presencial' && !roomIds.length)
                    throw new AppError('Seleccioná al menos un salón.');
                fields.room_id = roomIds[0] ?? null;
                for (const room of roomIds)
                    if (!this.one('SELECT sr.room_id FROM semester_rooms sr JOIN rooms r ON r.id=sr.room_id WHERE sr.semester_id=? AND sr.room_id=? AND sr.active=1 AND r.retired=0', commission.semester_id, room))
                        throw new AppError('El salón no está habilitado en esta distribución.');
                fields.start = integer(data.start, 'Inicio', 480, 1379);
                fields.end = integer(data.end, 'Finalización', 481, 1380);
                if (!onGrid(fields.start) || !onGrid(fields.end))
                    throw new AppError('Los horarios deben terminar en :00 o :30.');
                if (fields.start >= fields.end)
                    throw new AppError('La hora de finalización debe ser posterior al inicio.');
                const actual = editedActualTimes(existing as Meeting | undefined, { ...data, ...fields } as Meeting);
                fields.actual_start = integer(actual.start, 'Inicio real', 480, 1379);
                fields.actual_end = integer(actual.end, 'Finalización real', 481, 1380);
                const bounds = reservationBounds(fields.actual_start, fields.actual_end);
                if (fields.actual_start >= fields.actual_end || bounds.start !== fields.start || bounds.end !== fields.end)
                    throw new AppError('La reserva debe cubrir la clase completa: inicio hacia abajo y finalización hacia arriba, en pasos de 30 minutos.');
                const unavailable = roomProblem(this.state(commission.semester_id), { ...fields, room_ids: roomIds } as any);
                if (unavailable)
                    throw new AppError(unavailable, 409);
            }
            fields.notes = text(data.notes ?? (entity === 'subjects' && !existing && data.catalog_id ? this.one('SELECT notes FROM academic_catalog WHERE academic_id=?', data.catalog_id)?.notes : '') ?? '', 'Observaciones', true, 10000);
            if (existing) {
                this.db.prepare(`UPDATE ${entity} SET ${Object.keys(fields).map(k => `${k}=?`).join(',')}, revision=revision+1 WHERE id=?`).run(...Object.values(fields), rowId);
            }
            else {
                this.db.prepare(`INSERT INTO ${entity}(id,${Object.keys(fields).join(',')}) VALUES (?,${Object.keys(fields).map(() => '?').join(',')})`).run(rowId, ...Object.values(fields));
                if (entity === 'rooms')
                    this.db.prepare('INSERT INTO semester_rooms(semester_id,room_id) SELECT id,? FROM semesters').run(rowId);
            }
            if (entity === 'subjects') {
                this.replaceRefs('subject_careers', 'subject_id', rowId, 'career_id', ids(data.career_ids), 'careers');
                const kinds = careerKinds(data);
                for (const career of ids(data.career_ids))
                    this.db.prepare('UPDATE subject_careers SET kind=?,cycle=?,orientation_seminar=?,curricular_semester=? WHERE subject_id=? AND career_id=?').run(kinds[career], text(data.career_cycles?.[career] ?? fields.cycle, 'Ciclo por carrera'), data.career_orientation_seminars?.[career] ? 1 : 0, data.career_semesters?.[career] == null || data.career_semesters?.[career] === '' ? null : integer(data.career_semesters[career], 'Semestre en la carrera', 1, 8), rowId, career);
            }
            if (entity === 'meetings')
                this.replaceRefs('meeting_rooms', 'meeting_id', rowId, 'room_id', roomIds, 'rooms');
            const relation = { subjects: ['subject_teachers', 'subject_id'], commissions: ['commission_teachers', 'commission_id'], meetings: ['meeting_teachers', 'meeting_id'] }[entity as 'subjects' | 'commissions' | 'meetings'];
            if (relation)
                this.replaceRefs(relation[0], relation[1], rowId, 'teacher_id', ids(data.teacher_ids), 'teachers');
            if (entity === 'rooms' && data.semester_id)
                this.configureRoom(rowId, data);
            if (entity === 'subjects' && existing) {
                const catalog = this.one('SELECT * FROM academic_catalog WHERE academic_id=?', existing.academic_id);
                if (catalog && (catalog.name !== fields.name || catalog.code !== fields.code))
                    this.saveCatalog(existing.academic_id, { name: fields.name, code: fields.code, revision: catalog.revision, semester_id: fields.semester_id }, false);
            }
            if (entity === 'subjects')
                for (const draft of this.all('SELECT * FROM distribution_imports WHERE semester_id=?', fields.semester_id)) {
                    const plan = JSON.parse(draft.payload_json);
                    let changed = false;
                    for (const row of plan.lessons) {
                        if (row.meeting_id || row.excluded_reason || row.code.toLowerCase() !== fields.code.toLowerCase())
                            continue;
                        for (const career of Object.keys(row.career_kinds))
                            if (data.career_ids.includes(career)) {
                                const kind = data.career_kinds?.[career] ?? fields.kind, cycle = data.career_cycles?.[career] ?? fields.cycle, semester = data.career_semesters?.[career] ?? null;
                                if (row.career_kinds[career] !== kind || row.career_cycles[career] !== cycle || row.career_semesters?.[career] !== semester) {
                                    row.career_kinds[career] = kind;
                                    row.career_cycles[career] = cycle;
                                    row.career_semesters = { ...row.career_semesters, [career]: semester };
                                    changed = true;
                                }
                            }
                    }
                    if (changed)
                        this.db.prepare('UPDATE distribution_imports SET payload_json=?,revision=revision+1 WHERE id=?').run(JSON.stringify(plan), draft.id);
                }
            if (affectedSemester && !this.one('SELECT demo FROM semesters WHERE id=?', affectedSemester)?.demo) {
                const introduced = findConflicts(this.state(affectedSemester)).find(c => !previousConflicts.some(p => p.key === c.key));
                if (introduced)
                    throw new AppError(`Conflicto ${introduced.type === 'Salón' ? 'de salón' : introduced.type.toLowerCase()}: ${introduced.message} El cambio no se guardó.`, 409);
            }
            const after = this.hydrate(entity, this.one(`SELECT * FROM ${entity} WHERE id=?`, rowId)!);
            this.audit(entity, rowId, existing ? 'update' : 'create', before, after);
            return entity === 'rooms' ? { ...after, ...this.state(data.semester_id ?? this.active()).rooms.find(r => r.id === rowId) } : after;
        });
    }
    replaceRefs(table: string, field: string, id: string, target: string, values: string[], source: string) {
        for (const value of values)
            if (!this.one(`SELECT id FROM ${source} WHERE id=?`, value))
                throw new AppError('Una carrera o docente seleccionado ya no existe.');
        this.db.prepare(`DELETE FROM ${table} WHERE ${field}=?`).run(id);
        for (const value of values)
            this.db.prepare(`INSERT INTO ${table}(${field},${target}) VALUES (?,?)`).run(id, value);
    }
    importCatalog(analysis: CatalogAnalysis, sourceHash: string, sourceName: string) {
        return this.transaction(() => {
            const previous = this.one('SELECT summary_json FROM catalog_imports WHERE source_hash=?', sourceHash);
            if (previous)
                return { ...JSON.parse(previous.summary_json), alreadyImported: true };
            const issues: CatalogIssue[] = [...analysis.issues];
            let added = 0, existing = 0;
            for (const item of analysis.items) {
                const found = this.one('SELECT * FROM academic_catalog WHERE code=? COLLATE NOCASE', item.code);
                if (found) {
                    if (normalizeName(found.name) === normalizeName(item.name)) {
                        existing++;
                        continue;
                    }
                    issues.push({ type: 'code_multiple_names', description: `El código ${item.code} ya existe con otro nombre en el catálogo. No se modificó.`, rows: item.sources });
                    continue;
                }
                const sameName = this.all('SELECT code,name FROM academic_catalog').find(r => normalizeName(r.name) === normalizeName(item.name));
                if (sameName) {
                    issues.push({ type: 'name_multiple_codes', description: `${item.name} ya existe con código ${sameName.code}; no se incorporó ${item.code} sin revisión.`, rows: item.sources });
                    continue;
                }
                const id = randomUUID();
                this.db.prepare('INSERT INTO academics VALUES (?)').run(id);
                this.db.prepare('INSERT INTO academic_catalog(academic_id,code,name,sources_json) VALUES (?,?,?,?)').run(id, item.code, item.name, JSON.stringify(item.sources));
                added++;
            }
            const summary = { added, existing, pending: issues.length, totalRows: analysis.totalRows, repeatedRows: analysis.repeatedRows, resolvedMarkers: analysis.resolvedMarkers.length };
            this.db.prepare('INSERT INTO catalog_imports(source_hash,name,summary_json) VALUES (?,?,?)').run(sourceHash, sourceName, JSON.stringify(summary));
            for (const issue of issues)
                this.db.prepare('INSERT INTO catalog_issues VALUES (?,?,?)').run(randomUUID(), sourceHash, JSON.stringify(issue));
            this.audit('catalog', sourceHash, 'import', null, summary);
            return { ...summary, alreadyImported: false };
        });
    }
    createReservation(data: Row) {
        const requestId = text(data.request_id, 'Identificador de solicitud');
        const payloadHash = createHash('sha256').update(JSON.stringify(data)).digest('hex');
        return this.transaction(() => {
            const prior = this.one('SELECT * FROM reservation_requests WHERE id=?', requestId);
            if (prior) {
                if (prior.payload_hash !== payloadHash)
                    throw new AppError('Esta reserva ya se creó con otros datos. Actualizá la salonera para revisarla antes de crear otra.', 409);
                return JSON.parse(prior.response_json);
            }
            const semester = text(data.semester_id, 'Semestre');
            let subject: Row;
            if (data.subject_id) {
                const found = this.one('SELECT * FROM subjects WHERE id=? AND semester_id=?', text(data.subject_id, 'Materia'), semester);
                if (!found)
                    throw new AppError('La materia no pertenece al semestre seleccionado.');
                subject = this.hydrate('subjects', found);
            }
            else {
                if (!data.subject || typeof data.subject !== 'object' || Array.isArray(data.subject))
                    throw new AppError('Completá la materia.');
                let catalogId = data.subject.catalog_id;
                if (data.subject.register_catalog === true && !catalogId)
                    catalogId = this.saveCatalog(undefined, { ...data.subject, semester_id: semester }).academic_id;
                subject = this.save('subjects', { ...data.subject, catalog_id: catalogId, semester_id: semester });
                if (data.require_period_match === true) {
                    const entry = this.state(semester).catalog.find(c => c.academic_id === subject.academic_id), period = this.one('SELECT kind FROM semesters WHERE id=?', semester)!;
                    if (periodPosition(entry?.career_ids?.length ? entry : subject, period.kind, undefined, period.year) === 'other') {
                        if (data.allow_other_periods !== true)
                            throw new AppError('Esta materia corresponde a otro período. Confirmá su inclusión excepcional antes de reservar.');
                        this.db.prepare('UPDATE subjects SET period_exception=1 WHERE id=?').run(subject.id);
                        subject.period_exception = 1;
                    }
                }
            }
            let commission: Row;
            if (data.commission_id) {
                const found = this.one('SELECT * FROM commissions WHERE id=? AND subject_id=?', text(data.commission_id, 'Grupo/turno'), subject.id);
                if (!found)
                    throw new AppError('El grupo no pertenece a la materia seleccionada.');
                commission = this.hydrate('commissions', found);
            }
            else {
                commission = this.save('commissions', { subject_id: subject.id, name: data.commission_name, notes: '', teacher_ids: [] });
            }
            const meeting = this.save('meetings', { ...data.meeting, commission_id: commission.id });
            const result = { subject, commission, meeting };
            this.db.prepare('INSERT INTO reservation_requests VALUES (?,?,?)').run(requestId, payloadHash, JSON.stringify(result));
            return result;
        });
    }
    defaultRoomRules(semester: string) {
        for (const room of this.all("SELECT id,name FROM rooms WHERE retired=0")) {
            if (room.name === 'Lab. de restauración')
                this.db.prepare("UPDATE rooms SET special_use=1,notes='Uso exclusivo de clases que necesitan el laboratorio de restauración.' WHERE id=?").run(room.id);
            if (['203', '204'].includes(room.name))
                for (let day = 0; day < 6; day++)
                    this.db.prepare('INSERT OR IGNORE INTO room_restrictions(id,semester_id,room_id,day,start,end,notes) VALUES (?,?,?,?,1080,1380,?)').run(`fic-${semester}-${room.id}-${day}`, semester, room.id, day, 'Fuera de disponibilidad de FIC desde las 18:00');
        }
    }
    initializeFic(date = new Date()) {
        if (this.one("SELECT value FROM meta WHERE key='fic_rooms_v1'"))
            return;
        this.transaction(() => {
            for (const [name, floor, capacity, notes] of ficRooms) {
                const existing = this.one('SELECT * FROM rooms WHERE name=?', name), id = existing?.id ?? randomUUID();
                if (existing)
                    this.db.prepare('UPDATE rooms SET floor=?,capacity=?,notes=?,retired=0,revision=revision+1 WHERE id=?').run(floor, capacity, notes, id);
                else
                    this.db.prepare('INSERT INTO rooms(id,name,floor,capacity,notes) VALUES (?,?,?,?,?)').run(id, name, floor, capacity, notes);
                this.db.prepare('INSERT OR IGNORE INTO semester_rooms(semester_id,room_id) SELECT id,? FROM semesters').run(id);
                this.audit('rooms', id, 'configure', existing ?? null, { name, floor, capacity, notes });
            }
            this.db.prepare("UPDATE rooms SET retired=1 WHERE id IN ('room-201','room-402') AND notes LIKE 'Salón de demostración.%'").run();
            this.db.prepare('UPDATE semester_rooms SET active=0 WHERE room_id IN (SELECT id FROM rooms WHERE retired=1)').run();
            for (const semester of this.all('SELECT id FROM semesters'))
                this.defaultRoomRules(semester.id);
            if (!this.one('SELECT id FROM semesters WHERE demo=0')) {
                const parts = new Intl.DateTimeFormat('en', { timeZone: 'America/Montevideo', year: 'numeric', month: 'numeric' }).formatToParts(date);
                this.createSemester({ year: Number(parts.find(p => p.type === 'year')!.value), kind: Number(parts.find(p => p.type === 'month')!.value) <= 6 ? 'Impar' : 'Par' });
            }
            else if (this.one('SELECT demo FROM semesters WHERE id=?', this.active())?.demo)
                this.setActive(this.one('SELECT id FROM semesters WHERE demo=0 ORDER BY year DESC,kind LIMIT 1')!.id);
            this.db.prepare("INSERT INTO meta VALUES ('fic_rooms_v1','1')").run();
            this.audit('catalog', 'fic-rooms-v1', 'configure', null, { rooms: ficRooms.length, demoArchived: true });
        });
    }
    saveCatalog(id: string | undefined, data: Row, propagate = true) {
        return this.transaction(() => {
            const previous = id ? this.one('SELECT * FROM academic_catalog WHERE academic_id=?', id) : undefined;
            const previousCurriculum = id ? catalogCurriculum(this, id) : null;
            if (id && !previous)
                throw new AppError('Materia inexistente.', 404);
            if (previous && data.revision !== previous.revision)
                throw new AppError('La materia cambió en otra ventana. Cerrá y volvé a abrir el panel.', 409);
            const academicId = id ?? randomUUID();
            const code = text(data.code, 'Código académico'), name = text(data.name, 'Nombre');
            if (!/\S/.test(code) || /^(x+|7to)$/i.test(code))
                throw new AppError('Ingresá un código académico real, sin marcadores de relleno.');
            if (this.one('SELECT academic_id FROM academic_catalog WHERE code=? COLLATE NOCASE AND academic_id<>?', code, academicId))
                throw new AppError('Ese código ya pertenece a otra materia.', 409);
            const alias = this.one('SELECT c.code FROM academic_aliases a JOIN academic_catalog c ON c.academic_id=a.academic_id WHERE a.code=? COLLATE NOCASE AND a.academic_id<>?', code, academicId);
            if (alias)
                throw new AppError(`Ese código es anterior de la materia ${alias.code}. Usá su registro actual para conservar los horarios.`, 409);
            const semester = data.semester_id ? text(data.semester_id, 'Semestre') : null;
            if (semester && !this.one('SELECT id FROM semesters WHERE id=? AND demo=0', semester))
                throw new AppError('Seleccioná una distribución de trabajo.');
            if (this.one('SELECT id FROM subjects WHERE semester_id=? AND code=? COLLATE NOCASE AND academic_id<>?', semester, code, academicId))
                throw new AppError('Ese código ya está incluido en la distribución.', 409);
            const notes = text(data.notes ?? previous?.notes ?? '', 'Observaciones de la materia', true, 10000);
            if (previous && previous.code.toLowerCase() !== code.toLowerCase())
                this.db.prepare('INSERT INTO academic_aliases VALUES (?,?,?) ON CONFLICT(code) DO UPDATE SET academic_id=excluded.academic_id,source=excluded.source').run(previous.code, academicId, 'Cambio de código desde la aplicación');
            if (previous)
                this.db.prepare('UPDATE academic_catalog SET name=?,code=?,notes=?,revision=revision+1 WHERE academic_id=?').run(name, code, notes, academicId);
            else {
                this.db.prepare('INSERT INTO academics VALUES (?)').run(academicId);
                this.db.prepare("INSERT INTO academic_catalog(academic_id,code,name,notes,sources_json) VALUES (?,?,?,?,'[]')").run(academicId, code, name, notes);
            }
            saveCatalogCurriculum(this, academicId, data);
            const propagated: Row = {};
            if (previous?.name !== name)
                propagated.name = name;
            if (previous?.code !== code)
                propagated.code = code;
            if ((previous?.notes ?? '') !== notes)
                propagated.notes = notes;
            if (propagate && Object.keys(propagated).length)
                for (const row of this.all('SELECT * FROM subjects WHERE semester_id=? AND academic_id=?', semester, academicId)) {
                    this.db.prepare(`UPDATE subjects SET ${Object.keys(propagated).map(key => `${key}=?`).join(',')},revision=revision+1 WHERE id=?`).run(...Object.values(propagated), row.id);
                    this.audit('subjects', row.id, 'update', this.hydrate('subjects', row), this.hydrate('subjects', this.one('SELECT * FROM subjects WHERE id=?', row.id)!));
                }
            const after = { id: academicId, academic_id: academicId, code, name, notes, revision: (previous?.revision ?? 0) + 1, ...catalogCurriculum(this, academicId) };
            this.audit('catalog', academicId, previous ? 'update' : 'create', previous ? { ...previous, ...previousCurriculum } : null, after);
            return after;
        });
    }
    configureRoom(id: string, data: Row) {
        const semester = text(data.semester_id, 'Semestre');
        if (!this.one('SELECT id FROM semesters WHERE id=?', semester))
            throw new AppError('Semestre inexistente.');
        const room = this.one('SELECT id,name FROM rooms WHERE id=? AND retired=0', id);
        if (!room)
            throw new AppError('El salón ya no existe.', 404);
        if (![0, 1].includes(data.active))
            throw new AppError('Disponibilidad inválida.');
        if (!Array.isArray(data.restrictions) || data.restrictions.length > 100)
            throw new AppError('Restricciones inválidas.');
        const restrictions = data.restrictions.map((r: Row) => {
            const day = integer(r.day, 'Día', 0, 5), start = integer(r.start, 'Inicio', 480, 1350), end = integer(r.end, 'Fin', 510, 1380);
            if (start >= end || !onGrid(start) || !onGrid(end))
                throw new AppError('Revisá las horas del bloqueo (:00 o :30).');
            return { day, start, end, notes: text(r.notes ?? '', 'Motivo', true, 1000) };
        });
        if (['203', '204'].includes(room.name))
            for (let day = 0; day < 6; day++)
                if (!restrictions.some((r: Row) => r.day === day && r.start <= 1080 && r.end === 1380))
                    restrictions.push({ day, start: 1080, end: 1380, notes: 'Fuera de disponibilidad de FIC desde las 18:00' });
        const assigned = this.all('SELECT m.* FROM meetings m JOIN commissions c ON c.id=m.commission_id JOIN subjects s ON s.id=c.subject_id WHERE s.semester_id=? AND (m.room_id=? OR EXISTS (SELECT 1 FROM meeting_rooms mr WHERE mr.meeting_id=m.id AND mr.room_id=?)) AND NOT EXISTS (SELECT 1 FROM semester_subject_status st JOIN semesters se ON se.year=st.year AND se.kind=st.kind WHERE se.id=s.semester_id AND st.academic_id=s.academic_id AND (st.not_taught=1 OR st.pending=1))', semester, id, id);
        if (!data.active && assigned.length)
            throw new AppError('Mové las clases de este salón antes de desactivarlo.', 409);
        if (assigned.some(m => restrictions.some((r: Row) => r.day === m.day && r.start < m.end && r.end > m.start)))
            throw new AppError('El bloqueo coincide con clases existentes. Movelas antes de cambiar la disponibilidad.', 409);
        const before = { active: this.one('SELECT active FROM semester_rooms WHERE semester_id=? AND room_id=?', semester, id)?.active, restrictions: this.all('SELECT day,start,end,notes FROM room_restrictions WHERE semester_id=? AND room_id=?', semester, id) };
        this.db.prepare('INSERT INTO semester_rooms VALUES (?,?,?) ON CONFLICT(semester_id,room_id) DO UPDATE SET active=excluded.active').run(semester, id, data.active);
        this.db.prepare('DELETE FROM room_restrictions WHERE semester_id=? AND room_id=?').run(semester, id);
        for (const r of restrictions)
            this.db.prepare('INSERT INTO room_restrictions VALUES (?,?,?,?,?,?,?)').run(randomUUID(), semester, id, r.day, r.start, r.end, r.notes);
        this.audit('availability', id, 'update', { semester_id: semester, ...before }, { semester_id: semester, active: data.active, restrictions });
    }
}
function text(value: unknown, label: string, optional = false, max = 200): string {
    if (typeof value !== 'string' || value.length > max || (!optional && !value.trim()))
        throw new AppError(`${label}: ingresá un texto ${optional ? '' : 'no vacío '}de hasta ${max} caracteres.`);
    return value.trim();
}
function integer(value: unknown, label: string, min: number, max: number): number {
    if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max)
        throw new AppError(`${label}: valor inválido (de ${min} a ${max}).`);
    return value;
}
function ids(value: unknown): string[] {
    if (value === undefined)
        return [];
    if (!Array.isArray(value) || value.length > 100 || value.some(v => typeof v !== 'string'))
        throw new AppError('Selección inválida.');
    return [...new Set(value)];
}
function careerKinds(data: Row): Record<string, string> {
    if (data.career_kinds !== undefined && (!data.career_kinds || typeof data.career_kinds !== 'object' || Array.isArray(data.career_kinds)))
        throw new AppError('Tipos por carrera inválidos.');
    return Object.fromEntries(ids(data.career_ids).map(id => {
        const kind = data.career_kinds === undefined ? data.kind : data.career_kinds[id];
        if (!['Obligatoria', 'Optativa'].includes(kind))
            throw new AppError('Indicá si la materia es obligatoria u optativa para cada carrera.');
        return [id, kind];
    }));
}
function clock(n: number) { return `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`; }
