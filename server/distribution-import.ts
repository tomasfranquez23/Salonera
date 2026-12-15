import { randomUUID, createHash } from 'node:crypto';
import { Store, AppError } from './database.ts';
import type { ImportPlan, ImportDraft, ImportPreview } from '../src/import-types.ts';
import { notTaughtCode } from '../src/teaching.ts';
import { canonicalGroup } from '../src/groups.ts';
import { importProblems } from '../src/import-validation.ts';
import { findConflicts } from '../src/conflicts.ts';
export function getImportDraft(store: Store, id: string): ImportDraft {
    const draft = store.one('SELECT * FROM distribution_imports WHERE id=?', id);
    if (!draft)
        throw new AppError('La propuesta de importación no existe.', 404);
    const plan = JSON.parse(draft.payload_json);
    return { id, revision: draft.revision, semester_id: draft.semester_id, plan, subject_statuses: store.statusesForPeriod(plan.year, plan.kind) };
}
export function stageImport(store: Store, plan: ImportPlan): ImportDraft {
    if (!plan.files.length || plan.lessons.length > 3000)
        throw new AppError('Propuesta de planillas inválida.');
    const id = createHash('sha256').update(JSON.stringify(plan.files.map(f => f.hash).sort())).digest('hex');
    if (!store.one('SELECT id FROM distribution_imports WHERE id=?', id))
        store.transaction(() => {
            store.db.prepare('INSERT INTO distribution_imports(id,payload_json,semester_id) VALUES (?,?,?)').run(id, JSON.stringify(plan), store.one('SELECT id FROM semesters WHERE year=? AND kind=? AND demo=0', plan.year, plan.kind)?.id ?? null);
            store.audit('imports', id, 'prepare', null, { year: plan.year, kind: plan.kind, lessons: plan.lessons.length, files: plan.files.map(f => f.name) });
        });
    return getImportDraft(store, id);
}
export function setImportSubjectStatus(store: Store, id: string, data: Record<string, any>) {
    return store.transaction(() => {
        const draft = getImportDraft(store, id);
        if (data.draft_revision !== draft.revision)
            throw new AppError('La propuesta cambió. Volvé a abrir la decisión de dictado.', 409);
        const row = draft.plan.lessons.find(r => r.id === data.row_id && !r.excluded_reason);
        if (!row)
            throw new AppError('La materia no forma parte de esta propuesta.', 404);
        let catalog = store.one('SELECT * FROM academic_catalog WHERE code=? COLLATE NOCASE', row.code);
        if (!catalog) {
            const identityIssue = importProblems(row, store.state()).find(p => p.startsWith('Ese nombre ya existe') || p.startsWith('Código académico') || p.startsWith('Completá nombre'));
            if (identityIssue)
                throw new AppError(identityIssue);
            catalog = store.saveCatalog(undefined, { code: row.code, name: row.name, notes: row.notes, semester_id: store.active() });
        }
        const result = store.setSubjectStatus({ ...data, year: draft.plan.year, kind: draft.plan.kind, academic_id: catalog.academic_id });
        return { ...result, draft: getImportDraft(store, id) };
    });
}
export function saveImportDraft(store: Store, id: string, revision: number, plan: ImportPlan) {
    return store.transaction(() => {
        const previous = getImportDraft(store, id);
        if (previous.revision !== revision)
            throw new AppError('La revisión cambió en otra ventana. Volvé a abrirla.', 409);
        if (!Array.isArray(plan.lessons) || plan.lessons.length !== previous.plan.lessons.length || plan.year !== previous.plan.year || plan.kind !== previous.plan.kind)
            throw new AppError('No se puede cambiar la estructura ni el período de la propuesta.');
        const expected = new Set(previous.plan.lessons.map(l => l.id));
        if (new Set(plan.lessons.map(l => l.id)).size !== expected.size || plan.lessons.some(l => !expected.has(l.id)))
            throw new AppError('Las filas de origen no coinciden.');
        if (!['pending', 'careers', 'master'].includes(plan.authority))
            throw new AppError('Fuente de importación inválida.');
        for (const row of plan.lessons) {
            if ([row.code, row.name, row.group, row.cycle].some(v => typeof v !== 'string' || v.length > 200) || typeof row.selected !== 'boolean' || !['Presencial', 'Virtual', 'Externo'].includes(row.modality) || !Array.isArray(row.room_ids) || row.room_ids.length > 30 || row.room_ids.some(r => typeof r !== 'string') || !row.career_kinds || typeof row.career_kinds !== 'object' || Array.isArray(row.career_kinds) || !row.career_cycles || typeof row.career_cycles !== 'object' || Array.isArray(row.career_cycles))
                throw new AppError('Revisá los campos de la propuesta.');
            const original = previous.plan.lessons.find(l => l.id === row.id)!;
            if (original.meeting_id) {
                Object.assign(row, original);
                continue;
            }
            row.group = canonicalGroup(row.group);
            if (typeof row.notes !== 'string' || row.notes.length > 10000)
                throw new AppError('Revisá las observaciones de la materia.');
            row.sources = original.sources;
            row.meeting_id = original.meeting_id;
            row.raw_day = original.raw_day;
            row.raw_time = original.raw_time;
            row.raw_room = original.raw_room;
            row.warnings = original.warnings;
            row.excluded_reason = original.excluded_reason;
        }
        plan.files = previous.plan.files;
        plan.ignored = previous.plan.ignored;
        plan.comparison = previous.plan.comparison;
        store.db.prepare('UPDATE distribution_imports SET payload_json=?,revision=revision+1 WHERE id=?').run(JSON.stringify(plan), id);
        return getImportDraft(store, id);
    });
}
export function commitImport(store: Store, id: string, revision: number, acceptConflicts: boolean) {
    return store.transaction(() => {
        const draft = getImportDraft(store, id), plan = draft.plan;
        if (draft.revision !== revision)
            throw new AppError('Guardá o recargá la revisión antes de importar.', 409);
        if (plan.authority !== 'careers')
            throw new AppError('Confirmá primero las planillas de carreras como fuente de esta propuesta.');
        const rows = plan.lessons.filter(l => l.selected && !l.meeting_id && !l.excluded_reason && !notTaughtCode(draft.subject_statuses, l.code));
        if (!rows.length)
            throw new AppError('No hay clases nuevas seleccionadas para importar.');
        const originalActive = store.active();
        let semester = draft.semester_id;
        if (!semester)
            semester = store.one('SELECT id FROM semesters WHERE year=? AND kind=? AND demo=0', plan.year, plan.kind)?.id ?? store.createSemester({ year: plan.year, kind: plan.kind }).id;
        const state = store.state(semester!);
        for (const row of rows) {
            const errors = importProblems(row, state);
            if (errors.length)
                throw new AppError(`${row.code} · ${row.name}: ${errors.join(' ')}`);
        }
        const beforeConflicts = findConflicts(state);
        for (const row of rows) {
            let catalog = store.one('SELECT * FROM academic_catalog WHERE code=? COLLATE NOCASE', row.code);
            if (!catalog)
                catalog = store.saveCatalog(undefined, { code: row.code, name: row.name, semester_id: semester });
            let subject = store.one('SELECT * FROM subjects WHERE semester_id=? AND academic_id=?', semester, catalog.academic_id);
            if (!subject) {
                const sid = randomUUID();
                store.db.prepare('INSERT INTO subjects(id,semester_id,academic_id,code,name,cycle,kind,notes) VALUES (?,?,?,?,?,?,?,?)').run(sid, semester, catalog.academic_id, catalog.code, catalog.name, row.cycle || Object.values(row.career_cycles)[0], Object.values(row.career_kinds)[0], row.notes);
                subject = store.one('SELECT * FROM subjects WHERE id=?', sid)!;
            }
            for (const [career, kind] of Object.entries(row.career_kinds)) {
                const previous = store.one('SELECT kind,cycle,orientation_seminar FROM subject_careers WHERE subject_id=? AND career_id=?', subject.id, career);
                if (previous && (previous.kind !== kind || previous.cycle !== row.career_cycles[career]))
                    throw new AppError(`${row.code}: las filas difieren en tipo o ciclo para una misma carrera. Revisalas.`, 409);
                store.db.prepare('INSERT OR IGNORE INTO subject_careers(subject_id,career_id,kind,cycle,orientation_seminar,curricular_semester) VALUES (?,?,?,?,?,?)').run(subject.id, career, kind, row.career_cycles[career], row.orientation_seminars?.[career] ? 1 : 0, row.career_semesters?.[career] ?? null);
            }
            let group = store.one('SELECT * FROM commissions WHERE subject_id=? AND name=?', subject.id, row.group);
            if (!group) {
                const cid = randomUUID();
                store.db.prepare('INSERT INTO commissions(id,subject_id,name,notes) VALUES (?,?,?,?)').run(cid, subject.id, row.group, '');
                group = store.one('SELECT * FROM commissions WHERE id=?', cid)!;
            }
            const exact = store.all('SELECT * FROM meetings WHERE commission_id=? AND day=? AND start=? AND end=? AND modality=?', group.id, row.day, row.start, row.end, row.modality).find(m => JSON.stringify(store.refs('meeting_rooms', 'meeting_id', m.id, 'room_id').sort()) === JSON.stringify([...row.room_ids].sort()) && (m.virtual_url ?? '') === (row.virtual_url ?? '') && (m.external_location ?? '') === (row.external_location ?? ''));
            if (exact) {
                row.meeting_id = exact.id;
                continue;
            }
            const mid = randomUUID();
            store.db.prepare('INSERT INTO meetings(id,commission_id,day,room_id,start,end,notes,modality,virtual_url,external_location,special_room_use,actual_start,actual_end) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)').run(mid, group.id, row.day, row.modality !== 'Presencial' ? null : row.room_ids[0], row.start, row.end, row.notes, row.modality, row.modality === 'Virtual' ? row.virtual_url ?? '' : '', row.modality === 'Externo' ? row.external_location ?? '' : '', row.special_room_use ? 1 : 0, row.actual_start ?? row.start, row.actual_end ?? row.end);
            for (const room of row.modality !== 'Presencial' ? [] : row.room_ids)
                store.db.prepare('INSERT INTO meeting_rooms VALUES (?,?)').run(mid, room);
            row.meeting_id = mid;
            store.audit('meetings', mid, 'import', null, store.hydrate('meetings', store.one('SELECT * FROM meetings WHERE id=?', mid)!));
        }
        const introduced = findConflicts(store.state(semester!)).filter(c => !beforeConflicts.some(p => p.key === c.key));
        if (introduced.length && !acceptConflicts)
            throw new AppError(`La importación contiene ${introduced.length} conflictos. Revisá «Conflictos antes de importar» y marcá la opción de conservarlos si corresponden a los datos de origen.`, 409);
        store.db.prepare('UPDATE distribution_imports SET payload_json=?,semester_id=?,revision=revision+1 WHERE id=?').run(JSON.stringify(plan), semester, id);
        store.audit('imports', id, 'import', null, { semester_id: semester, lessons: rows.length, conflicts: introduced.length, previous_active: originalActive });
        store.setActive(semester!);
        return { draft: getImportDraft(store, id), imported: rows.length, conflicts: introduced };
    });
}
export function previewImport(store: Store, id: string, revision: number): ImportPreview {
    return store.transaction(() => {
        const draft = getImportDraft(store, id);
        if (draft.revision !== revision)
            throw new AppError('La propuesta cambió. Actualizá la revisión antes de comprobar los conflictos.', 409);
        store.db.exec('SAVEPOINT preview_import');
        try {
            let semester = draft.semester_id;
            if (!semester)
                semester = store.one('SELECT id FROM semesters WHERE year=? AND kind=? AND demo=0', draft.plan.year, draft.plan.kind)?.id ?? store.createSemester({ year: draft.plan.year, kind: draft.plan.kind }).id;
            const state = store.state(semester!), problems: ImportPreview['problems'] = [];
            let eligible = 0, skipped = 0;
            for (const row of draft.plan.lessons) {
                if (row.meeting_id || row.excluded_reason || !row.selected)
                    continue;
                if (notTaughtCode(draft.subject_statuses, row.code)) {
                    skipped++;
                    row.selected = false;
                    continue;
                }
                const errors = importProblems(row, state);
                if (errors.length) {
                    problems.push({ row_id: row.id, message: `${row.code} · ${row.name}: ${errors.join(' ')}` });
                    row.selected = false;
                }
                else
                    eligible++;
            }
            if (!eligible)
                return { revision, eligible, skipped_not_taught: skipped, problems, conflicts: [] };
            draft.plan.authority = 'careers';
            store.db.prepare('UPDATE distribution_imports SET semester_id=?,payload_json=? WHERE id=?').run(semester, JSON.stringify(draft.plan), id);
            const result = commitImport(store, id, revision, true), after = store.state(semester!);
            const conflicts = result.conflicts.map(conflict => ({ ...conflict, classes: conflict.meeting_ids.map(meetingId => {
                    const meeting = after.meetings.find(m => m.id === meetingId)!, group = after.commissions.find(g => g.id === meeting.commission_id)!, subject = after.subjects.find(s => s.id === group.subject_id)!;
                    const row = result.draft.plan.lessons.find(r => r.meeting_id === meetingId && !draft.plan.lessons.some(old => old.id === r.id && old.meeting_id));
                    return { row_id: row?.id, meeting_id: row ? undefined : meeting.id, semester_id: semester!, code: subject.code, name: subject.name, group: group.name, day: meeting.day, start: meeting.start, end: meeting.end, location: meeting.modality === 'Virtual' ? 'Virtual' : meeting.modality === 'Externo' ? meeting.external_location ?? 'Espacio externo' : meeting.room_ids.map(id => after.rooms.find(r => r.id === id)?.name ?? '').join(', ') };
                }) }));
            return { revision, eligible, skipped_not_taught: skipped, problems, conflicts };
        }
        finally {
            store.db.exec('ROLLBACK TO preview_import; RELEASE preview_import');
        }
    });
}
