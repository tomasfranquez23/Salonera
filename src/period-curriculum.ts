import type { CatalogEntry, State, Subject } from './types.ts';
import { cycleForSemester, curricularSemesters } from './curriculum.ts';
type Classification = Pick<CatalogEntry, 'career_ids' | 'career_kinds' | 'career_semesters' | 'curriculum_reviews' | 'career_periods' | 'career_semester_lists' | 'career_years'>;
export function classificationReady(entry: Classification) {
    return Boolean(entry.career_ids?.length) && entry.career_ids!.every(id => ['Obligatoria', 'Optativa'].includes(entry.career_kinds?.[id] ?? '') && (cycleForSemester(entry.career_semesters?.[id]) || (entry.career_kinds?.[id] === 'Optativa' && entry.career_periods?.[id]?.length)) && !entry.curriculum_reviews?.[id]);
}
export function periodPosition(entry: Classification, kind: 'Par' | 'Impar', career?: string, year?: number): 'current' | 'other' | 'unknown' {
    const all = (entry.career_ids ?? []).filter(id => !career || career === id);
    if (!all.length)
        return 'unknown';
    const ids = all.filter(id => year === undefined || !entry.career_years?.[id] || entry.career_years[id] === (year % 2 ? 'Impar' : 'Par'));
    if (!ids.length)
        return 'other';
    const parity = kind === 'Impar' ? 1 : 0;
    if (ids.some(id => entry.career_periods?.[id]?.length ? entry.career_periods[id].includes(kind) : curricularSemesters(entry, id).some(semester => semester % 2 === parity)))
        return 'current';
    return ids.some(id => !entry.career_periods?.[id]?.length && entry.career_semesters?.[id] == null) ? 'unknown' : 'other';
}
export function subjectPeriodPosition(state: State, subject: Subject) {
    const period = state.semesters.find(s => s.id === state.active_semester);
    const reference = state.catalog.find(c => c.academic_id === subject.academic_id);
    if (Object.values(reference?.curriculum_reviews ?? {}).some(Boolean))
        return 'unknown';
    return period ? periodPosition(reference?.career_ids?.length ? reference : subject, period.kind, undefined, period.year) : 'unknown';
}
export function referenceData(entry: Pick<CatalogEntry, 'career_ids' | 'career_kinds' | 'career_semesters' | 'career_semester_lists' | 'career_periods'>, kind?: 'Par' | 'Impar') {
    const career_ids = entry.career_ids ?? [], career_semesters = Object.fromEntries(career_ids.map(id => { const semesters = curricularSemesters(entry, id); return [id, (kind ? semesters.find(n => n % 2 === (kind === 'Impar' ? 1 : 0)) : undefined) ?? entry.career_semesters?.[id] ?? null]; }));
    const career_cycles = Object.fromEntries(career_ids.map(id => [id, cycleForSemester(career_semesters[id]) ?? (entry.career_kinds?.[id] === 'Optativa' && entry.career_periods?.[id]?.length ? 'Sin ciclo especificado' : '')]));
    const career_kinds = Object.fromEntries(career_ids.map(id => [id, ['Obligatoria', 'Optativa'].includes(entry.career_kinds?.[id] ?? '') ? entry.career_kinds![id] : ''])) as Record<string, 'Obligatoria' | 'Optativa' | ''>;
    return { career_ids, career_kinds, career_semesters, career_cycles, cycle: career_cycles[career_ids[0]] ?? '' };
}
export function classificationKey(entry: Classification) { return JSON.stringify([...(entry.career_ids ?? [])].sort().map(id => [id, entry.career_kinds?.[id] ?? '', entry.career_semesters?.[id] ?? null, ...(curricularSemesters(entry, id).length > 1 ? [curricularSemesters(entry, id)] : [])])); }
export function classificationNeedsReview(state: State, subject: Subject) {
    const reference = state.catalog.find(c => c.academic_id === subject.academic_id);
    const period = state.semesters.find(s => s.id === state.active_semester);
    return Boolean(reference && classificationReady(reference) && classificationKey(referenceData(reference, period?.kind)) !== classificationKey(subject) && subject.curriculum_ack !== classificationKey(reference));
}
