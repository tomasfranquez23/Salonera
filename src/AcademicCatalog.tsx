import { useState } from 'react';
import { ChevronDown, Info } from 'lucide-react';
import type { State, CatalogEntry } from './types.ts';
import { classificationReady } from './period-curriculum.ts';
import { curricularSemesterLabel } from './curriculum.ts';
const normalize = (v: string) => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export default function AcademicCatalog({ state, query, onEdit, onBulk }: {
    state: State;
    query: string;
    onEdit: (entry: CatalogEntry) => void;
    onBulk: () => void;
}) {
    const [limit, setLimit] = useState(50), [pending, setPending] = useState(false), [career, setCareer] = useState('');
    const needsReview = (entry: CatalogEntry) => !classificationReady(entry) || Boolean(state.catalog_sync_issues?.some(issue => issue.academic_id === entry.academic_id));
    const entries = state.catalog.filter(c => normalize(`${c.name} ${c.code}`).includes(normalize(query)) && (!pending || needsReview(c)) && (!career || c.career_ids?.includes(career)));
    return <div className="academic-catalog">
    <div className="catalog-intro"><div><h2>{state.catalog.length} materias <details className="catalog-help"><summary aria-label="Qué es el catálogo"><Info size={17}/></summary><p>Esta es la base general de materias de todas las carreras y semestres. Acá se definen código, nombre, carrera, obligatoriedad y dictado habitual. Las materias que correspondan se incorporan al crear o abrir un semestre y al completar el catálogo. Sus horarios y la decisión de no dictarla en un año se gestionan en la salonera y en Materias del semestre.</p></details></h2></div><button className="secondary" onClick={onBulk}>Clasificar varias materias</button></div>
    <div className="catalog-filters"><label><input type="checkbox" checked={pending} onChange={e => { setPending(e.target.checked); setLimit(50); }}/> Solo datos por revisar ({state.catalog.filter(needsReview).length})</label><label className="field"><span>Carrera</span><select value={career} onChange={e => { setCareer(e.target.value); setLimit(50); }}><option value="">Todas las carreras</option>{state.careers.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label></div>
    <div className="catalog-table"><div className="catalog-column-head"><span>Materia / código</span><span>Carrera, tipo y semestre</span><span /></div>{entries.slice(0, limit).map(entry => <div className={`academic-row ${needsReview(entry) ? "pending-data" : ""}`} key={entry.academic_id}><button className="catalog-subject" aria-label={`Editar ${entry.name}`} onClick={() => onEdit(entry)}><strong>{entry.name}</strong><small>{entry.code}</small></button><div className="catalog-classification">{entry.career_ids?.map(id => <span key={id}>{state.careers.find(c => c.id === id)?.name} · {entry.career_kinds?.[id] || 'Tipo por confirmar'} · {curricularSemesterLabel(entry, id)}{entry.career_periods?.[id]?.length ? ` · Dictado ${entry.career_periods[id].length === 2 ? 'en ambos períodos' : entry.career_periods[id][0] === 'Par' ? 'par' : 'impar'}` : ''}</span>)}{needsReview(entry) && <strong className="subject-warning">{!classificationReady(entry) ? 'Datos por completar' : 'Revisar incorporación al semestre'}</strong>}</div><button className="text-button" onClick={() => onEdit(entry)}>Editar ficha</button></div>)}</div>
    {!entries.length && <p className="catalog-empty">No hay materias que coincidan con estos filtros.</p>}
    {entries.length > limit && <button className="secondary catalog-more" onClick={() => setLimit(n => n + 50)}>Mostrar 50 más<ChevronDown size={14}/></button>}
    {state.catalog_issues.length > 0 && <details className="catalog-review"><summary>{state.catalog_issues.length} casos del listado pendientes de aclaración</summary>{state.catalog_issues.map(issue => <div className="catalog-review-item" key={issue.id}><strong>{issue.description}</strong>{issue.rows.map((row, index) => <p key={index}><code>{row.code || 'Sin código'}</code> {row.name}<small>Línea {row.line} · {row.section}</small></p>)}</div>)}</details>}
  </div>;
}
