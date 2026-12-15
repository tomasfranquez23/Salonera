import type { Career } from './types.ts';
import { cycleForSemester, curricularSemesters } from './curriculum.ts';
export default function CurricularFields({ careers, data, onChange, required = false, allowAnnual = false }: {
    careers: Career[];
    data: Record<string, any>;
    onChange: (career: string, semester: number | null, semesters?: number[]) => void;
    required?: boolean;
    allowAnnual?: boolean;
}) {
    return <fieldset className="curricular-fields"><legend>Ubicación en la carrera</legend>
    <p className="form-hint">Elegí el semestre de cada carrera. Al cambiarlo, el ciclo se calcula sin tener que escribirlo.</p>
    {(data.career_ids ?? []).map((id: string) => {
            const semester = data.career_semesters?.[id] ?? null;
            const stored = data.career_cycles?.[id] ?? data.cycle ?? '';
            const calculated = cycleForSemester(semester);
            const annual = allowAnnual && curricularSemesters(data, id).length === 2;
            const offeringOnly = data.career_kinds?.[id] === 'Optativa' && (data.career_periods?.[id]?.length || stored === 'Sin ciclo especificado');
            return <div className="curricular-career" key={id}><label className="field"><span>Semestre dentro de {careers.find(c => c.id === id)?.name}</span><select required={required && !offeringOnly} value={annual ? '7-8' : semester ?? ''} onChange={e => e.target.value === '7-8' ? onChange(id, 7, [7, 8]) : onChange(id, e.target.value ? Number(e.target.value) : null)}><option value="">{offeringOnly ? 'Sin semestre específico' : 'Por confirmar'}</option>{Array.from({ length: 8 }, (_, i) => <option value={i + 1} key={i}>{i + 1}º semestre</option>)}{allowAnnual && <option value="7-8">7.º y 8.º · Anual</option>}</select></label>
        <p className="form-hint"><strong>Ciclo: {stored || 'Por confirmar'}</strong>{offeringOnly && !semester ? ' · Puede incorporarse por su período de dictado sin asignar un semestre exacto.' : calculated && stored !== calculated ? ' · La clasificación anterior se conserva hasta que confirmes el cambio.' : !semester ? ' · Se conserva el ciclo anterior hasta confirmar el semestre.' : ' · Calculado al elegir el semestre.'}</p>
        {calculated && stored !== calculated && <button type="button" className="text-button" onClick={() => onChange(id, semester)}>Aplicar ciclo {calculated}</button>}
      </div>;
        })}
  </fieldset>;
}
