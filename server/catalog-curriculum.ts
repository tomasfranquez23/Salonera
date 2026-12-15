import type { Store } from './database.ts';
import { AppError } from './database.ts';
import { cycleForSemester } from '../src/curriculum.ts';
export function seedCatalogCurriculum(store: Store) {
    const groups = new Map<string, any[]>();
    for (const row of store.all(`SELECT s.academic_id,sc.*,se.year,se.kind AS period_kind FROM subjects s JOIN semesters se ON se.id=s.semester_id JOIN subject_careers sc ON sc.subject_id=s.id JOIN academic_catalog c ON c.academic_id=s.academic_id WHERE se.demo=0 ORDER BY se.year DESC,CASE se.kind WHEN 'Par' THEN 1 ELSE 0 END DESC`)) {
        const key = row.academic_id + ':' + row.career_id;
        groups.set(key, [...(groups.get(key) ?? []), row]);
    }
    for (const rows of groups.values()) {
        const latest = rows[0], kinds = new Set(rows.map(r => r.kind)), semesters = new Set(rows.map(r => r.curricular_semester).filter(n => n != null));
        const review = kinds.size > 1 || semesters.size > 1 ? 'Clasificaciones distintas: ' + rows.map(r => `${r.period_kind === 'Impar' ? 'Primer' : 'Segundo'} semestre ${r.year}: ${r.kind}, ${r.curricular_semester ? `${r.curricular_semester}º` : 'semestre por confirmar'}`).join('; ') + '. Confirmá la referencia actual.' : '';
        store.db.prepare('INSERT OR IGNORE INTO catalog_curriculum VALUES (?,?,?,?,?,?)').run(latest.academic_id, latest.career_id, latest.kind, latest.curricular_semester, review, `${latest.period_kind === 'Impar' ? 'Primer' : 'Segundo'} semestre ${latest.year}`);
    }
    for (const row of store.all(`SELECT e.*,se.year,se.kind FROM semester_expected e JOIN semesters se ON se.id=e.semester_id WHERE se.demo=0 ORDER BY se.year DESC,CASE se.kind WHEN 'Par' THEN 1 ELSE 0 END DESC`)) {
        const details = JSON.parse(row.details_json);
        for (const career of details.career_ids ?? []) {
            const rawKind = details.career_kinds?.[career], kind = ['Obligatoria', 'Optativa'].includes(rawKind) ? rawKind : null, semester = details.career_semesters?.[career] ?? null;
            if (!store.one('SELECT academic_id FROM academic_catalog WHERE academic_id=?', row.academic_id))
                continue;
            store.db.prepare('INSERT OR IGNORE INTO catalog_curriculum VALUES (?,?,?,?,?,?)').run(row.academic_id, career, kind, cycleForSemester(semester) ? semester : null, '', `Planilla pendiente · ${row.kind === 'Impar' ? 'Primer' : 'Segundo'} semestre ${row.year}`);
        }
    }
}
export function catalogCurriculum(store: Store, academic: string) {
    const rows = store.all('SELECT * FROM catalog_curriculum WHERE academic_id=? ORDER BY career_id', academic);
    const career_years = JSON.parse(store.one('SELECT value FROM meta WHERE key=?', `catalog-years:${academic}`)?.value ?? '{}') as Record<string, 'Par' | 'Impar'>;
    return { career_years, career_ids: rows.map(r => r.career_id), career_kinds: Object.fromEntries(rows.map(r => [r.career_id, r.kind ?? ''])), career_semesters: Object.fromEntries(rows.map(r => [r.career_id, r.curricular_semester])), career_cycles: Object.fromEntries(rows.map(r => [r.career_id, cycleForSemester(r.curricular_semester) ?? ''])), curriculum_reviews: Object.fromEntries(rows.map(r => [r.career_id, r.review_reason])), curriculum_sources: Object.fromEntries(rows.map(r => [r.career_id, r.source_label])), career_semester_lists: JSON.parse(store.one('SELECT value FROM meta WHERE key=?', `catalog-semesters:${academic}`)?.value ?? '{}') as Record<string, number[]>, career_periods: JSON.parse(store.one('SELECT value FROM meta WHERE key=?', `catalog-periods:${academic}`)?.value ?? '{}') as Record<string, ('Par' | 'Impar')[]> };
}
export function saveCatalogCurriculum(store: Store, academic: string, data: Record<string, any>) {
    if (data.career_ids === undefined)
        return;
    if (!Array.isArray(data.career_ids) || new Set(data.career_ids).size !== data.career_ids.length)
        throw new AppError('Carreras inválidas.');
    const previous = store.all('SELECT * FROM catalog_curriculum WHERE academic_id=?', academic);
    const previousLists = catalogCurriculum(store, academic).career_semester_lists;
    const periodKey = `catalog-periods:${academic}`, previousPeriods = JSON.parse(store.one('SELECT value FROM meta WHERE key=?', periodKey)?.value ?? '{}');
    const suppliedPeriods = data.career_periods;
    if (suppliedPeriods !== undefined && (!suppliedPeriods || typeof suppliedPeriods !== 'object' || Array.isArray(suppliedPeriods)))
        throw new AppError('Períodos de dictado inválidos.');
    const periods: Record<string, string[]> = {};
    for (const id of data.career_ids) {
        const list = suppliedPeriods === undefined ? previousPeriods[id] ?? [] : suppliedPeriods[id] ?? [];
        if (!Array.isArray(list) || list.some((kind: unknown) => !['Impar', 'Par'].includes(kind as string)) || new Set(list).size !== list.length)
            throw new AppError('Elegí primer semestre, segundo o ambos períodos.');
        if (list.length)
            periods[id] = ['Impar', 'Par'].filter(kind => list.includes(kind));
    }
    const yearKey = 'catalog-years:' + academic, previousYears = JSON.parse(store.one('SELECT value FROM meta WHERE key=?', yearKey)?.value ?? '{}');
    const suppliedYears = data.career_years ?? previousYears;
    if (!suppliedYears || typeof suppliedYears !== 'object' || Array.isArray(suppliedYears))
        throw new AppError('Años de dictado inválidos.');
    const years: Record<string, string> = {};
    for (const id of data.career_ids) {
        const value = suppliedYears[id] ?? 'Todos';
        if (!['Todos', 'Par', 'Impar'].includes(value))
            throw new AppError('Elegí todos los años, pares o impares.');
        if (value !== 'Todos')
            years[id] = value;
    }
    const rows = data.career_ids.map((id: string) => {
        if (typeof id !== 'string' || !store.one('SELECT id FROM careers WHERE id=?', id))
            throw new AppError('La carrera ya no existe.');
        const kind = data.career_kinds?.[id] || null, semester = data.career_semesters?.[id] ?? null;
        if (kind !== null && !['Obligatoria', 'Optativa'].includes(kind))
            throw new AppError('Elegí Obligatoria u Optativa.');
        if (semester !== null && !cycleForSemester(semester))
            throw new AppError('El semestre debe estar entre 1 y 8.');
        const old = previous.find(r => r.career_id === id), changed = !old || old.kind !== kind || old.curricular_semester !== semester;
        const supplied = data.career_semester_lists?.[id], list = supplied ?? (old?.curricular_semester === semester && previousLists[id]?.length ? previousLists[id] : semester ? [semester] : []);
        if (!Array.isArray(list) || list.some((n: unknown) => typeof n !== 'number' || !cycleForSemester(n)) || new Set(list).size !== list.length || (list.length > 0 && list[0] !== semester) || (list.length > 1 && !(list.length === 2 && list[0] === 7 && list[1] === 8)))
            throw new AppError('Elegí un semestre entre 1 y 8 o la opción anual de 7.º y 8.º.');
        if (!semester && list.length)
            throw new AppError('Confirmá el semestre curricular antes de marcarlo anual.');
        const listChanged = JSON.stringify(previousLists[id] ?? (old?.curricular_semester ? [old.curricular_semester] : [])) !== JSON.stringify(list);
        const confirmed = data.confirm_curriculum === true || (Array.isArray(data.confirmed_career_ids) && data.confirmed_career_ids.includes(id));
        return { id, kind, semester, list, review: changed || listChanged || confirmed ? '' : old?.review_reason ?? '', source: changed || listChanged || confirmed ? 'Editado en catálogo general' : old?.source_label ?? 'Editado en catálogo general' };
    });
    store.db.prepare('DELETE FROM catalog_curriculum WHERE academic_id=?').run(academic);
    for (const row of rows)
        store.db.prepare('INSERT INTO catalog_curriculum VALUES (?,?,?,?,?,?)').run(academic, row.id, row.kind, row.semester, row.review, row.source);
    const lists = Object.fromEntries(rows.filter(r => r.list.length > 1).map(r => [r.id, r.list]));
    if (Object.keys(lists).length)
        store.db.prepare('INSERT INTO meta VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(`catalog-semesters:${academic}`, JSON.stringify(lists));
    else
        store.db.prepare('DELETE FROM meta WHERE key=?').run(`catalog-semesters:${academic}`);
    if (Object.keys(periods).length)
        store.db.prepare('INSERT INTO meta VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(periodKey, JSON.stringify(periods));
    else
        store.db.prepare('DELETE FROM meta WHERE key=?').run(periodKey);
    if (Object.keys(years).length)
        store.db.prepare('INSERT INTO meta VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(yearKey, JSON.stringify(years));
    else
        store.db.prepare('DELETE FROM meta WHERE key=?').run(yearKey);
}
