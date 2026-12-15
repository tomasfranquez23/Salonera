export function cycleForSemester(semester: number | null | undefined): string | undefined {
    if (semester == null || !Number.isInteger(semester) || semester < 1 || semester > 8)
        return undefined;
    return semester <= 2 ? 'Inicial' : semester <= 5 ? 'Profundización' : 'Graduación';
}
export function curricularSemesters(data: {
    career_semesters?: Record<string, number | null>;
    career_semester_lists?: Record<string, number[]>;
}, career: string): number[] {
    const list = data.career_semester_lists?.[career];
    return list?.length ? [...list] : (data.career_semesters?.[career] ? [data.career_semesters[career]!] : []);
}
export function curricularSemesterLabel(data: Parameters<typeof curricularSemesters>[0] & {
    career_kinds?: Record<string, string>;
    career_periods?: Record<string, unknown[]>;
}, career: string) {
    const list = curricularSemesters(data, career);
    return list.length > 1 ? `Semestres ${list.join(' y ')} · Anual` : list.length ? `${list[0]}º semestre` : data.career_kinds?.[career] === 'Optativa' && data.career_periods?.[career]?.length ? 'Sin semestre curricular específico' : 'Semestre por confirmar';
}
export function curricularChange(data: Record<string, any>, career: string, semester: number | null, semesters?: number[]) {
    const career_semesters = { ...data.career_semesters, [career]: semester };
    const calculated = cycleForSemester(semester);
    const career_cycles = { ...data.career_cycles, [career]: calculated ?? data.career_cycles?.[career] ?? data.cycle ?? '' };
    const first = data.career_ids?.[0];
    return { career_semesters, career_cycles, cycle: career_cycles[first] ?? data.cycle ?? '', career_semester_lists: { ...data.career_semester_lists, [career]: semesters ?? (semester ? [semester] : []) } };
}
