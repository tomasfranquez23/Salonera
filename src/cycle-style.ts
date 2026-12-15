import type { Subject } from './types.ts';
import { cycleForSemester } from './curriculum.ts';
export function cycleStyle(subject: Subject, career = '') {
    const ids = career ? subject.career_ids.filter(id => id === career) : subject.career_ids;
    const cycles = ids.map(id => subject.career_cycles?.[id] || cycleForSemester(subject.career_semesters?.[id]) || subject.cycle);
    const labels = [...new Set(cycles)];
    const cycle = labels.length === 1 ? labels[0] : '';
    return cycle === 'Inicial' ? { className: 'cycle-inicial', label: 'Inicial' } : cycle === 'Profundización' ? { className: 'cycle-profundizacion', label: 'Profundización' } : cycle === 'Graduación' ? { className: 'cycle-graduacion', label: 'Graduación' } : { className: 'cycle-neutral', label: labels.length > 1 ? 'Varios ciclos' : 'Ciclo sin especificar' };
}
