import { useState } from 'react';
import type { State, Meeting } from './types.ts';
import { DAYS, time } from './types.ts';
import { findConflicts, conflictFingerprint } from './conflicts.ts';
import { api } from './api.ts';
import { groupLabel } from './labels.ts';
import { useDialog } from './useDialog.ts';
export default function ConflictReview({ state, onEdit, onRefresh }: {
    state: State;
    onEdit: (m: Meeting) => void;
    onRefresh: () => Promise<void>;
}) {
    const conflicts = findConflicts(state, true), pending = conflicts.filter(c => !c.authorized), approved = conflicts.length - pending.length;
    const [reasons, setReasons] = useState<Record<string, string>>({}), [busy, setBusy] = useState(''), [message, setMessage] = useState('');
    const [open, setOpen] = useState(false), dialog = useDialog(() => setOpen(false), Boolean(busy), open);
    if (!conflicts.length)
        return <span className="conflict-clear">Sin conflictos</span>;
    async function save(key: string, revoke = false) { const c = conflicts.find(c => c.key === key)!; setBusy(key); setMessage(''); try {
        await api('/conflict-approvals', 'POST', { semester_id: state.active_semester, key, fingerprint: conflictFingerprint(state, c), reason: reasons[key] ?? '', revoke });
        await onRefresh();
    }
    catch (e) {
        setMessage((e as Error).message);
    }
    finally {
        setBusy('');
    } }
    return <><button className="conflict-summary-button" onClick={() => setOpen(true)}>{pending.length} conflictos para revisar{approved ? ` · ${approved} ${approved === 1 ? 'coincidencia autorizada' : 'coincidencias autorizadas'}` : ''}<span>Revisar coincidencias →</span></button>{open && <div className="editor-backdrop"><section className="conflict-dialog" ref={dialog} role="dialog" aria-modal="true" aria-label="Revisar coincidencias"><header><h2>Revisar coincidencias</h2><button className="secondary" disabled={Boolean(busy)} onClick={() => setOpen(false)}>Cerrar</button></header><p>Revisá las clases o autorizá únicamente la coincidencia confirmada, indicando el motivo. Los bloqueos de disponibilidad se mantienen.</p>{message && <p role="alert">{message}</p>}<div className="conflict-cards">{conflicts.map(c => <article className={`conflict-card ${c.authorized ? 'approved' : ''}`} key={c.key}><header><strong>{c.authorized ? 'Coincidencia autorizada' : c.type}</strong>{c.approval_stale && <span>La autorización necesita revisión</span>}</header><p>{c.message}</p><div className="conflict-classes">{c.meeting_ids.map(id => { const m = state.meetings.find(m => m.id === id)!, g = state.commissions.find(g => g.id === m.commission_id)!, s = state.subjects.find(s => s.id === g.subject_id)!; return <button className="conflict-class" key={id} onClick={() => { setOpen(false); onEdit(m); }}><strong>{s.code} · {s.name}</strong><span>{groupLabel(g.name)} · {DAYS[m.day]} {time(m.start)}–{time(m.end)} · {m.modality === 'Presencial' ? m.room_ids.map(id => state.rooms.find(r => r.id === id)?.name).join(', ') : m.modality}</span><small>{s.career_ids.map(id => `${state.careers.find(c => c.id === id)?.name}: ${s.career_kinds[id]}, ${s.career_cycles?.[id] ?? s.cycle}${s.career_semesters?.[id] ? `, semestre ${s.career_semesters[id]}` : ''}`).join(' · ')}</small><span className="text-button">Revisar clase →</span></button>; })}</div>{c.authorized ? <div className="approval-actions"><p>Motivo: {c.reason}</p><button className="text-button" disabled={Boolean(busy)} onClick={() => save(c.key, true)}>Quitar autorización</button></div> : c.type !== 'Disponibilidad' && <form className="approval-actions" onSubmit={e => { e.preventDefault(); save(c.key); }}><label className="field"><span>Motivo para autorizar esta coincidencia</span><input required maxLength={2000} value={reasons[c.key] ?? ''} onChange={e => setReasons({ ...reasons, [c.key]: e.target.value })} placeholder="Ej.: actividad compartida confirmada…"/></label><button className="secondary" disabled={Boolean(busy)}>Autorizar coincidencia</button><small>Solo estas clases y este semestre. Cambiar horario, salón o docentes exige revisarla.</small></form>}</article>)}</div></section></div>}</>;
}
