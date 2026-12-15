import { useState } from 'react';
import type { State, Subject } from './types.ts';
import { api } from './api.ts';
import { subjectPeriodPosition, classificationNeedsReview } from './period-curriculum.ts';
export default function PeriodSubjectActions({ state, subject, onSaved }: {
    state: State;
    subject: Subject;
    onSaved: () => Promise<void>;
}) {
    const [confirm, setConfirm] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState('');
    const hasClasses = state.meetings.some(m => state.commissions.some(g => g.id === m.commission_id && g.subject_id === subject.id));
    const outside = subjectPeriodPosition(state, subject) === 'other';
    const different = classificationNeedsReview(state, subject), reference = state.catalog.find(c => c.academic_id === subject.academic_id);
    if (!outside && !subject.period_exception && hasClasses && !different)
        return null;
    async function act(action: string) { setBusy(true); setError(''); try {
        await api('/period-subject', 'POST', { subject_id: subject.id, semester_id: state.active_semester, revision: subject.revision, catalog_revision: reference?.revision, action });
        await onSaved();
        setConfirm(false);
    }
    catch (e) {
        setError((e as Error).message);
    }
    finally {
        setBusy(false);
    } }
    return <div className="period-subject-actions">
    {different && <><p>La referencia actual del catálogo tiene otra clasificación. Podés actualizar esta ficha o conservar la que corresponde a este período.</p><button className="text-button" disabled={busy} onClick={() => act('apply-reference')}>Usar referencia del catálogo</button><button className="text-button" disabled={busy} onClick={() => act('keep-classification')}>Conservar clasificación de este período</button></>}
    {outside && !subject.period_exception && <><p>Según la referencia del catálogo corresponde al otro período. Podés revisar su ficha, retirarla o mantenerla aquí por una excepción.</p><button className="text-button" disabled={busy} onClick={() => act('keep')}>Mantener en este período</button></>}
    {Boolean(subject.period_exception) && <><small>Incluida excepcionalmente en este período</small><button className="text-button" disabled={busy} onClick={() => act('review')}>Volver a revisar inclusión</button></>}
    {!hasClasses && (confirm ? <div><p>¿Retirar esta materia del período? Se conserva en el catálogo y en los demás períodos. No se marcará como «No se dicta».</p><button className="danger" disabled={busy} onClick={() => act('remove')}>Retirar del período</button><button className="text-button" disabled={busy} onClick={() => setConfirm(false)}>Cancelar</button></div> : <button className="text-button" disabled={busy} onClick={() => setConfirm(true)}>Quitar del período</button>)}
    {outside && hasClasses && !subject.period_exception && <small>Para retirarla, primero revisá y quitá sus clases. Sus reservas se conservan mientras decidís.</small>}
    {error && <p role="alert" className="subject-warning">{error}</p>}
  </div>;
}
