import { useDialog } from './useDialog.ts';
import { useState } from 'react';
import type { State, Subject, ScheduleRule } from './types.ts';
import { DAYS, time, minutes } from './types.ts';
import { api } from './api.ts';
export default function YearRules({ state, subject, onClose, onSaved }: {
    state: State;
    subject: Subject;
    onClose: () => void;
    onSaved: () => Promise<void>;
}) {
    const semester = state.semesters.find(s => s.id === state.active_semester)!;
    const [rules, setRules] = useState(() => [0, 1].map(parity => state.schedule_rules?.find(r => r.academic_id === subject.academic_id && r.parity === parity) ?? { academic_id: subject.academic_id, kind: semester.kind, parity, group_name: '', day: null, start: null, end: null, revision: 0 }));
    const [busy, setBusy] = useState(false), [error, setError] = useState('');
    function change(index: number, patch: Partial<ScheduleRule>) { setRules(rules.map((r, i) => i === index ? { ...r, ...patch } : r)); }
    async function save() { setBusy(true); setError(''); try {
        await api('/schedule-rules', 'POST', { rules });
        await onSaved();
        onClose();
    }
    catch (e) {
        setError((e as Error).message);
    }
    finally {
        setBusy(false);
    } }
    const dialog = useDialog(onClose, busy);
    return <div className="editor-backdrop"><aside ref={dialog} className="editor" role="dialog" aria-modal="true" aria-label="Horarios según el año"><header className="editor-header"><h2>Horarios según el año</h2><button className="secondary" disabled={busy} onClick={onClose}>Cerrar</button></header><form className="editor-form" onSubmit={e => { e.preventDefault(); save(); }}><div className="editor-body"><strong>{subject.code} · {subject.name}</strong><p>Referencias para el {semester.kind === 'Impar' ? 'primer' : 'segundo'} semestre. Sirven para avisar qué revisar al copiar a otro año. Los horarios nunca se cambian automáticamente.</p>{rules.map((rule, i) => <fieldset key={rule.parity} className="year-rule"><legend>Años {rule.parity ? 'impares · 2027, 2029…' : 'pares · 2028, 2030…'}</legend><label className="field"><span>Grupo / turno de referencia · opcional</span><input value={rule.group_name} maxLength={100} onChange={e => change(i, { group_name: e.target.value })} placeholder="Ej.: Matutino"/></label><label className="field"><span>Día de referencia · opcional</span><select value={rule.day ?? ''} onChange={e => change(i, { day: e.target.value === '' ? null : Number(e.target.value) })}><option value="">Sin día de referencia</option>{DAYS.map((d, j) => <option key={d} value={j}>{d}</option>)}</select></label><div className="field-row">{(['start', 'end'] as const).map(edge => <label className="field" key={edge}><span>{edge === 'start' ? 'Inicio' : 'Finalización'} · opcional</span><input type="time" min="08:00" max="23:00" step="1800" value={rule[edge] === null ? '' : time(rule[edge]!)} onChange={e => change(i, { [edge]: e.target.value ? minutes(e.target.value) : null })}/></label>)}</div></fieldset>)}{error && <p className="editor-message" role="alert">{error} Cerrá y volvé a abrir para revisar lo guardado.</p>}</div><footer className="editor-footer"><button type="button" className="secondary" disabled={busy} onClick={onClose}>Cancelar</button><button className="primary" disabled={busy}>Guardar referencias</button></footer></form></aside></div>;
}
