import { useDialog } from './useDialog.ts';
import { useState } from 'react';
import type { State, CatalogEntry } from './types.ts';
import { api } from './api.ts';
import { classificationReady, periodPosition } from './period-curriculum.ts';
import { semesterLabel } from './labels.ts';
import { curricularSemesterLabel } from './curriculum.ts';
export default function ExpectedSubjects({ state, onClose, onSaved, onConfigure }: {
    state: State;
    onClose: () => void;
    onSaved: () => Promise<void>;
    onConfigure: (entry: CatalogEntry) => void;
}) {
    const [career, setCareer] = useState(''), [query, setQuery] = useState(''), [other, setOther] = useState(true), [chosen, setChosen] = useState<string[]>([]), [busy, setBusy] = useState(false), [error, setError] = useState('');
    const period = state.semesters.find(s => s.id === state.active_semester)!;
    const available = state.catalog.filter(c => !state.subjects.some(s => s.academic_id === c.academic_id));
    const matching = available.filter(c => (!career || c.career_ids?.includes(career)) && `${c.code} ${c.name}`.toLocaleLowerCase('es').includes(query.toLocaleLowerCase('es')));
    const ready = matching.filter(classificationReady), entries = ready.filter(c => other || periodPosition(c, period.kind, undefined, period.year) === 'current');
    const incomplete = matching.filter(c => !classificationReady(c));
    const exceptional = chosen.filter(id => periodPosition(available.find(c => c.academic_id === id)!, period.kind, undefined, period.year) === 'other').length;
    async function save() {
        setBusy(true);
        setError('');
        try {
            await api('/expected-subjects', 'POST', { use_catalog: true, semester_id: state.active_semester, academic_ids: chosen, catalog_revisions: Object.fromEntries(available.map(c => [c.academic_id, c.revision])), allow_other_periods: other });
            await onSaved();
            onClose();
        }
        catch (e) {
            setError((e as Error).message);
        }
        finally {
            setBusy(false);
        }
    }
    const dialog = useDialog(onClose, busy);
    return <div className="editor-backdrop"><aside ref={dialog} className="editor" role="dialog" aria-modal="true" aria-label="Agregar una excepción al semestre">
    <header className="editor-header"><div><h2>Agregar una excepción</h2><p>{semesterLabel(period)}</p></div><button className="secondary" disabled={busy} onClick={onClose}>Cerrar</button></header>
    <form className="editor-form" onSubmit={e => { e.preventDefault(); save(); }}><div className="editor-body">
      <p>Las materias habituales se incorporan automáticamente al crear o abrir el semestre y al completar el catálogo. Usá esta opción para incluir una materia adicional o de otro período, conservando su clasificación y sin reservar horarios.</p>
      <label className="field"><span>Carrera</span><select value={career} onChange={e => setCareer(e.target.value)}><option value="">Todas las carreras</option>{state.careers.map(c => <option value={c.id} key={c.id}>{c.name}</option>)}</select></label>
      <label className="field"><span>Buscar por nombre o código</span><input value={query} onChange={e => setQuery(e.target.value)}/></label>
      <div className="selection-actions"><button type="button" className="text-button" onClick={() => setChosen([])}>Limpiar selección</button></div>
      <p><strong>{chosen.length} {chosen.length === 1 ? 'materia seleccionada' : 'materias seleccionadas'}</strong>{exceptional > 0 && ` · ${exceptional} de otros semestres`}</p>
      <div className="expected-picker">{entries.map(c => <label key={c.academic_id}><input type="checkbox" checked={chosen.includes(c.academic_id)} onChange={e => setChosen(e.target.checked ? [...chosen, c.academic_id] : chosen.filter(id => id !== c.academic_id))}/><span><strong>{c.code} · {c.name}</strong><small>{c.career_ids!.map(id => `${state.careers.find(ca => ca.id === id)?.name}: ${c.career_kinds![id]}, ${curricularSemesterLabel(c, id)}`).join(' · ')}{periodPosition(c, period.kind, undefined, period.year) === 'other' ? ' · Fuera del período habitual' : ''}</small></span></label>)}</div>
      {!entries.length && <p>No quedan materias clasificadas que coincidan con estos filtros.</p>}
      <label className="exception-option"><input type="checkbox" checked={other} onChange={e => { setOther(e.target.checked); if (!e.target.checked)
        setChosen(ids => ids.filter(id => periodPosition(available.find(c => c.academic_id === id)!, period.kind, undefined, period.year) === 'current')); }}/> Mostrar también materias de otros semestres</label>
      {other && <p className="form-hint">Podés incluirlas por una situación particular de este período. Su semestre curricular y los controles de conflictos se mantienen.</p>}
      {incomplete.length > 0 && <section className="catalog-incomplete"><h3>Clasificación por completar ({incomplete.length})</h3><p>Completá la ficha del catálogo antes de incluirlas. No se deduce su carrera ni obligatoriedad.</p>{incomplete.map(c => <div key={c.academic_id}><span>{c.code} · {c.name}</span><button type="button" className="text-button" disabled={busy} onClick={() => onConfigure(c)}>Completar ficha</button></div>)}</section>}
      {error && <p role="alert" className="editor-message">{error}</p>}
    </div><footer className="editor-footer"><button type="button" className="secondary" disabled={busy} onClick={onClose}>Cancelar</button><button className="primary" disabled={busy || !chosen.length}>{chosen.length ? `Agregar ${chosen.length} ${chosen.length === 1 ? 'materia' : 'materias'}` : 'Agregar materias'}</button></footer></form>
  </aside></div>;
}
