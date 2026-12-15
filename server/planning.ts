import { AppError } from './database.ts';
import type { Store } from './database.ts';
import { findConflicts, conflictFingerprint } from '../src/conflicts.ts';
import { canonicalGroup } from '../src/groups.ts';
import { onGrid } from '../src/scheduling.ts';
import { addCatalogSubjects } from './period-subjects.ts';
export function authorizeConflict(store: Store, data: Record<string, any>) {
    return store.transaction(() => {
        const state = store.state(data.semester_id), conflict = findConflicts(state, true).find(c => c.key === data.key);
        if (!conflict)
            throw new AppError('La coincidencia ya no existe. Actualizá la salonera.', 409);
        if (conflict.type === 'Disponibilidad')
            throw new AppError('Los bloqueos de disponibilidad no se pueden autorizar.');
        const fingerprint = conflictFingerprint(state, conflict);
        if (data.fingerprint !== fingerprint)
            throw new AppError('Las clases cambiaron. Revisá la coincidencia actual antes de autorizarla.', 409);
        const before = store.one('SELECT * FROM conflict_approvals WHERE semester_id=? AND key=?', state.active_semester, conflict.key) ?? null;
        if (data.revoke === true) {
            store.db.prepare('DELETE FROM conflict_approvals WHERE semester_id=? AND key=?').run(state.active_semester, conflict.key);
            store.audit('conflict-approval', conflict.key, 'revoke', before, { semester_id: state.active_semester });
            return { ok: true };
        }
        if (typeof data.reason !== 'string' || !data.reason.trim() || data.reason.length > 2000)
            throw new AppError('Ingresá un motivo para esta coincidencia.');
        const after = { semester_id: state.active_semester, key: conflict.key, fingerprint, reason: data.reason.trim() };
        store.db.prepare('INSERT INTO conflict_approvals VALUES (?,?,?,?) ON CONFLICT(semester_id,key) DO UPDATE SET fingerprint=excluded.fingerprint,reason=excluded.reason').run(after.semester_id, after.key, fingerprint, after.reason);
        store.audit('conflict-approval', conflict.key, 'authorize', before, after);
        return { ok: true };
    });
}
export function addExpectedSubjects(store: Store, data: Record<string, any>) {
    if (data.use_catalog === true)
        return addCatalogSubjects(store, data);
    if (!Array.isArray(data.academic_ids) || !data.academic_ids.length || data.academic_ids.length > 300)
        throw new AppError('Seleccioná las materias previstas.');
    return store.transaction(() => {
        let added = 0;
        for (const academic of new Set(data.academic_ids)) {
            const existing = store.one('SELECT id FROM subjects WHERE semester_id=? AND academic_id=?', data.semester_id, academic);
            if (existing)
                continue;
            store.save('subjects', { semester_id: data.semester_id, catalog_id: academic, cycle: data.cycle, career_ids: [data.career_id], career_kinds: { [data.career_id]: data.kind }, career_semesters: { [data.career_id]: data.curricular_semester || null }, teacher_ids: [] });
            added++;
        }
        return { added };
    });
}
export function saveScheduleRule(store: Store, data: Record<string, any>) {
    if (Array.isArray(data.rules)) {
        if (data.rules.length !== 2 || data.rules.some((r: any) => !r || Array.isArray(r.rules)))
            throw new AppError('Referencias inválidas.');
        return store.transaction(() => { for (const rule of data.rules)
            saveScheduleRule(store, rule); return { ok: true }; });
    }
    return store.transaction(() => {
        if (!store.one('SELECT id FROM academics WHERE id=?', data.academic_id) || !['Par', 'Impar'].includes(data.kind) || ![0, 1].includes(data.parity))
            throw new AppError('Referencia de horario inválida.');
        const before = store.one('SELECT * FROM schedule_rules WHERE academic_id=? AND kind=? AND parity=?', data.academic_id, data.kind, data.parity);
        if ((before?.revision ?? 0) !== data.revision)
            throw new AppError('La referencia cambió. Cerrá y volvé a abrir la materia.', 409);
        const group = typeof data.group_name === 'string' ? canonicalGroup(data.group_name.trim()) : '';
        if (group.length > 100)
            throw new AppError('El turno es demasiado largo.');
        const day = data.day == null ? null : data.day, start = data.start == null ? null : data.start, end = data.end == null ? null : data.end;
        if (day !== null && (!Number.isInteger(day) || day < 0 || day > 5))
            throw new AppError('Día de referencia inválido.');
        if ((start === null) !== (end === null) || start !== null && (!onGrid(start) || !onGrid(end) || start < 480 || end > 1380 || start >= end))
            throw new AppError('Completá inicio y finalización de referencia en :00 o :30.');
        const after = { academic_id: data.academic_id, kind: data.kind, parity: data.parity, group_name: group, day, start, end };
        store.db.prepare('INSERT INTO schedule_rules(academic_id,kind,parity,group_name,day,start,end) VALUES (?,?,?,?,?,?,?) ON CONFLICT(academic_id,kind,parity) DO UPDATE SET group_name=excluded.group_name,day=excluded.day,start=excluded.start,end=excluded.end,revision=revision+1').run(after.academic_id, after.kind, after.parity, group, day, start, end);
        store.audit('schedule-rule', data.academic_id, 'update', before ?? null, after);
        return { ok: true };
    });
}
