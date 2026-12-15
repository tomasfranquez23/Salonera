import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { AlertCircle, CheckCircle2, LoaderCircle, Plus, X } from 'lucide-react';
import type { State, Subject, CatalogEntry } from './types.ts';
import { DAYS } from './types.ts';
import { onGrid } from './scheduling.ts';
import { api } from './api.ts';
import TeacherPicker from './TeacherPicker.tsx';
import CareerFields from './CareerFields.tsx';
import CurricularFields from './CurricularFields.tsx';
import { curricularChange } from './curriculum.ts';
import { periodPosition, referenceData } from './period-curriculum.ts';
import type { CareerKinds } from './CareerFields.tsx';
import { roomProblem } from './conflicts.ts';
import RoomFields from './RoomFields.tsx';
import TimeFields from './TimeFields.tsx';
import DayPicker from './DayPicker.tsx';
import GroupNameField from './GroupNameField.tsx';
import { groupLabel } from './labels.ts';
import { subjectStatus, inactiveStatus } from './teaching.ts';
const normalize = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[()]/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
export default function BookingPanel({ state, defaults, onClose, onSaved, onPhase }: {
    state: State;
    defaults?: Record<string, any>;
    onClose: () => void;
    onSaved: () => Promise<void>;
    onPhase: (phase: 'saved' | 'saving' | 'error' | 'pending') => void;
}) {
    const original = useRef({
        mode: defaults?.catalog_id ? 'catalog' : state.subjects.length || state.catalog.length ? 'existing' : 'new',
        catalog_id: defaults?.catalog_id ?? '',
        subject_id: state.commissions.find(c => c.id === defaults?.commission_id)?.subject_id ?? '',
        commission_id: defaults?.commission_id ?? '', commission_name: 'Única',
        name: state.catalog.find(c => c.academic_id === defaults?.catalog_id)?.name ?? '', code: state.catalog.find(c => c.academic_id === defaults?.catalog_id)?.code ?? '', cycle: '', career_semesters: {} as Record<string, number | null>, career_cycles: {} as Record<string, string>, career_ids: [] as string[], career_kinds: {} as CareerKinds, career_orientation_seminars: {} as Record<string, boolean>,
        period_exception: false, teacher_ids: [] as string[], notes: '', virtual_url: '', external_location: '', special_room_use: false, day: 0, room_id: state.rooms.find(r => r.active)?.id ?? '', start: 480, end: 540, ...(defaults?.catalog_id ? referenceData(state.catalog.find(c => c.academic_id === defaults.catalog_id)!, state.semesters.find(s => s.id === state.active_semester)?.kind) : {}), ...defaults, modality: 'Presencial', room_ids: [defaults?.room_id ?? state.rooms.find(r => r.active)?.id].filter(Boolean) as string[],
    });
    const [data, setData] = useState(original.current);
    const [search, setSearch] = useState(() => state.subjects.find(s => s.id === original.current.subject_id)?.name ?? original.current.name);
    const [picking, setPicking] = useState(false);
    const [busy, setBusy] = useState(false);
    const [teacherBusy, setTeacherBusy] = useState(false);
    const [error, setError] = useState('');
    const [created, setCreated] = useState(false);
    const requestId = useRef(crypto.randomUUID());
    const form = useRef<HTMLFormElement>(null);
    const closeRef = useRef(() => { });
    const dirty = JSON.stringify(data) !== JSON.stringify(original.current);
    const subject = state.subjects.find(s => s.id === data.subject_id);
    const commissions = state.commissions.filter(c => c.subject_id === data.subject_id);
    const availabilityProblem = inactiveStatus(subjectStatus(state, subject?.academic_id ?? data.catalog_id)) ? 'Esta materia no se dicta en este semestre. Reactivala desde Materias para reservarla.' : roomProblem(state, data);
    const selectedCatalog = state.catalog.find(c => c.academic_id === data.catalog_id);
    const outsidePeriod = data.mode !== 'existing' && periodPosition(selectedCatalog?.career_ids?.length ? selectedCatalog : data, state.semesters.find(s => s.id === state.active_semester)!.kind, undefined, state.semesters.find(s => s.id === state.active_semester)!.year) === 'other';
    const options: (Subject | CatalogEntry)[] = [...state.subjects, ...state.catalog.filter(c => !state.subjects.some(s => s.academic_id === c.academic_id))];
    const results = options.filter(s => !inactiveStatus(subjectStatus(state, s.academic_id))).filter(s => normalize(`${s.name} ${s.code}`).includes(normalize(search))).slice(0, 10);
    function change(patch: Partial<typeof data>) { setData(current => ({ ...current, ...patch })); setError(''); }
    function choose(subject: Subject | CatalogEntry) {
        if (!('semester_id' in subject)) {
            change({ mode: 'catalog', catalog_id: subject.academic_id, subject_id: '', commission_id: '', commission_name: 'Única', name: subject.name, code: subject.code, period_exception: false, ...referenceData(subject, state.semesters.find(s => s.id === state.active_semester)?.kind) });
            setSearch(`${subject.name} (${subject.code})`);
            setPicking(false);
            return;
        }
        const first = state.commissions.find(c => c.subject_id === subject.id);
        change({ mode: 'existing', catalog_id: '', subject_id: subject.id, commission_id: first?.id ?? '', commission_name: 'Única' });
        setSearch(`${subject.name} (${subject.code})`);
        setPicking(false);
    }
    function close() { if (busy || teacherBusy)
        return; if (dirty && !created) {
        setError('La reserva todavía no se creó. Completá los datos o usá “Descartar”.');
        return;
    } onClose(); }
    closeRef.current = close;
    useEffect(() => {
        const previous = document.activeElement;
        form.current?.querySelector<HTMLInputElement>('input,select')?.focus();
        const handler = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                e.preventDefault();
                closeRef.current();
            }
            if (e.key === 'Tab') {
                const controls = Array.from(document.querySelectorAll<HTMLElement>('.editor button:not(:disabled),.editor input:not(:disabled),.editor select:not(:disabled),.editor textarea')).filter(n => n.offsetParent !== null);
                if (e.shiftKey && document.activeElement === controls[0]) {
                    e.preventDefault();
                    controls.at(-1)?.focus();
                }
                else if (!e.shiftKey && document.activeElement === controls.at(-1)) {
                    e.preventDefault();
                    controls[0]?.focus();
                }
            }
        };
        document.addEventListener('keydown', handler);
        return () => { document.removeEventListener('keydown', handler); if (previous instanceof HTMLElement)
            previous.focus(); };
    }, []);
    useEffect(() => {
        if (!dirty || created)
            return;
        const before = (e: BeforeUnloadEvent) => e.preventDefault();
        window.addEventListener('beforeunload', before);
        return () => window.removeEventListener('beforeunload', before);
    }, [dirty, created]);
    async function create(e: FormEvent) {
        e.preventDefault();
        if (busy || teacherBusy || created)
            return;
        if (!form.current?.reportValidity())
            return;
        if (!onGrid(data.start) || !onGrid(data.end) || data.start >= data.end || data.start < 480 || data.end > 1380) {
            setError('Elegí un intervalo válido entre 08:00 y 23:00, en pasos de 30 minutos.');
            return;
        }
        if (availabilityProblem) {
            setError(availabilityProblem);
            return;
        }
        if (outsidePeriod && !data.period_exception) {
            setError('Confirmá si querés incluir esta materia de otro semestre.');
            return;
        }
        if (data.mode !== 'existing' && !data.career_ids.length) {
            setError('Seleccioná al menos una carrera.');
            return;
        }
        if (data.mode === 'existing' && !subject) {
            setError('Buscá y seleccioná una materia de la lista, o elegí Nueva materia.');
            return;
        }
        setBusy(true);
        onPhase('saving');
        setError('');
        try {
            await api('/reservations', 'POST', {
                request_id: requestId.current, semester_id: state.active_semester, require_period_match: true, allow_other_periods: data.period_exception,
                ...(data.mode === 'existing' ? { subject_id: data.subject_id, commission_id: data.commission_id || undefined } : { subject: { register_catalog: data.mode === 'new', catalog_id: data.mode === 'catalog' ? data.catalog_id : undefined, name: data.name, code: data.code, cycle: data.cycle, career_ids: data.career_ids, career_kinds: data.career_kinds, career_semesters: data.career_semesters, career_cycles: data.career_cycles, career_orientation_seminars: data.career_orientation_seminars, teacher_ids: [], notes: data.mode === 'catalog' ? selectedCatalog?.notes ?? '' : '' } }),
                commission_name: data.commission_name,
                meeting: { day: data.day, room_id: data.room_id, room_ids: data.room_ids, modality: data.modality, virtual_url: data.virtual_url, external_location: data.external_location, special_room_use: data.special_room_use, start: data.start, end: data.end, teacher_ids: data.teacher_ids, notes: data.notes },
            });
            setCreated(true);
            onPhase('saved');
            try {
                await onSaved();
                onClose();
            }
            catch {
                setError('La reserva se creó. No se pudo actualizar la vista: cerrá el panel y recargá la salonera.');
            }
        }
        catch (e) {
            onPhase('error');
            setError((e as Error).message);
        }
        finally {
            setBusy(false);
        }
    }
    return <div className="editor-backdrop" onMouseDown={e => { if (e.target === e.currentTarget)
        close(); }}><aside className="editor" role="dialog" aria-modal="true" aria-labelledby="booking-title">
    <header className="editor-header"><div><div className="eyebrow">RESERVA SEMANAL</div><h2 id="booking-title">Reservar curso</h2></div><button className="icon-button" type="button" aria-label="Cerrar panel" onClick={close}><X size={21}/></button></header>
    <form ref={form} className="editor-form" onSubmit={create}><div className="editor-body">
      <div className="booking-tabs"><button type="button" aria-pressed={data.mode !== 'new'} onClick={() => change({ mode: 'existing' })}>Materia existente</button><button type="button" aria-pressed={data.mode === 'new'} onClick={() => change({ mode: 'new' })}><Plus size={13}/> Nueva materia</button></div>
      {data.mode !== 'new' && <>
        <div className="subject-picker"><label className="field"><span>Buscar materia por nombre o código</span><input aria-label="Buscar materia para reservar" value={search} maxLength={200} autoComplete="off" placeholder="Escribí el nombre o código…" onFocus={() => setPicking(true)} onChange={e => { setSearch(e.target.value); setPicking(true); change({ mode: 'existing', catalog_id: '', subject_id: '', commission_id: '' }); }} onKeyDown={e => { if (e.key === 'Enter') {
            e.preventDefault();
            if (results.length === 1)
                choose(results[0]);
        } }}/></label>
          {picking && <div className="subject-results">{results.map(s => <button type="button" key={'id' in s ? s.id : s.academic_id} onClick={() => choose(s)}><strong>{s.name}</strong><small>{s.code}{!('semester_id' in s) ? ' · Catálogo' : ''}</small></button>)}{results.length === 0 && <p>No hay coincidencias. Podés crear una nueva materia aquí.</p>}</div>}
          {(subject || selectedCatalog) && <div className="selected-subject"><CheckCircle2 size={14}/>{(subject ?? selectedCatalog)!.name} · {(subject ?? selectedCatalog)!.code}</div>}
        </div>
        {subject && <label className="field"><span>Opción de cursado</span><select value={data.commission_id} onChange={e => change({ commission_id: e.target.value })}>{commissions.map(c => <option key={c.id} value={c.id}>{groupLabel(c.name)}</option>)}<option value="">Agregar otro grupo o turno</option></select></label>}
      </>}
      {data.mode !== 'existing' && <>
        {data.mode === 'catalog' && <p className="form-hint">Los datos vienen del catálogo. Revisá o completá el semestre y el tipo por carrera para este período; el ciclo se calcula al elegir el semestre.</p>}
        <label className="field"><span>Nombre completo de la materia</span><input readOnly={data.mode === 'catalog'} required maxLength={200} value={data.name} onChange={e => change({ name: e.target.value })}/></label>
        <div className="field-row"><label className="field"><span>Código académico</span><input readOnly={data.mode === 'catalog'} required maxLength={200} value={data.code} onChange={e => change({ code: e.target.value })}/></label></div>
        <CareerFields careers={state.careers} ids={data.career_ids} kinds={data.career_kinds} onChange={(ids, kinds) => change({ career_ids: ids, career_kinds: kinds })}/>
        <CurricularFields careers={state.careers} data={data} required onChange={(career, semester) => change(curricularChange(data, career, semester))}/>
      </>}
      {outsidePeriod && <label className="exception-option"><input type="checkbox" required checked={data.period_exception} onChange={e => change({ period_exception: e.target.checked })}/> Incluir excepcionalmente en este período. Su semestre curricular no cambia.</label>}
      {(data.mode !== 'existing' || !data.commission_id) && <GroupNameField value={data.commission_name} onChange={commission_name => change({ commission_name })}/>}
      <DayPicker day={data.day} onChange={day => change({ day })}/>
      <RoomFields rooms={state.rooms} ids={data.room_ids} modality={data.modality} virtualUrl={data.virtual_url} externalLocation={data.external_location} specialUse={Boolean(data.special_room_use)} onChange={change}/>
      <TimeFields start={data.start} end={data.end} onChange={change}/><p className="form-hint">Al cambiar el inicio se conserva la duración. La finalización se puede ajustar por separado.</p>
      <fieldset><legend>Docentes de la clase · opcional</legend><TeacherPicker teachers={state.teachers} value={data.teacher_ids} onChange={ids => change({ teacher_ids: ids })} onRefresh={onSaved} onBusy={setTeacherBusy} hint="Sin selección se heredan los docentes del grupo o de la materia."/></fieldset>
      <label className="field"><span>Observaciones de la clase</span><textarea maxLength={10000} rows={3} value={data.notes} onChange={e => change({ notes: e.target.value })}/></label>
      {availabilityProblem && <div className="editor-message" role="alert">{availabilityProblem}</div>}
      {error && <div className="editor-message" role="alert"><AlertCircle size={17}/><span>{error}</span></div>}
    </div><footer className="editor-footer"><div className="editor-actions"><button type="button" className="secondary" disabled={busy || teacherBusy} onClick={onClose}>{created ? 'Cerrar' : 'Descartar'}</button><button type="submit" className="primary" disabled={busy || teacherBusy || created}>{busy ? <LoaderCircle size={16} className="spin"/> : <Plus size={16}/>}Reservar curso</button></div></footer></form>
  </aside></div>;
}
