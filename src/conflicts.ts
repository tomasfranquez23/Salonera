import { DAYS, time } from './types.ts';
import type { State, Meeting } from './types.ts';
import { overlaps } from './scheduling.ts';
import { validClassUrl } from './locations.ts';
import { teachingState } from './teaching.ts';
import { actualTimes } from './class-times.ts';
import { explicitTurn } from './groups.ts';
const classesOverlap = (a: Meeting, b: Meeting) => overlaps(actualTimes(a), actualTimes(b));
export interface Conflict {
    key: string;
    type: 'Salón' | 'Disponibilidad' | 'Docente' | 'Académico';
    meeting_ids: string[];
    message: string;
    authorized?: boolean;
    reason?: string;
    approval_stale?: boolean;
}
export function conflictFingerprint(state: State, c: Conflict) {
    return JSON.stringify(c.meeting_ids.slice().sort().map(id => {
        const m = state.meetings.find(m => m.id === id)!, g = state.commissions.find(g => g.id === m.commission_id)!, s = state.subjects.find(s => s.id === g.subject_id)!;
        return [id, m.day, m.start, m.end, m.actual_start ?? m.start, m.actual_end ?? m.end, [...m.room_ids].sort(), m.modality, m.external_location ?? '', m.teacher_ids.length ? [...m.teacher_ids].sort() : g.teacher_ids.length ? [...g.teacher_ids].sort() : [...s.teacher_ids].sort(), s.career_ids.slice().sort().map(id => [id, s.career_kinds[id], s.career_cycles?.[id] ?? s.cycle, s.career_semesters?.[id] ?? null])];
    }));
}
export function roomProblem(state: State, slot: {
    room_id: string | null;
    room_ids?: string[];
    modality?: string;
    virtual_url?: string;
    external_location?: string;
    special_room_use?: number | boolean;
    day: number;
    start: number;
    end: number;
}) {
    if (slot.modality === 'Virtual')
        return validClassUrl(slot.virtual_url) ? undefined : 'Ingresá un enlace de clase válido (http o https).';
    if (slot.modality === 'Externo')
        return slot.external_location?.trim() ? undefined : 'Indicá el espacio externo utilizado.';
    const rooms = slot.room_ids ?? (slot.room_id ? [slot.room_id] : []);
    if (!rooms.length)
        return 'Seleccioná al menos un salón.';
    for (const id of rooms) {
        const room = state.rooms.find(r => r.id === id);
        if (!room?.active)
            return 'El salón no está habilitado en esta distribución.';
        if (['203', '204'].includes(room.name) && slot.end > 1080)
            return `Salón ${room.name} bloqueado 18:00–23:00: fuera de disponibilidad de FIC.`;
        if (room.special_use && !slot.special_room_use)
            return 'El laboratorio de restauración requiere confirmar que la clase necesita ese espacio.';
        const restriction = room.restrictions.find(r => r.day === slot.day && overlaps(r, slot));
        if (restriction)
            return `Salón ${room.name} bloqueado ${time(restriction.start)}–${time(restriction.end)}: ${restriction.notes || 'No disponible'}.`;
    }
}
export function findConflicts(state: State, includeApproved = false): Conflict[] {
    state = teachingState(state);
    const result: Conflict[] = [];
    const subjects = new Map(state.subjects.map(s => [s.id, s]));
    const commissions = new Map(state.commissions.map(c => [c.id, c]));
    const teacherNames = new Map(state.teachers.map(t => [t.id, t.name]));
    const subject = (m: Meeting) => subjects.get(commissions.get(m.commission_id)!.subject_id)!;
    const teachers = new Map(state.meetings.map(m => { const c = commissions.get(m.commission_id)!; return [m.id, m.teacher_ids.length ? m.teacher_ids : c.teacher_ids.length ? c.teacher_ids : subject(m).teacher_ids]; }));
    const lessonsByGroup = new Map(state.commissions.map(c => [c.id, [] as Meeting[]]));
    for (const meeting of state.meetings)
        lessonsByGroup.get(meeting.commission_id)!.push(meeting);
    const groupsBySubject = new Map(state.subjects.map(s => [s.id, [] as Meeting[][]]));
    for (const commission of state.commissions)
        groupsBySubject.get(commission.subject_id)!.push(lessonsByGroup.get(commission.id)!);
    for (const meeting of state.meetings) {
        const problem = roomProblem(state, meeting);
        if (problem)
            result.push({ key: `availability:${meeting.id}`, type: 'Disponibilidad', meeting_ids: [meeting.id], message: `${subject(meeting).name}, ${DAYS[meeting.day]} ${time(meeting.start)}–${time(meeting.end)}: ${problem}` });
    }
    for (let i = 0; i < state.meetings.length; i++)
        for (const b of state.meetings.slice(i + 1)) {
            const a = state.meetings[i];
            if (a.day !== b.day || !overlaps(a, b))
                continue;
            const common = (a.room_ids ?? (a.room_id ? [a.room_id] : [])).filter(id => (b.room_ids ?? (b.room_id ? [b.room_id] : [])).includes(id));
            if (common.length)
                result.push({ key: `room:${[a.id, b.id].sort().join(':')}`, type: 'Salón', meeting_ids: [a.id, b.id], message: `${subject(a).name} y ${subject(b).name}, ${DAYS[a.day]} ${time(Math.max(a.start, b.start))}–${time(Math.min(a.end, b.end))}, salones ${common.map(id => state.rooms.find(r => r.id === id)?.name ?? 'no habilitado').join(', ')}.` });
            if (classesOverlap(a, b))
                for (const teacher of teachers.get(a.id)!.filter(id => teachers.get(b.id)!.includes(id)))
                    result.push({ key: `teacher:${[a.id, b.id].sort().join(':')}:${teacher}`, type: 'Docente', meeting_ids: [a.id, b.id], message: `${teacherNames.get(teacher) ?? 'Docente asignado'}: ${subject(a).name} y ${subject(b).name}, ${DAYS[a.day]} ${time(Math.max(actualTimes(a).start, actualTimes(b).start))}–${time(Math.min(actualTimes(a).end, actualTimes(b).end))}.` });
        }
    for (let i = 0; i < state.subjects.length; i++)
        for (const b of state.subjects.slice(i + 1)) {
            const a = state.subjects[i];
            if (a.academic_id === b.academic_id || /\bseminarios?\b/i.test(a.name) || /\bseminarios?\b/i.test(b.name))
                continue;
            const careers = a.career_ids.filter(id => a.career_kinds[id] === 'Obligatoria' && b.career_kinds[id] === 'Obligatoria' && (id === 'com' ? (a.career_cycles?.[id] ?? a.cycle).trim().toLowerCase() === (b.career_cycles?.[id] ?? b.cycle).trim().toLowerCase() : a.career_semesters?.[id] != null && a.career_semesters[id] === b.career_semesters?.[id])).filter(id => !state.academic_alternatives?.some(group => group.career_id === id && group.academic_ids.includes(a.academic_id) && group.academic_ids.includes(b.academic_id)));
            if (!careers.length)
                continue;
            const ag = groupsBySubject.get(a.id)!, bg = groupsBySubject.get(b.id)!;
            if (!ag.length || !bg.length)
                continue;
            const compatible = ag.some(x => bg.some(y => !x.some(m => y.some(n => m.day === n.day && classesOverlap(m, n)))));
            const pairs = ag.flat().flatMap(m => bg.flat().filter(n => n.day === m.day && classesOverlap(m, n)).map(n => [m, n] as const));
            if (compatible) {
                for (const turn of ['Matutino', 'Vespertino', 'Nocturno']) {
                    const collisions = pairs.filter(([m, n]) => explicitTurn(commissions.get(m.commission_id)!.name) === turn && explicitTurn(commissions.get(n.commission_id)!.name) === turn);
                    if (!collisions.length)
                        continue;
                    for (const career of careers)
                        result.push({ key: `academic-turn:${[a.id, b.id].sort().join(':')}:${career}:${turn}`, type: 'Académico', meeting_ids: [...new Set(collisions.flatMap(p => p.map(m => m.id)))], message: `${a.name} y ${b.name}: obligatorias de ${state.careers.find(c => c.id === career)?.name}, ${career === 'com' ? `ciclo ${a.career_cycles?.[career] ?? a.cycle}` : `semestre ${a.career_semesters?.[career]}`}. Sus grupos del turno ${turn} se superponen: ${collisions.map(([m, n]) => `${DAYS[m.day]} ${time(Math.max(actualTimes(m).start, actualTimes(n).start))}–${time(Math.min(actualTimes(m).end, actualTimes(n).end))}`).join('; ')}. La existencia de otro turno no elimina esta coincidencia.` });
                }
                continue;
            }
            for (const career of careers)
                result.push({ key: `academic:${[a.id, b.id].sort().join(':')}:${career}`, type: 'Académico', meeting_ids: [...new Set(pairs.flatMap(p => p.map(m => m.id)))], message: `${a.name} y ${b.name}: obligatorias de ${state.careers.find(c => c.id === career)?.name}, ${career === 'com' ? `ciclo ${a.career_cycles?.[career] ?? a.cycle}` : `semestre ${a.career_semesters?.[career]}`}. Todos sus grupos se superponen: ${pairs.map(([m, n]) => `${DAYS[m.day]} ${time(Math.max(m.start, n.start))}–${time(Math.min(m.end, n.end))}`).join('; ')}.` });
        }
    return result.map(c => { const approval = state.conflict_approvals?.find(a => a.key === c.key), authorized = Boolean(approval && c.type !== 'Disponibilidad' && approval.fingerprint === conflictFingerprint(state, c)); return { ...c, authorized, reason: approval?.reason, approval_stale: Boolean(approval && !authorized) }; }).filter(c => includeApproved || !c.authorized);
}
