import type { Semester } from './types.ts';
export function semesterLabel(semester: Pick<Semester, 'kind' | 'year'>) {
    return `${semester.kind === 'Impar' ? 'Primer' : 'Segundo'} semestre ${semester.year}`;
}
export function groupLabel(name: string) {
    return name.trim().toLocaleLowerCase('es') === 'única' ? 'Un solo grupo' : name;
}
