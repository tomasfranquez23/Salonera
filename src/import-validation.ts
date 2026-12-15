import type { ImportLesson } from './import-types.ts';
import type { State } from './types.ts';
import { roomProblem } from './conflicts.ts';
import { reservationBounds } from './class-times.ts';
export function importProblems(row: ImportLesson, state: State) {
    if (row.excluded_reason)
        return [];
    const problems: string[] = [];
    if (!/^[a-z0-9]+$/i.test(row.code) || /^x+$/i.test(row.code))
        problems.push('Código académico sin confirmar.');
    if (!row.name.trim() || !row.group.trim())
        problems.push('Completá nombre y grupo.');
    const norm = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
    if (!state.catalog.some(c => norm(c.code) === norm(row.code))) {
        const same = state.catalog.filter(c => norm(c.name) === norm(row.name));
        if (same.length)
            problems.push(`Ese nombre ya existe en el catálogo con código ${same.map(c => c.code).join(', ')}. Corregí el código de la fila o actualizá la materia del catálogo para conservar su identidad.`);
    }
    if (row.day === null || !Number.isInteger(row.day) || row.day < 0 || row.day > 5)
        problems.push('Completá el día.');
    if (row.start === null || row.end === null || !Number.isInteger(row.start) || !Number.isInteger(row.end) || row.start % 30 || row.end % 30 || row.start < 480 || row.end > 1380 || row.start >= row.end)
        problems.push('Completá un horario entre 08:00 y 23:00, en :00 o :30.');
    if (row.actual_start != null || row.actual_end != null) {
        const a = row.actual_start ?? row.start, b = row.actual_end ?? row.end;
        if (a == null || b == null || !Number.isInteger(a) || !Number.isInteger(b) || a >= b || reservationBounds(a, b).start !== row.start || reservationBounds(a, b).end !== row.end)
            problems.push('La reserva debe cubrir toda la clase real, redondeando el inicio hacia abajo y el final hacia arriba.');
    }
    const careers = Object.keys(row.career_kinds);
    if (row.career_semesters && Object.values(row.career_semesters).some(n => n !== null && (!Number.isInteger(n) || n < 1 || n > 8)))
        problems.push('El semestre dentro de cada carrera debe estar entre 1 y 8, o quedar por confirmar.');
    if (!careers.length || careers.some(c => !state.careers.some(x => x.id === c) || !['Obligatoria', 'Optativa'].includes(row.career_kinds[c]) || !row.career_cycles[c]?.trim()))
        problems.push('Completá tipo y ciclo de cada carrera.');
    if (row.modality === 'Presencial' && !row.room_ids.length)
        problems.push('Seleccioná al menos un salón.');
    if (row.day !== null && row.start !== null && row.end !== null) {
        const unavailable = roomProblem(state, { ...row, day: row.day, start: row.start, end: row.end, room_id: row.room_ids[0] ?? null });
        if (unavailable)
            problems.push(unavailable);
    }
    if (row.warnings.length && !row.reviewed)
        problems.push('Revisá las observaciones de origen y marcá los datos como revisados.');
    return problems;
}
