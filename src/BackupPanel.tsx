import { useState } from 'react';
import { api } from './api.ts';
import { useDialog } from './useDialog.ts';
import { notifyRestored } from './restoration.ts';
interface Preview {
    created_at: string;
    catalog: number;
    semesters: number;
    classes: number;
    teachers: number;
    rooms: number;
    current_fingerprint: string;
}
export default function BackupPanel({ onRestored }: {
    onRestored: () => Promise<void>;
}) {
    const [file, setFile] = useState<unknown>(), [preview, setPreview] = useState<Preview>(), [busy, setBusy] = useState(false), [message, setMessage] = useState(''), [confirmed, setConfirmed] = useState(false);
    const dialog = useDialog(() => { if (!busy) {
        setPreview(undefined);
        setFile(undefined);
    } }, busy, Boolean(preview));
    async function choose(selected?: File) { if (!selected)
        return; setMessage(''); setBusy(true); setConfirmed(false); try {
        if (selected.size > 40 * 1024 * 1024)
            throw new Error('El respaldo no puede superar los 40 MB.');
        const parsed: unknown = JSON.parse(await selected.text()), result = await api<Preview>('/backups/preview', 'POST', { backup: parsed });
        setFile(parsed);
        setPreview(result);
    }
    catch (error) {
        setFile(undefined);
        setPreview(undefined);
        setMessage(error instanceof SyntaxError ? 'El archivo no es un respaldo válido de Salonera.' : (error as Error).message);
    }
    finally {
        setBusy(false);
    } }
    async function restore() { if (!preview || !confirmed || busy)
        return; setBusy(true); setMessage(''); try {
        await api('/backups/restore', 'POST', { backup: file, current_fingerprint: preview.current_fingerprint, confirm: true });
        notifyRestored();
        setPreview(undefined);
        setFile(undefined);
        try {
            await onRestored();
            setMessage('Respaldo restaurado. Se conservó una copia de los datos anteriores.');
        }
        catch {
            setMessage('El respaldo se restauró correctamente. Recargá la página para ver los datos recuperados.');
        }
    }
    catch (error) {
        setMessage((error as Error).message);
    }
    finally {
        setBusy(false);
    } }
    return <section className="backup-panel"><div><h2>Copias de seguridad</h2><p>Un archivo con materias, docentes, salones, todos los semestres, horarios y decisiones.</p></div><div className="backup-actions"><a className="primary" href="/api/backups/download">Descargar respaldo completo</a><label className={`secondary backup-picker ${busy ? 'disabled' : ''}`}>{busy ? 'Leyendo archivo…' : 'Restaurar desde archivo'}<input type="file" accept=".json,application/json" disabled={busy} aria-label="Elegir respaldo de Salonera" onChange={event => { void choose(event.target.files?.[0]); event.target.value = ''; }}/></label></div>{message && <p role="status" className="inline-notice">{message}</p>}{preview && <div className="editor-backdrop"><section ref={dialog} className="editor restore-dialog" role="dialog" aria-modal="true" aria-label="Restaurar respaldo"><header className="editor-header"><h2>Restaurar respaldo completo</h2><button className="secondary" disabled={busy} onClick={() => setPreview(undefined)}>Cancelar</button></header><div className="editor-body"><p>Creado el {new Date(preview.created_at).toLocaleString('es-UY', { timeZone: 'America/Montevideo' })}.</p><dl className="backup-summary"><dt>Materias del catálogo</dt><dd>{preview.catalog}</dd><dt>Semestres</dt><dd>{preview.semesters}</dd><dt>Clases</dt><dd>{preview.classes}</dd><dt>Docentes</dt><dd>{preview.teachers}</dd><dt>Salones</dt><dd>{preview.rooms}</dd></dl><p>Se reemplazarán los datos actuales por los de este archivo. Antes se guardará una copia de los datos actuales.</p><label className="exception-option"><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)}/>Confirmo que quiero reemplazar los datos de esta aplicación.</label>{message && <p role="alert">{message}</p>}</div><footer className="editor-footer"><button className="primary" disabled={!confirmed || busy} onClick={restore}>{busy ? 'Restaurando…' : 'Restaurar datos'}</button></footer></section></div>}</section>;
}
