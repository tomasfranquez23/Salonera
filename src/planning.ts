import type { State, Subject } from './types.ts';
import { inactiveStatus, statusLabel, subjectStatus } from './teaching.ts';
import { canonicalGroup } from './groups.ts';
import { subjectPeriodPosition, classificationNeedsReview } from './period-curriculum.ts';
export function subjectWarnings(state: State, s: Subject) {
    if (!s.period_exception && subjectPeriodPosition(state, s) === 'other')
        return ['Corresponde a otro período · Revisar inclusión'];
    const status = subjectStatus(state, s.academic_id);
    if (inactiveStatus(status))
        return status?.pending ? ['Dictado por confirmar'] : [];
    const groups = state.commissions.filter(g => g.subject_id === s.id), classes = state.meetings.filter(m => groups.some(g => g.id === m.commission_id));
    const warnings: string[] = [];
    const reference = state.catalog.find(c => c.academic_id === s.academic_id);
    if (Object.values(reference?.curriculum_reviews ?? {}).some(Boolean))
        warnings.push('Referencia del catálogo por confirmar');
    if (classificationNeedsReview(state, s))
        warnings.push('Clasificación distinta del catálogo · Revisar referencia');
    if (!classes.length)
        warnings.push('Falta agregar día, horario y salón');
    for (const career of s.career_ids)
        if (career !== 'com' && s.career_kinds[career] === 'Obligatoria' && !s.career_semesters?.[career])
            warnings.push(`Falta semestre en ${state.careers.find(c => c.id === career)?.name}`);
    const year = state.semesters.find(se => se.id === state.active_semester)?.year;
    const rule = state.schedule_rules?.find(r => r.academic_id === s.academic_id && r.parity === (year ?? 0) % 2);
    if (rule && (rule.group_name || rule.day !== null || rule.start !== null) && classes.length && !classes.some(m => { const g = groups.find(g => g.id === m.commission_id)!; return (!rule.group_name || canonicalGroup(g.name).trim().toLowerCase() === canonicalGroup(rule.group_name).trim().toLowerCase()) && (rule.day === null || m.day === rule.day) && (rule.start === null || m.start === rule.start && m.end === rule.end); }))
        warnings.push(`Revisar horario de año ${year! % 2 ? 'impar' : 'par'}: no coincide con la referencia`);
    return warnings;
}
export function subjectProgress(state: State, s: Subject) { const st = subjectStatus(state, s.academic_id); return inactiveStatus(st) ? statusLabel(st) : subjectWarnings(state, s).length ? 'Pendiente de completar' : 'Con horarios'; }
