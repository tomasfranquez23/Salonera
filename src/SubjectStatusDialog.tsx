import { useDialog } from './useDialog.ts';
import { useState } from 'react';
import { semesterLabel } from './labels.ts';
import { api } from './api.ts';
import type { SubjectStatus } from './types.ts';
import type { ImportDraft } from './import-types.ts';
export interface StatusTarget {
    academic_id?: string;
    code: string;
    name: string;
    year: number;
    kind: 'Par' | 'Impar';
    status?: SubjectStatus;
    draft_id?: string;
    row_id?: string;
    draft_revision?: number;
}
export default function SubjectStatusDialog({ target, onClose, onSaved }: {
    target: StatusTarget;
    onClose: () => void;
    onSaved: (draft?: ImportDraft) => Promise<void>;
}) {
    const [reason, setReason] = useState(target.status?.reason ?? ''), [message, setMessage] = useState(''), [busy, setBusy] = useState(false), [accept, setAccept] = useState(false);
    const [decision, setDecision] = useState(target.status?.not_taught ? 'not_taught' : target.status?.pending ? 'pending' : 'active');
    const inactive = Boolean(target.status?.not_taught || target.status?.pending);
    async function save() {
        if (busy)
            return;
        const notTaught = decision === 'not_taught';
        if (notTaught && !reason.trim()) {
            setMessage('Ingresá el motivo o la resolución por la que no se dicta.');
            return;
        }
        setBusy(true);
        setMessage('');
        try {
            const result = await api<{
                draft?: ImportDraft;
            }>(target.draft_id ? `/imports/${target.draft_id}/subject-status` : '/subject-status', 'POST', { year: target.year, kind: target.kind, academic_id: target.academic_id, row_id: target.row_id, draft_revision: target.draft_revision, revision: target.status?.revision ?? 0, not_taught: notTaught, pending: decision === 'pending', reason, accept_conflicts: accept });
            await onSaved(result.draft);
            onClose();
        }
        catch (e) {
            setMessage((e as Error).message);
        }
        finally {
            setBusy(false);
        }
    }
    const dialog = useDialog(onClose, busy);
    return <div className="editor-backdrop"><aside ref={dialog} className="editor subject-status-editor" role="dialog" aria-modal="true" aria-label="Dictado de la materia"><header className="editor-header"><h2>Dictado de la materia</h2><button className="secondary" disabled={busy} onClick={onClose}>Cerrar</button></header><div className="editor-body"><div className="editor-subject"><span>{target.code}</span><h3>{target.name}</h3><p>{semesterLabel(target)}</p></div><p className="inline-notice">La decisión se aplica a todos los grupos y carreras de esta materia, solo en este semestre.</p><label className="field"><span>Estado de dictado</span><select value={decision} onChange={e => setDecision(e.target.value)}><option value="active">Se dicta</option><option value="pending">Dictado por confirmar</option><option value="not_taught">No se dicta este semestre</option></select></label><p className="form-hint">Los horarios se conservan. Una materia sin dictado confirmado no ocupa salones ni genera conflictos. En los archivos para estudiantes figurará «No se dicta» o «Dictado por confirmar», con el motivo público.</p>{target.status?.previous_reason && <p className="internal-notes">Referencia del semestre anterior (no se publica): {target.status.previous_reason}</p>}<label className="field"><span>Motivo público o resolución{decision === 'not_taught' ? ' · obligatorio' : ' · opcional'}</span><textarea rows={5} maxLength={2000} value={reason} onChange={e => setReason(e.target.value)} placeholder="Este texto se verá en los archivos para estudiantes."/></label>{inactive && decision === 'active' && <label className="availability-toggle"><input type="checkbox" checked={accept} onChange={e => setAccept(e.target.checked)}/>Al reactivar, conservar posibles conflictos para revisarlos en la salonera</label>}{message && <p className="editor-message" role="alert">{message}</p>}</div><footer className="editor-footer"><button className="secondary" disabled={busy} onClick={onClose}>Cancelar</button><button className="primary" disabled={busy} onClick={save}>{busy ? 'Guardando…' : 'Guardar decisión'}</button></footer></aside></div>;
}
