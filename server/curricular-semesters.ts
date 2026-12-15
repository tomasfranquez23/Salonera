import type { Store } from './database.ts';
import { AppError } from './database.ts';
import type { ImportPlan } from '../src/import-types.ts';
import type { State } from '../src/types.ts';
export const archivologiaSemesters = [
    { code: '26013', name: 'Diseño asistido de software', semester: 3 },
    { code: '4040', name: 'Estadística Básica', semester: 3 },
    { code: 'a302a', name: 'Gestión Documental II', semester: 3 },
    { code: '9002', name: 'Comprensión Lectora en Inglés', semester: 3 },
    { code: '205', name: 'Organización Documental', semester: 3 },
    { code: 'CONV1', name: 'Conservación I: Conservación Preventiva y Gestión de Riesgos', semester: 5 },
    { code: 'A505A', name: 'Evaluación Documental', semester: 5 },
    { code: 'A406', name: 'Difusión Archivística', semester: 5 },
    { code: '500', name: 'Organización del Conocimiento y Recuperación de la Información', semester: 5 },
];
const normalized = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().replace(/\s+/g, ' ').toLowerCase();
export function confirmedSemester(career: string, ...codes: string[]) {
    if (career !== 'arc')
        return undefined;
    return archivologiaSemesters.find(r => codes.some(code => code.toLowerCase() === r.code.toLowerCase()))?.semester;
}
export function correctSourceSemesters(plan: ImportPlan, state: State) {
    for (const row of plan.lessons) {
        if (!('arc' in row.career_kinds))
            continue;
        const entry = state.catalog.find(c => c.code.toLowerCase() === row.code.toLowerCase() || c.aliases?.some(a => a.toLowerCase() === row.code.toLowerCase()));
        const semester = confirmedSemester('arc', row.code, row.source_code ?? '', ...(entry?.aliases ?? []));
        if (semester !== undefined)
            row.career_semesters = { ...row.career_semesters, arc: semester };
    }
}
export function applyArchivologiaSemesters(store: Store) {
    const marker = 'archivologia-semesters-confirmed-20261112';
    return store.transaction(() => {
        if (store.one('SELECT value FROM meta WHERE key=?', marker))
            return { subjects: 0, expected: 0, drafts: 0, alreadyApplied: true };
        const targets = new Map<string, number>(), codeTargets = new Map<string, number>();
        for (const correction of archivologiaSemesters) {
            const entries = store.all('SELECT DISTINCT c.* FROM academic_catalog c LEFT JOIN academic_aliases a ON a.academic_id=c.academic_id WHERE c.code=? COLLATE NOCASE OR a.code=? COLLATE NOCASE', correction.code, correction.code);
            if (entries.length > 1)
                throw new AppError(`El código ${correction.code} identifica más de una materia. No se aplicó la corrección.`);
            if (!entries.length)
                continue;
            const entry = entries[0];
            if (normalized(entry.name) !== normalized(correction.name))
                throw new AppError(`Revisá ${correction.code}: cambió el nombre de la materia. No se aplicó la corrección.`);
            targets.set(entry.academic_id, correction.semester);
            codeTargets.set(entry.code.toLowerCase(), correction.semester);
            codeTargets.set(correction.code.toLowerCase(), correction.semester);
            for (const alias of store.all('SELECT code FROM academic_aliases WHERE academic_id=?', entry.academic_id))
                codeTargets.set(alias.code.toLowerCase(), correction.semester);
        }
        let subjects = 0, expected = 0, drafts = 0;
        for (const [academic, semester] of targets) {
            for (const row of store.all("SELECT s.* FROM subjects s JOIN semesters se ON se.id=s.semester_id JOIN subject_careers sc ON sc.subject_id=s.id WHERE se.demo=0 AND s.academic_id=? AND sc.career_id='arc' AND (sc.curricular_semester IS NULL OR sc.curricular_semester<>?)", academic, semester)) {
                const before = store.hydrate('subjects', row);
                store.db.prepare("UPDATE subject_careers SET curricular_semester=? WHERE subject_id=? AND career_id='arc'").run(semester, row.id);
                store.db.prepare('UPDATE subjects SET revision=revision+1 WHERE id=?').run(row.id);
                store.audit('subjects', row.id, 'correct-curricular-semester', before, store.hydrate('subjects', store.one('SELECT * FROM subjects WHERE id=?', row.id)!));
                subjects++;
            }
            for (const row of store.all('SELECT e.* FROM semester_expected e JOIN semesters se ON se.id=e.semester_id WHERE se.demo=0 AND e.academic_id=?', academic)) {
                const details = JSON.parse(row.details_json);
                if (!details.career_ids?.includes('arc') || details.career_semesters?.arc === semester)
                    continue;
                const before = structuredClone(details);
                details.career_semesters = { ...details.career_semesters, arc: semester };
                store.db.prepare('UPDATE semester_expected SET details_json=? WHERE semester_id=? AND academic_id=?').run(JSON.stringify(details), row.semester_id, academic);
                store.audit('expected-subject', academic, 'correct-curricular-semester', { semester_id: row.semester_id, ...before }, { semester_id: row.semester_id, ...details });
                expected++;
            }
        }
        for (const draft of store.all('SELECT * FROM distribution_imports')) {
            const plan: ImportPlan = JSON.parse(draft.payload_json), changes: {
                id: string;
                before: number | null;
                after: number;
            }[] = [];
            for (const row of plan.lessons) {
                if (!('arc' in row.career_kinds))
                    continue;
                const semester = codeTargets.get(row.code.toLowerCase());
                if (semester === undefined || row.career_semesters?.arc === semester)
                    continue;
                changes.push({ id: row.id, before: row.career_semesters?.arc ?? null, after: semester });
                row.career_semesters = { ...row.career_semesters, arc: semester };
            }
            if (!changes.length)
                continue;
            store.db.prepare('UPDATE distribution_imports SET payload_json=?,revision=revision+1 WHERE id=?').run(JSON.stringify(plan), draft.id);
            store.audit('imports', draft.id, 'correct-curricular-semester', { revision: draft.revision }, { reason: 'Semestres curriculares de Archivología confirmados por el responsable; no son créditos.', changes });
            drafts++;
        }
        store.db.prepare('INSERT INTO meta VALUES (?,?)').run(marker, JSON.stringify({ subjects, expected, drafts }));
        return { subjects, expected, drafts, alreadyApplied: false };
    });
}
