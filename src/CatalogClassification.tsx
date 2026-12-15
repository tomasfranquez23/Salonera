import { useState } from 'react';
import { useDialog } from './useDialog.ts';
import { cycleForSemester } from './curriculum.ts';
import type { State } from './types.ts';
import { api } from './api.ts';
export default function CatalogClassification({ state, onClose, onSaved }: {
    state: State;
    onClose: () => void;
    onSaved: () => Promise<void>;
}) {
    const [career, setCareer] = useState('com'), [kind, setKind] = useState(''), [semester, setSemester] = useState(''), [query, setQuery] = useState(''), [chosen, setChosen] = useState<string[]>([]), [busy, setBusy] = useState(false), [error, setError] = useState('');
    const entries = state.catalog.filter(c => `${c.code} ${c.name}`.toLocaleLowerCase('es').includes(query.toLocaleLowerCase('es')));
    const dialog = useDialog(onClose, busy);
    async function save() { setBusy(true); setError(''); try {
        await api('/catalog/classification', 'POST', { academic_ids: chosen, catalog_revisions: Object.fromEntries(state.catalog.map(c => [c.academic_id, c.revision])), career_id: career, kind, curricular_semester: Number(semester) });
        await onSaved();
        onClose();
    }
    catch (e) {
        setError((e as Error).message);
    }
    finally {
        setBusy(false);
    } }
    return <div className="editor-backdrop"><aside ref={dialog} className="editor" role="dialog" aria-modal="true" aria-label="Clasificar varias materias"><header className="editor-header"><h2>Clasificar varias materias</h2><button className="secondary" disabled={busy} onClick={onClose}>Cerrar</button></header><form className="editor-form" onSubmit={e => { e.preventDefault(); save(); }}><div className="editor-body">
    <p>Se aplicarán los mismos datos a las materias seleccionadas, solo para la carrera elegida. Las otras carreras y los períodos ya organizados se conservan.</p>
    <label className="field"><span>Carrera</span><select value={career} onChange={e => setCareer(e.target.value)}>{state.careers.map(c => <option value={c.id} key={c.id}>{c.name}</option>)}</select></label>
    <div className="field-row"><label className="field"><span>Tipo</span><select required value={kind} onChange={e => setKind(e.target.value)}><option value="">Elegí el tipo</option><option>Obligatoria</option><option>Optativa</option></select></label><label className="field"><span>Semestre dentro de la carrera</span><select required value={semester} onChange={e => setSemester(e.target.value)}><option value="">Elegí el semestre</option>{Array.from({ length: 8 }, (_, i) => <option value={i + 1} key={i}>{i + 1}º semestre</option>)}</select></label></div>
    <p className="form-hint">Ciclo: {cycleForSemester(Number(semester)) ?? 'Por confirmar'}</p>
    <label className="field"><span>Buscar materias</span><input value={query} onChange={e => setQuery(e.target.value)}/></label><p>{chosen.length} {chosen.length === 1 ? 'materia seleccionada' : 'materias seleccionadas'}</p>
    <div className="expected-picker">{entries.map(c => <label key={c.academic_id}><input type="checkbox" checked={chosen.includes(c.academic_id)} onChange={e => setChosen(e.target.checked ? [...chosen, c.academic_id] : chosen.filter(id => id !== c.academic_id))}/><span><strong>{c.code} · {c.name}</strong><small>{c.career_kinds?.[career] ?? 'Sin tipo'} · {c.career_semesters?.[career] ? `${c.career_semesters[career]}º semestre` : 'Semestre por confirmar'}</small></span></label>)}</div>
    {error && <p className="editor-message" role="alert">{error}</p>}
    </div><footer className="editor-footer"><button type="button" className="secondary" disabled={busy} onClick={onClose}>Cancelar</button><button className="primary" disabled={busy || !chosen.length}>Aplicar a {chosen.length} {chosen.length === 1 ? 'materia' : 'materias'}</button></footer></form></aside></div>;
}
