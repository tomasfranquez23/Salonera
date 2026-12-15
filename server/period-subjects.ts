import type { Store } from './database.ts';
import { AppError } from './database.ts';
import { classificationReady, periodPosition, referenceData, subjectPeriodPosition, classificationKey } from '../src/period-curriculum.ts';
import type { Subject } from '../src/types.ts';
import { catalogCurriculum } from './catalog-curriculum.ts';
import { cycleForSemester } from '../src/curriculum.ts';
export function addCatalogSubjects(store: Store, data: Record<string, any>) {
    if (!Array.isArray(data.academic_ids) || !data.academic_ids.length || data.academic_ids.length > 300)
        throw new AppError('Seleccioná las materias que querés agregar.');
    return store.transaction(() => {
        const state = store.state(data.semester_id), period = state.semesters.find(s => s.id === data.semester_id);
        if (!period)
            throw new AppError('El período ya no existe.', 404);
        let added = 0;
        for (const academic of new Set<string>(data.academic_ids)) {
            if (store.one('SELECT id FROM subjects WHERE semester_id=? AND academic_id=?', period.id, academic))
                continue;
            const entry = state.catalog.find(c => c.academic_id === academic);
            if (!entry)
                throw new AppError('La materia ya no existe en el catálogo.', 404);
            if (data.catalog_revisions?.[academic] !== entry.revision)
                throw new AppError(`Cambió la referencia de ${entry.name}. Volvé a revisar la selección.`, 409);
            if (!classificationReady(entry))
                throw new AppError(`Completá o confirmá la clasificación de ${entry.name} en el catálogo.`);
            const other = periodPosition(entry, period.kind, undefined, period.year) === 'other';
            if (other && data.allow_other_periods !== true)
                throw new AppError(`${entry.name} corresponde a otro período. Usá la opción para agregar materias de otros semestres.`);
            const subject = store.save('subjects', { semester_id: period.id, catalog_id: academic, ...referenceData(entry, period.kind), teacher_ids: [] });
            if (other) {
                store.db.prepare('UPDATE subjects SET period_exception=1 WHERE id=?').run(subject.id);
                store.audit('period-subject', subject.id, 'include-exception', null, { semester_id: period.id, academic_id: academic });
            }
            added++;
        }
        return { added };
    });
}
export function reviewPeriodSubject(store: Store, data: Record<string, any>) {
    return store.transaction(() => {
        const row = store.one('SELECT * FROM subjects WHERE id=? AND semester_id=?', data.subject_id, data.semester_id);
        if (!row)
            throw new AppError('La materia ya no está incluida en este período.', 404);
        if (row.revision !== data.revision)
            throw new AppError('La materia cambió. Volvé a revisar su inclusión.', 409);
        const subject = store.hydrate('subjects', row) as Subject, state = store.state(row.semester_id);
        if (data.action === 'apply-reference' || data.action === 'keep-classification') {
            const entry = state.catalog.find(c => c.academic_id === subject.academic_id);
            if (!entry || !classificationReady(entry))
                throw new AppError('Primero completá la clasificación del catálogo.');
            if (data.catalog_revision !== entry.revision)
                throw new AppError('El catálogo cambió. Volvé a revisar su referencia.', 409);
            if (data.action === 'apply-reference')
                store.save('subjects', { ...subject, ...referenceData(entry, state.semesters.find(s => s.id === state.active_semester)?.kind) }, subject.id);
            else
                store.db.prepare('UPDATE subjects SET curriculum_ack=?,revision=revision+1 WHERE id=?').run(classificationKey(entry), subject.id);
            store.audit('period-subject', subject.id, data.action, subject, store.hydrate('subjects', store.one('SELECT * FROM subjects WHERE id=?', subject.id)!));
        }
        else if (data.action === 'keep') {
            if (subjectPeriodPosition(state, subject) !== 'other')
                throw new AppError('La clasificación cambió. Actualizá la revisión.', 409);
            store.db.prepare('UPDATE subjects SET period_exception=1,revision=revision+1 WHERE id=?').run(row.id);
            store.audit('period-subject', row.id, 'keep-exception', subject, store.hydrate('subjects', store.one('SELECT * FROM subjects WHERE id=?', row.id)!));
        }
        else if (data.action === 'review') {
            store.db.prepare('UPDATE subjects SET period_exception=0,revision=revision+1 WHERE id=?').run(row.id);
            store.audit('period-subject', row.id, 'review-exception', subject, { semester_id: row.semester_id, period_exception: 0 });
        }
        else if (data.action === 'remove') {
            const classes = store.one('SELECT count(*) AS n FROM meetings m JOIN commissions c ON c.id=m.commission_id WHERE c.subject_id=?', row.id)!.n;
            if (classes)
                throw new AppError(`Esta materia tiene ${classes} clases. Revisá y quitá sus horarios antes de retirarla del período. No se eliminó ninguna reserva.`, 409);
            for (const draft of store.all('SELECT * FROM distribution_imports WHERE semester_id=?', row.semester_id)) {
                const plan = JSON.parse(draft.payload_json);
                let changed = false;
                for (const lesson of plan.lessons)
                    if (lesson.selected && lesson.code.toLowerCase() === row.code.toLowerCase()) {
                        lesson.selected = false;
                        changed = true;
                    }
                if (changed)
                    store.db.prepare('UPDATE distribution_imports SET payload_json=?,revision=revision+1 WHERE id=?').run(JSON.stringify(plan), draft.id);
            }
            store.db.prepare("DELETE FROM reservation_requests WHERE json_extract(response_json,'$.subject.id')=?").run(row.id);
            store.db.prepare('DELETE FROM semester_expected WHERE semester_id=? AND academic_id=?').run(row.semester_id, row.academic_id);
            store.db.prepare('DELETE FROM subjects WHERE id=?').run(row.id);
            store.audit('period-subject', row.id, 'remove', subject, { semester_id: row.semester_id, academic_id: row.academic_id });
        }
        else
            throw new AppError('Acción de revisión inválida.');
        return { ok: true };
    });
}
export function bulkClassifyCatalog(store: Store, data: Record<string, any>) {
    if (!Array.isArray(data.academic_ids) || !data.academic_ids.length || data.academic_ids.length > 300)
        throw new AppError('Seleccioná las materias del catálogo.');
    if (!['Obligatoria', 'Optativa'].includes(data.kind) || !cycleForSemester(data.curricular_semester))
        throw new AppError('Elegí tipo y semestre para la clasificación.');
    return store.transaction(() => {
        let updated = 0;
        for (const academic of new Set<string>(data.academic_ids)) {
            const entry = store.one('SELECT * FROM academic_catalog WHERE academic_id=?', academic);
            if (!entry)
                throw new AppError('La materia ya no existe.', 404);
            if (data.catalog_revisions?.[academic] !== entry.revision)
                throw new AppError('El catálogo cambió. Revisá las materias seleccionadas.', 409);
            const current = catalogCurriculum(store, academic), career = data.career_id;
            store.saveCatalog(academic, { ...entry, ...current, confirmed_career_ids: [career], career_ids: [...new Set([...current.career_ids, career])], career_kinds: { ...current.career_kinds, [career]: data.kind }, career_semesters: { ...current.career_semesters, [career]: data.curricular_semester }, career_semester_lists: { ...current.career_semester_lists, [career]: [data.curricular_semester] } }, false);
            updated++;
        }
        return { updated };
    });
}
