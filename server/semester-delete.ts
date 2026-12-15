import { backup, DatabaseSync } from 'node:sqlite';
import { createHash, randomUUID } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { mkdirSync } from 'node:fs';
import { AppError } from './database.ts';
import type { Store } from './database.ts';
import { semesterLabel } from '../src/labels.ts';
export function semesterDeletion(store: Store, id: string) {
    const semester = store.one('SELECT * FROM semesters WHERE id=? AND demo=0', id);
    if (!semester)
        throw new AppError('El semestre ya no existe.', 404);
    const state = store.state(id);
    const imports = store.all('SELECT * FROM distribution_imports ORDER BY id').filter(d => d.semester_id === id || JSON.parse(d.payload_json).lessons.some((r: any) => state.meetings.some(m => m.id === r.meeting_id)));
    const publications = store.all('SELECT * FROM publications WHERE semester_id=? ORDER BY id', id);
    const snapshot = { semester, subjects: state.subjects, expected: state.expected_courses, commissions: state.commissions, meetings: state.meetings, approvals: state.conflict_approvals, availability: store.all('SELECT * FROM semester_rooms WHERE semester_id=? ORDER BY room_id', id), restrictions: store.all('SELECT * FROM room_restrictions WHERE semester_id=? ORDER BY id', id), statuses: store.statusesForSemester(id), imports, publications };
    return { id, label: semesterLabel(semester as any), subjects: state.subjects.length, classes: state.meetings.length, publications: publications.length, fingerprint: createHash('sha256').update(JSON.stringify(snapshot)).digest('hex') };
}
export async function deleteSemester(store: Store, id: string, data: Record<string, unknown>) {
    const info = semesterDeletion(store, id);
    if (data.confirm !== info.label)
        throw new AppError('Confirmá el semestre que querés eliminar.');
    if (data.fingerprint !== info.fingerprint)
        throw new AppError('El semestre cambió. Cerrá y volvé a abrir la confirmación.', 409);
    const filename = store.one('PRAGMA database_list')?.file;
    if (!filename)
        throw new AppError('No se puede crear la copia previa de esta base. No se eliminó el semestre.', 409);
    const directory = resolve(process.env.SALONERA_BACKUP_DIR ?? resolve(dirname(filename), '..', 'backups'));
    mkdirSync(directory, { recursive: true });
    const destination = resolve(directory, `antes-eliminar-semestre-${randomUUID()}.sqlite`);
    await backup(store.db, destination);
    const copy = new DatabaseSync(destination, { readOnly: true });
    try {
        if (copy.prepare('PRAGMA integrity_check').get()?.integrity_check !== 'ok')
            throw new AppError('La copia previa no pasó la verificación. No se eliminó el semestre.', 409);
    }
    finally {
        copy.close();
    }
    return store.transaction(() => {
        if (semesterDeletion(store, id).fingerprint !== info.fingerprint)
            throw new AppError('El semestre cambió durante la confirmación. Volvé a revisarlo.', 409);
        const semester = store.one('SELECT year,kind FROM semesters WHERE id=?', id)!;
        const subjects = new Set(store.all('SELECT id FROM subjects WHERE semester_id=?', id).map(s => s.id));
        const meetings = new Set(store.all('SELECT m.id FROM meetings m JOIN commissions c ON c.id=m.commission_id JOIN subjects s ON s.id=c.subject_id WHERE s.semester_id=?', id).map(m => m.id));
        for (const draft of store.all('SELECT * FROM distribution_imports')) {
            const plan = JSON.parse(draft.payload_json);
            let changed = draft.semester_id === id;
            for (const row of plan.lessons)
                if (meetings.has(row.meeting_id)) {
                    delete row.meeting_id;
                    row.selected = false;
                    changed = true;
                }
            if (changed)
                store.db.prepare('UPDATE distribution_imports SET semester_id=?,payload_json=?,revision=revision+1 WHERE id=?').run(draft.semester_id === id ? null : draft.semester_id, JSON.stringify(plan), draft.id);
        }
        for (const request of store.all('SELECT id,response_json FROM reservation_requests'))
            if (subjects.has(JSON.parse(request.response_json).subject?.id))
                store.db.prepare('DELETE FROM reservation_requests WHERE id=?').run(request.id);
        store.db.prepare('DELETE FROM publications WHERE semester_id=?').run(id);
        store.db.prepare('DELETE FROM room_restrictions WHERE semester_id=?').run(id);
        store.db.prepare('DELETE FROM semester_rooms WHERE semester_id=?').run(id);
        store.db.prepare('DELETE FROM subjects WHERE semester_id=?').run(id);
        store.db.prepare('DELETE FROM semester_subject_status WHERE year=? AND kind=?').run(semester.year, semester.kind);
        store.db.prepare('DELETE FROM semesters WHERE id=?').run(id);
        if (store.active() === id) {
            const next = store.one('SELECT id FROM semesters WHERE demo=0 ORDER BY year DESC,kind LIMIT 1');
            if (next)
                store.setActive(next.id);
            else
                store.db.prepare("DELETE FROM meta WHERE key='active_semester'").run();
        }
        store.audit('semesters', id, 'delete', info, { backup: destination });
        return { ok: true, backup_created: true };
    });
}
