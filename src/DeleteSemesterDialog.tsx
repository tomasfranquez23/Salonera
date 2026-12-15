import { useEffect, useRef, useState } from 'react';
import { api } from './api.ts';
import type { Semester } from './types.ts';
import { semesterLabel } from './labels.ts';
interface Preview {
    id: string;
    label: string;
    subjects: number;
    classes: number;
    publications: number;
    fingerprint: string;
}
export default function DeleteSemesterDialog({ semester, onClose, onDeleted }: {
    semester: Semester;
    onClose: () => void;
    onDeleted: () => Promise<void>;
}) {
    const [preview, setPreview] = useState<Preview>(), [message, setMessage] = useState(''), [confirm, setConfirm] = useState(false), [busy, setBusy] = useState(false);
    const dialog = useRef<HTMLElement>(null);
    useEffect(() => { const previous = document.activeElement; dialog.current?.querySelector('button')?.focus(); return () => { if (previous instanceof HTMLElement)
        previous.focus(); }; }, []);
    useEffect(() => { api<Preview>(`/semesters/${semester.id}/deletion`).then(setPreview).catch(e => setMessage(e.message)); }, [semester.id]);
    async function remove() { if (!preview || !confirm || busy)
        return; setBusy(true); setMessage(''); try {
        await api(`/semesters/${semester.id}`, 'DELETE', { fingerprint: preview.fingerprint, confirm: preview.label });
        await onDeleted();
        onClose();
    }
    catch (e) {
        setMessage((e as Error).message);
        setBusy(false);
    } }
    return <div className="editor-backdrop"><aside ref={dialog} className="editor delete-semester-dialog" role="dialog" aria-modal="true" aria-label="Eliminar semestre" onKeyDown={e => { if (e.key === 'Escape' && !busy) {
        e.preventDefault();
        onClose();
    } if (e.key === 'Tab') {
        const controls = Array.from(dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled)') ?? []), first = controls[0], last = controls.at(-1);
        if (e.shiftKey && document.activeElement === first) {
            e.preventDefault();
            last?.focus();
        }
        else if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault();
            first?.focus();
        }
    } }}><header className="editor-header"><h2>Eliminar semestre</h2><button className="secondary" disabled={busy} onClick={onClose}>Cerrar</button></header><div className="editor-body"><h3>{semesterLabel(semester)}</h3>{preview ? <><p>Se eliminarán {preview.subjects} materias del semestre, {preview.classes} clases y {preview.publications} versiones definitivas.</p><p>El catálogo general, los docentes, los salones y los otros semestres se conservan. Antes de eliminar se crea una copia de seguridad automáticamente.</p><label className="delete-confirm"><input type="checkbox" checked={confirm} onChange={e => setConfirm(e.target.checked)}/>Confirmo que quiero eliminar este semestre y sus horarios.</label></> : <p>{message ? 'No se pudo preparar la eliminación.' : 'Consultando los datos del semestre…'}</p>}{message && <p className="editor-message" role="alert">{message}</p>}</div><footer className="editor-footer"><div className="editor-actions"><button className="secondary" disabled={busy} onClick={onClose}>Cancelar</button><button className="danger" disabled={!preview || !confirm || busy} onClick={remove}>{busy ? 'Eliminando…' : 'Eliminar semestre'}</button></div></footer></aside></div>;
}
