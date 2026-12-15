import type { State, SubjectStatus } from './types.ts';
export function subjectStatus(state: State, academicId: string) { return state.subject_statuses?.find(s => s.academic_id === academicId); }
export function notTaughtCode(statuses: SubjectStatus[] | undefined, code: string) { return Boolean(statuses?.some(s => (s.not_taught || s.pending) && s.code.toLowerCase() === code.toLowerCase())); }
export function inactiveStatus(status: SubjectStatus | undefined) { return Boolean(status?.not_taught || status?.pending); }
export function statusLabel(status: SubjectStatus | undefined) { return status?.not_taught ? 'No se dicta' : status?.pending ? 'Dictado por confirmar' : 'Se dicta'; }
export function teachingState(state: State): State {
    const excluded = new Set((state.subject_statuses ?? []).filter(inactiveStatus).map(s => s.academic_id));
    if (!excluded.size)
        return state;
    const subjects = state.subjects.filter(s => !excluded.has(s.academic_id)), subjectIds = new Set(subjects.map(s => s.id));
    const commissions = state.commissions.filter(c => subjectIds.has(c.subject_id)), groupIds = new Set(commissions.map(c => c.id));
    return { ...state, subjects, commissions, meetings: state.meetings.filter(m => groupIds.has(m.commission_id)) };
}
