import { normalizeName } from './catalog-import.ts';
import { canonicalGroup } from '../src/groups.ts';
import type { State } from '../src/types.ts';
import type { ImportPlan, ImportLesson } from '../src/import-types.ts';
import { reservationBounds } from '../src/class-times.ts';
import { codeEquivalences } from './code-equivalences.ts';
import { correctSourceSemesters } from './curricular-semesters.ts';
import { validateWorkbookArchive } from './workbook-security.ts';
import { readWorkbook } from './workbook-reader.ts';
export interface SheetData {
    name: string;
    state: string;
    rows: {
        row: number;
        cells: Record<string, string>;
    }[];
}
export interface BookData {
    name: string;
    hash: string;
    sheets: SheetData[];
}
const norm = (v: unknown) => normalizeName(String(v ?? ''));
const clean = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim();
const code = (v: string) => v.replace(/\.0$/, '').trim();
export function ignoredWorkbook(name: string) { return /asignacion.*salones/.test(norm(name)); }
export async function readSourceWorkbook(name: string, buffer: Buffer): Promise<BookData> {
    if (ignoredWorkbook(name))
        throw new Error('La planilla de asignación de salones está excluida; no se abrió su contenido.');
    if (buffer.length > 5000000)
        throw new Error('La planilla supera el tamaño admitido (5 MB).');
    validateWorkbookArchive(buffer);
    return readWorkbook(name, buffer);
}
export function parseHours(value: string): [
    number,
    number
] | null {
    const match = /^\s*(\d{1,2})(?:[:.](\d{1,2}))?\s*(?:a|[-–])\s*(\d{1,2})(?:[:.](\d{1,2}))?\s*(?:hs?\.?|horas)?\s*$/i.exec(value);
    if (!match)
        return null;
    const start = Number(match[1]) * 60 + Number(match[2] ?? 0), end = Number(match[3]) * 60 + Number(match[4] ?? 0);
    return start >= 480 && end <= 1380 && start < end && Number(match[2] ?? 0) < 60 && Number(match[4] ?? 0) < 60 ? [start, end] : null;
}
function days(value: string): number[] {
    const names = ['lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'];
    if (/\d|domingo/.test(norm(value)))
        return [];
    const rest = norm(value).replace(/lunes|martes|miercoles|jueves|viernes|sabado|\s|,|\by\b|\//g, '');
    return rest ? [] : names.flatMap((name, i) => norm(value).includes(name) ? [i] : []);
}
export function sourceRooms(value: string, state: State) {
    const url = value.match(/https?:\/\/[^\s<>"']+/i)?.[0];
    if (url)
        return { modality: 'Virtual' as const, room_ids: [], virtual_url: url, warnings: [] as string[] };
    if (norm(value) === 'virtual')
        return { modality: 'Virtual' as const, room_ids: [], warnings: [] as string[] };
    if (norm(value) === 'estudio de tv')
        return { modality: 'Externo' as const, external_location: 'Estudio de TV', room_ids: [], warnings: [] as string[] };
    const ids: string[] = [], warnings: string[] = [];
    const roomNorm = (v: string) => norm(v).replace(/\bde\b/g, '').replace(/\s+/g, ' ').trim();
    if (/lab.*restauracion|laboratorio.*restauracion/.test(norm(value))) {
        const room = state.rooms.find(r => r.special_use);
        if (room)
            return { modality: 'Presencial' as const, room_ids: [room.id], special_room_use: true, warnings };
    }
    const found = state.rooms.filter(r => roomNorm(value) === roomNorm(r.name));
    if (found.length === 1)
        ids.push(found[0].id);
    else {
        const numbers = [...value.matchAll(/\b\d{3}\b/g)].map(m => m[0]);
        for (const number of numbers) {
            const room = state.rooms.find(r => number === '409' ? norm(r.name) === 'sala de informatica' : r.name === number);
            if (room)
                ids.push(room.id);
            else
                warnings.push(`Salón ${number} ausente del catálogo habilitado.`);
        }
        for (const room of state.rooms.filter(r => !/^\d+$/.test(r.name)))
            if (roomNorm(value).includes(roomNorm(room.name)))
                ids.push(room.id);
    }
    if (!ids.length && !warnings.length)
        warnings.push('Salón sin identificar: completar antes de reservar.');
    if (/https?:|#N\/A/.test(value))
        warnings.push('La celda de salón contiene un enlace o error de fórmula.');
    return { modality: 'Presencial' as const, room_ids: [...new Set(ids)], warnings };
}
function cycle(sheet: string) { const v = norm(sheet); return v.includes('inicial') ? 'Inicial' : v.includes('intermedio') ? 'Intermedio' : v.includes('profundizacion') ? 'Profundización' : v.includes('graduacion') || v.includes('optativas') ? 'Graduación' : ''; }
export function analyzeFicWorkbooks(books: BookData[], state: State): ImportPlan {
    const plan: ImportPlan = { year: 2027, kind: 'Impar', authority: 'pending', lessons: [], files: [], ignored: [], comparison: [] };
    const periods = books.filter(b => !ignoredWorkbook(b.name) && !norm(b.name).includes('listado de materias')).map(b => { const name = norm(b.name), year = name.match(/\b20\d{2}\b/)?.[0], kind = /\bimpar\b/.test(name) ? 'Impar' : /\bpar\b/.test(name) ? 'Par' : null; if (!year || !kind)
        throw new Error(`No se reconoce el período de ${b.name}.`); return { year: Number(year), kind }; });
    if (periods.some(p => p.year !== periods[0].year || p.kind !== periods[0].kind))
        throw new Error('Cargá por separado las planillas de cada semestre y año.');
    if (periods.length)
        Object.assign(plan, periods[0]);
    const mother = books.find(b => norm(b.name).includes('listado de materias'));
    const motherKinds = new Map<string, Record<string, 'Obligatoria' | 'Optativa'>>();
    const motherGroups = new Map<string, {
        day: number;
        start: number;
        end: number;
        group: string;
        source: {
            file: string;
            sheet: string;
            row: number;
        };
    }[]>();
    if (mother)
        for (const sheet of mother.sheets)
            for (const row of sheet.rows) {
                const c = row.cells, key = norm(code(c.A ?? ''));
                if (!key || key === 'cod')
                    continue;
                for (const [dayCol, hourCol, group] of [['I', 'J', 'Matutino'], ['L', 'M', 'Matutino'], ['O', 'P', 'Intermedio'], ['R', 'S', 'Intermedio'], ['U', 'V', 'Nocturno'], ['X', 'Y', 'Nocturno']]) {
                    const interval = parseHours(clean(c[hourCol]));
                    if (interval)
                        for (const day of days(clean(c[dayCol])))
                            motherGroups.set(key, [...(motherGroups.get(key) ?? []), { day, start: interval[0], end: interval[1], group, source: { file: mother.name, sheet: sheet.name, row: row.row } }]);
                }
            }
    if (mother)
        for (const sheet of mother.sheets)
            for (const row of sheet.rows) {
                const c = row.cells, kinds: Record<string, 'Obligatoria' | 'Optativa'> = {};
                for (const [id, required, optional] of [['arc', 'C', 'F'], ['bib', 'D', 'G'], ['com', 'E', 'H']]) {
                    if (norm(c[required]) === 'x')
                        kinds[id] = 'Obligatoria';
                    else if (norm(c[optional]) === 'x')
                        kinds[id] = 'Optativa';
                }
                if (Object.keys(kinds).length)
                    motherKinds.set(norm(code(c.A ?? '')), kinds);
            }
    for (const book of books) {
        if (ignoredWorkbook(book.name)) {
            plan.ignored.push(book.name);
            continue;
        }
        plan.files.push({ name: book.name, hash: book.hash, sheets: book.sheets.filter(s => s.state === 'visible').map(s => s.name) });
        if (book === mother)
            continue;
        const career = norm(book.name).includes('archivologia') ? 'arc' : norm(book.name).includes('bibliotecologia') ? 'bib' : norm(book.name).includes('comunicacion') ? 'com' : '';
        if (!career)
            throw new Error(`No se reconoce la carrera de ${book.name}.`);
        for (const sheet of book.sheets) {
            if (sheet.state !== 'visible') {
                plan.ignored.push(`${book.name} · ${sheet.name} (oculta)`);
                continue;
            }
            let columns: Record<string, string> = {}, lastCode = '', lastName = '', group = 'Única';
            let kind: '' | 'Obligatoria' | 'Optativa' = '', curricular: number | null = null;
            const semesterFrom = (v: string) => { const match = /\b([1-8])\s*(?:er|ro|do|to|vo|mo|º|°)?\s*semestre\b/i.exec(v); return match ? Number(match[1]) : null; };
            if (!/\by\b/i.test(sheet.name))
                curricular = semesterFrom(sheet.name);
            for (const row of sheet.rows) {
                const c = row.cells, a = norm(c.A), header = Object.values(c).map(norm).join(' ');
                if (c.A && !c.B && semesterFrom(header) !== null)
                    curricular = semesterFrom(header);
                if (header.includes('optativa') || header.includes('opcional')) {
                    if (!c.B || row.row < 4)
                        kind = 'Optativa';
                }
                else if (header.includes('obligatoria') && (!c.B || row.row < 4))
                    kind = 'Obligatoria';
                if (a === 'codigo' || a === 'cod') {
                    columns = Object.fromEntries(Object.entries(c).map(([k, v]) => [norm(v), k]));
                    columns.hora ??= columns.horario;
                    columns.turno ??= columns.grupo;
                    columns.observaciones ??= columns.informacion ?? columns['informacion y comentarios'];
                    if (!columns.salon && career === 'bib' && plan.kind === 'Par' && cycle(sheet.name) === 'Intermedio')
                        columns.salon = columns['enlace eva'];
                    lastCode = '';
                    lastName = '';
                    group = 'Única';
                    continue;
                }
                if (/^(obligatorias|optativas|opcionales)\b/.test(a)) {
                    lastCode = '';
                    lastName = '';
                    group = 'Única';
                    continue;
                }
                if (!columns.dia)
                    continue;
                const rawCode = code(c.A ?? ''), rawName = clean(c.B);
                if (rawCode && rawName) {
                    if (rawCode !== lastCode) {
                        group = 'Única';
                    }
                    lastCode = rawCode;
                    lastName = rawName;
                }
                else if (rawCode && !rawName) {
                    lastCode = '';
                    lastName = '';
                    continue;
                }
                if (!lastCode || !lastName)
                    continue;
                if (norm(lastName).startsWith('practica preprofesional')) {
                    plan.ignored.push(`${book.name} · ${sheet.name} · fila ${row.row}: Práctica Preprofesional excluida por indicación del responsable.`);
                    continue;
                }
                const groupCol = columns.turno ?? (columns.dia === 'D' ? 'C' : '');
                const alternateDay = !clean(c[columns.dia]) && groupCol && days(clean(c[groupCol])).length ? clean(c[groupCol]) : '';
                if (groupCol && clean(c[groupCol]) && !alternateDay)
                    group = clean(c[groupCol]);
                const rawDay = clean(c[columns.dia]) || alternateDay, rawTime = clean(c[columns.hora]), rawRoom = clean(c[columns.salon]);
                if (!rawDay && !rawTime && !rawRoom && !rawCode) {
                    const note = clean(c[columns.observaciones]), specific = semesterFrom(note);
                    for (const previous of plan.lessons.filter(l => l.source_code === lastCode && l.sources.some(s => s.file === book.name && s.sheet === sheet.name))) {
                        if (note)
                            previous.notes = [previous.notes, note].filter(Boolean).join('\n');
                        if (specific !== null)
                            previous.career_semesters = { ...previous.career_semesters, [career]: specific };
                    }
                    continue;
                }
                const current = state.catalog.filter(e => norm(e.name) === norm(lastName) && /^27/.test(e.code));
                const confirmedCodes: Record<string, string> = { o1112: '2718', o6002: '2730', '25ced': '2729', '26007': '2728', ...Object.fromEntries(codeEquivalences.filter(r => r[0]).map(r => [norm(r[0]), r[1]])) };
                const canonical = state.catalog.find(e => norm(e.code) === norm(confirmedCodes[norm(lastCode)] ?? lastCode) || e.aliases?.some(a => norm(a) === norm(lastCode))) ?? (current.length === 1 ? current[0] : undefined);
                if (/@/.test(rawDay) && !rawTime && !rawRoom) {
                    const previous = plan.lessons.at(-1);
                    if (previous)
                        previous.notes += "\nContacto de origen: " + rawDay;
                    continue;
                }
                const parsed = sourceRooms(rawRoom, state), interval = lastCode.toUpperCase() === 'A5502' && /^18:00 a 20:00\s*\/\s*20:00 a 22:00$/.test(rawTime) ? [1080, 1320] as [
                    number,
                    number
                ] : parseHours(rawTime), dd = days(rawDay), bounds = interval ? reservationBounds(...interval) : null;
                const warnings = [...parsed.warnings];
                if (canonical && norm(canonical.name) !== norm(lastName))
                    warnings.push(`Nombre de origen diferente del catálogo: ${lastName}.`);
                if (!/^[a-z0-9]+$/i.test(lastCode) || /^x+$/i.test(lastCode))
                    warnings.push('Código sin confirmar.');
                if (!interval)
                    warnings.push('Horario sin interpretar; conservar el texto de origen y completar.');
                if (!dd.length)
                    warnings.push(/\d/.test(rawDay) ? 'Dictado por fechas: no convertir automáticamente en una reserva semanal.' : 'Día sin interpretar; completar.');
                const graduation = career === 'com' && cycle(sheet.name) === 'Graduación', seminar = graduation && /seminario/i.test(lastName);
                const known = state.subjects.find(s => s.academic_id === canonical?.academic_id && s.career_ids.includes(career));
                const actualKind = graduation ? (seminar ? 'Obligatoria' : 'Optativa') : kind || motherKinds.get(norm(lastCode))?.[career] || known?.career_kinds[career] || '';
                const extraNotes = Object.entries(c).filter(([col]) => col !== columns.observaciones && col !== columns.salon && col !== columns.dia && col !== columns.hora && col !== groupCol && !['A', 'B'].includes(col) && col !== columns['enlace eva'] && col !== columns.clave && col !== columns['clave eva']).map(([, v]) => clean(v)).filter(Boolean);
                const notes = [canonical?.notes, clean(c[columns.observaciones]), ...extraNotes, ...(rawDay && !dd.length ? [`${/\d/.test(rawDay) ? 'Fechas' : 'Día o indicación'} de origen: ${rawDay}; horario: ${rawTime}.`] : [])].filter(Boolean).join('\n');
                const noDictado = /no se dict(?:a|ara|ará)/i.test(norm(clean(c[columns.observaciones]) + ' ' + rawRoom));
                if (!actualKind)
                    warnings.push('Obligatoriedad sin definir en esta fuente.');
                for (const day of dd.length ? dd : [null]) {
                    const record: ImportLesson = { id: `${book.hash.slice(0, 12)}-${sheet.name}-${row.row}-${day}`, source_code: lastCode, code: canonical?.code ?? confirmedCodes[norm(lastCode)] ?? lastCode, name: canonical?.name ?? lastName, cycle: cycle(sheet.name), career_cycles: { [career]: cycle(sheet.name) }, career_semesters: { [career]: career === 'com' ? codeEquivalences.find(r => norm(r[1]) === norm(canonical?.code ?? lastCode))?.[3] ?? curricular : curricular }, career_kinds: { [career]: actualKind }, orientation_seminars: { [career]: seminar }, group, day, start: bounds?.start ?? null, end: bounds?.end ?? null, actual_start: interval?.[0] ?? null, actual_end: interval?.[1] ?? null, ...parsed, raw_day: rawDay, raw_time: rawTime, raw_room: rawRoom, notes, sources: [{ file: book.name, sheet: sheet.name, row: row.row }], warnings, selected: true, ...(noDictado ? { source_not_taught: clean(c[columns.observaciones]) || rawRoom } : {}) };
                    if (record.code === '4022') {
                        record.excluded_reason = 'Curso Introductorio: se dicta antes de las clases y queda fuera de la distribución semanal.';
                        record.selected = false;
                    }
                    const specificSemester = semesterFrom(clean(c[columns.observaciones]));
                    if (specificSemester !== null)
                        record.career_semesters![career] = specificSemester;
                    if (record.group === 'Única' && record.day !== null && record.start !== null) {
                        const matches = (motherGroups.get(norm(lastCode)) ?? []).filter(g => g.day === record.day && g.start === record.start && g.end === record.end);
                        if (new Set(matches.map(m => m.group)).size === 1) {
                            record.group = matches[0].group;
                            record.sources.push(matches[0].source);
                        }
                    }
                    record.group = canonicalGroup(record.group);
                    const same = plan.lessons.find(p => norm(p.code) === norm(record.code) && p.day !== null && p.day === record.day && p.start !== null && p.start === record.start && p.end === record.end && JSON.stringify([...p.room_ids].sort()) === JSON.stringify([...record.room_ids].sort()) && p.modality === record.modality && (p.group === record.group || (!p.sources.some(s => s.file === book.name) && (p.group === 'Única' || record.group === 'Única'))));
                    if (same) {
                        for (const source of record.sources)
                            if (!same.sources.some(s => s.file === source.file && s.sheet === source.sheet && s.row === source.row))
                                same.sources.push(source);
                        Object.assign(same.career_kinds, record.career_kinds);
                        Object.assign(same.career_cycles, record.career_cycles);
                        same.career_semesters = { ...same.career_semesters, ...record.career_semesters };
                        same.notes = [...new Set([same.notes, record.notes].filter(Boolean))].join('\n');
                        if (record.source_not_taught)
                            same.source_not_taught = record.source_not_taught;
                        same.warnings = [...new Set([...same.warnings, ...warnings])];
                        if (same.group === 'Única')
                            same.group = record.group;
                    }
                    else
                        plan.lessons.push(record);
                }
            }
        }
    }
    if (mother) {
        const rows = mother.sheets.flatMap(s => s.rows);
        let section = '';
        for (const row of rows) {
            const c = row.cells;
            if (norm(c.A) === 'cod') {
                section = norm(c.B);
                continue;
            }
            if (/segundo|cuarto|sexto|octavo|optativas par/.test(section))
                continue;
            const related = plan.lessons.filter(l => norm(l.code) === norm(code(c.A ?? '')));
            if (!related.length)
                continue;
            const intervals = ['J', 'M', 'P', 'S', 'V', 'Y'].map(col => parseHours(clean(c[col]))).filter(Boolean);
            if (intervals.length && related.some(l => l.start !== null && !intervals.some(p => p![0] === l.start && p![1] === l.end)))
                plan.comparison.push(`${code(c.A)} · ${clean(c.B)}: hay horarios distintos entre el listado general y las planillas de carreras.`);
        }
    }
    correctSourceSemesters(plan, state);
    plan.comparison = [...new Set(plan.comparison)];
    return plan;
}
