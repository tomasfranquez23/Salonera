import type { Career } from './types.ts';
export type CareerKinds = Record<string, 'Obligatoria' | 'Optativa' | ''>;
export default function CareerFields({ careers, ids, kinds, onChange, requireKinds = true }: {
    careers: Career[];
    ids: string[];
    kinds: CareerKinds;
    onChange: (ids: string[], kinds: CareerKinds) => void;
    requireKinds?: boolean;
}) {
    return <fieldset className="career-fields"><legend>Carreras y tipo de materia</legend>{careers.map(c => <div className="career-field" key={c.id}><label><input type="checkbox" checked={ids.includes(c.id)} onChange={e => {
                const next = { ...kinds };
                if (e.target.checked)
                    next[c.id] = next[c.id] ?? '';
                else
                    delete next[c.id];
                onChange(e.target.checked ? [...ids, c.id] : ids.filter(id => id !== c.id), next);
            }}/>{c.name}</label><select required={requireKinds && ids.includes(c.id)} aria-label={`Tipo en ${c.name}`} disabled={!ids.includes(c.id)} value={kinds[c.id] ?? ''} onChange={e => onChange(ids, { ...kinds, [c.id]: e.target.value as 'Obligatoria' | 'Optativa' })}><option value="">Sin definir</option><option>Obligatoria</option><option>Optativa</option></select></div>)}<small>Elegí el tipo para cada carrera. No se presupone que una materia sea obligatoria.</small></fieldset>;
}
