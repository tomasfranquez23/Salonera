import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { ArrowRight, BookOpen, CalendarDays, Check, CheckCircle2, ChevronDown, ChevronRight, DoorOpen, GraduationCap, Hand, Layers3, LoaderCircle, MapPin, Pencil, Plus, Search, ShieldCheck, Trash2, Users, X, AlertCircle, SlidersHorizontal, Maximize2, Minimize2 } from 'lucide-react';
import { api } from './api.ts';
import { DAYS, time, teacherIds } from './types.ts';
import type { State, Entity, Subject, Meeting } from './types.ts';
import Schedule from './Schedule.tsx';
import ScheduleHelp from './ScheduleHelp.tsx';
import BookingPanel from './BookingPanel.tsx';
import TeacherPicker from './TeacherPicker.tsx';
import CareerFields from './CareerFields.tsx';
import TimeFields from './TimeFields.tsx';
import { onGrid } from './scheduling.ts';
import ImportReview from './ImportReview.tsx';
import StudentFiles from './StudentFiles.tsx';
import RoomFields from './RoomFields.tsx';
import RoomAvailability from './RoomAvailability.tsx';
import { findConflicts, roomProblem } from './conflicts.ts';
import AcademicCatalog from './AcademicCatalog.tsx';
import { teachingState, subjectStatus } from './teaching.ts';
import SubjectStatusDialog from './SubjectStatusDialog.tsx';
import DayPicker from './DayPicker.tsx';
import GroupNameField from './GroupNameField.tsx';
import DeleteSemesterDialog from './DeleteSemesterDialog.tsx';
import type { Semester } from './types.ts';
import { semesterLabel, groupLabel } from './labels.ts';
import type { StatusTarget } from './SubjectStatusDialog.tsx';
import ConflictReview from './ConflictReview.tsx';
import ExpectedSubjects from './ExpectedSubjects.tsx';
import YearRules from './YearRules.tsx';
import RealTimeFields from './RealTimeFields.tsx';
import { editedActualTimes } from './class-times.ts';
import { subjectWarnings, subjectProgress } from './planning.ts';
import { inactiveStatus, statusLabel } from './teaching.ts';
import CurricularFields from './CurricularFields.tsx';
import { curricularChange } from './curriculum.ts';
import CatalogClassification from './CatalogClassification.tsx';
import { RESTORE_NOTICE, clearEditorDrafts } from './restoration.ts';
import PeriodSubjectActions from './PeriodSubjectActions.tsx';
import { classificationReady, periodPosition } from './period-curriculum.ts';
import { cycleStyle } from './cycle-style.ts';
import BackupPanel from './BackupPanel.tsx';
type Section = 'Salonera' | 'Materias' | 'Catálogo' | 'Semestres' | 'Herramientas';
type Panel = {
    entity: Entity | 'semesters' | 'catalog';
    item?: Record<string, any>;
    defaults?: Record<string, any>;
};
type Phase = 'saved' | 'saving' | 'error' | 'pending';
const normalize = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('es');
const hash = (data: Record<string, any>) => JSON.stringify(Object.fromEntries(Object.entries(data).filter(([key]) => key !== 'revision')));
const names: Record<Entity | 'semesters' | 'catalog', string> = { subjects: 'materia', commissions: 'grupo', meetings: 'clase', teachers: 'docente', rooms: 'salón', semesters: 'semestre', catalog: 'materia del catálogo' };
const careerClass = (subject: Subject) => subject.career_ids.length > 1 ? 'shared' : subject.career_ids[0] ?? 'com';
function subjectOf(state: State, meeting: Meeting) { const c = state.commissions.find(c => c.id === meeting.commission_id); return state.subjects.find(s => s.id === c?.subject_id); }
function matches(state: State, subject: Subject, query: string) {
    const commissions = state.commissions.filter(c => c.subject_id === subject.id);
    const teacherSet = new Set([...subject.teacher_ids, ...commissions.flatMap(c => c.teacher_ids), ...state.meetings.filter(m => commissions.some(c => c.id === m.commission_id)).flatMap(m => teacherIds(state, m))]);
    return normalize([subject.name, subject.code, ...state.teachers.filter(t => teacherSet.has(t.id)).map(t => t.name)].join(' ')).includes(normalize(query));
}
function meetingMatches(state: State, m: Meeting, query: string) { const s = subjectOf(state, m); return normalize([s?.name, s?.code, ...state.teachers.filter(t => teacherIds(state, m).includes(t.id)).map(t => t.name)].join(' ')).includes(normalize(query)); }
export default function App() {
    const [state, setState] = useState<State>();
    const [section, setSection] = useState<Section>('Salonera');
    const [day, setDay] = useState(0);
    const [gridFocus, setGridFocus] = useState(false);
    const [handMode, setHandMode] = useState(false);
    useEffect(() => setHandMode(false), [section, state?.active_semester]);
    const [gridOptions, setGridOptions] = useState(true);
    const gridDensity = "compact" as const;
    useEffect(() => { const escape = (event: KeyboardEvent) => { if (event.key === 'Escape' && !document.querySelector('[aria-modal="true"],.interacting,.hand-mode'))
        setGridFocus(false); }; document.addEventListener('keydown', escape); return () => document.removeEventListener('keydown', escape); }, []);
    const [floor, setFloor] = useState('');
    const [career, setCareer] = useState('');
    const [cycle, setCycle] = useState('');
    const [query, setQuery] = useState('');
    const [panel, setPanel] = useState<Panel>();
    const [statusTarget, setStatusTarget] = useState<StatusTarget>();
    const [expectedOpen, setExpectedOpen] = useState(false), [ruleSubject, setRuleSubject] = useState<Subject>(), [onlyPending, setOnlyPending] = useState(false);
    const [classificationOpen, setClassificationOpen] = useState(false);
    const [deletingSemester, setDeletingSemester] = useState<Semester>();
    const [error, setError] = useState('');
    const [phase, setPhase] = useState<Phase>('saved');
    const [catalog, setCatalog] = useState<'teachers' | 'rooms' | 'academics' | 'imports' | null>(null);
    const [busy, setBusy] = useState(false);
    useEffect(() => { window.scrollTo({ top: 0 }); }, [section, catalog]);
    const refresh = useCallback(async () => {
        const fresh = await api<State>('/workspace', 'POST', {});
        setState(fresh);
        setError('');
    }, []);
    useEffect(() => { refresh().catch(e => setError(e.message)); }, [refresh]);
    useEffect(() => { const restored = (event: StorageEvent) => { if (event.key === RESTORE_NOTICE && event.newValue) {
        clearEditorDrafts();
        window.location.reload();
    } }; window.addEventListener('storage', restored); return () => window.removeEventListener('storage', restored); }, []);
    async function activate(id: string) {
        setBusy(true);
        try {
            await api('/active-semester', 'POST', { id });
            await refresh();
            setQuery('');
            setCycle('');
            return true;
        }
        catch (e) {
            setError((e as Error).message);
            return false;
        }
        finally {
            setBusy(false);
        }
    }
    function open(entity: Panel['entity'], item?: Record<string, any>, defaults?: Record<string, any>) { setPanel({ entity, item, defaults }); }
    function copySemester(source = state?.semesters.find(s => s.id === state.active_semester)) { if (source)
        open('semesters', undefined, { source_id: source.id, year: source.year + 1, kind: source.kind });
    else
        open('semesters'); }
    function openStatus(academic_id: string, code: string, name: string) { const semester = state?.semesters.find(s => s.id === state.active_semester); if (state && semester)
        setStatusTarget({ academic_id, code, name, year: semester.year, kind: semester.kind, status: subjectStatus(state, academic_id) }); }
    async function openImportedMeeting(id: string, semester: string) { try {
        await api('/active-semester', 'POST', { id: semester });
        const fresh = await api<State>('/state');
        setState(fresh);
        setSection('Salonera');
        const meeting = fresh.meetings.find(m => m.id === id);
        if (meeting)
            open('meetings', meeting);
    }
    catch (e) {
        setError((e as Error).message);
    } }
    async function undo(id: number) { setBusy(true); setPhase('saving'); try {
        await api('/undo', 'POST', { audit_id: id });
        await refresh();
        setPhase('saved');
    }
    catch (e) {
        setError((e as Error).message);
        setPhase('error');
    }
    finally {
        setBusy(false);
    } }
    async function moveMeeting(meeting: Meeting, slot: {
        day: number;
        room_id: string;
        start: number;
        end: number;
        room_ids?: string[];
    }) {
        setBusy(true);
        setPhase('saving');
        setError('');
        try {
            await api(`/meetings/${meeting.id}`, 'PUT', { ...meeting, ...slot });
            await refresh();
            setPhase('saved');
        }
        catch (e) {
            setError((e as Error).message);
            setPhase('error');
            try {
                const fresh = await api<State>('/state');
                setState(fresh);
            }
            catch { }
        }
        finally {
            setBusy(false);
        }
    }
    const undoable = state?.history.find(a => a.can_undo);
    useEffect(() => { const handler = (event: KeyboardEvent) => { const target = event.target as HTMLElement; if (event.ctrlKey && !event.shiftKey && event.key.toLowerCase() === 'z' && !target.closest('input,textarea,select,[contenteditable="true"]') && !document.querySelector('[aria-modal="true"]') && section === 'Salonera' && !busy && undoable?.can_undo) {
        event.preventDefault();
        void undo(undoable.id);
    } }; document.addEventListener('keydown', handler); return () => document.removeEventListener('keydown', handler); }, [undoable?.id, undoable?.can_undo, section, busy]);
    if (!state)
        return <div className="loading-screen"><img className="fic-logo" src="/fic-logo.png" alt="Facultad de Información y Comunicación · Udelar"/><h1>Salonera FIC</h1>{error ? <><p role="alert">{error}</p><button className="primary" onClick={() => refresh().catch(e => setError(e.message))}>Volver a intentar</button></> : <p><LoaderCircle className="spin" size={18}/> Abriendo la distribución…</p>}</div>;
    const semester = state.semesters.find(s => s.id === state.active_semester);
    const filteredSubjects = state.subjects.filter(s => (!career || s.career_ids.includes(career)) && (!cycle || s.cycle === cycle) && (section !== 'Materias' || !onlyPending || subjectWarnings(state, s).length > 0) && matches(state, s, query));
    const rooms = state.rooms.filter(r => !floor || r.floor === floor);
    const meetings = state.meetings.filter(m => m.day === day && !inactiveStatus(subjectStatus(state, subjectOf(state, m)?.academic_id ?? '')) && filteredSubjects.some(s => s.id === subjectOf(state, m)?.id) && meetingMatches(state, m, query));
    const nav: [
        Section,
        typeof CalendarDays
    ][] = [['Salonera', CalendarDays], ['Catálogo', BookOpen], ['Semestres', Layers3], ['Herramientas', SlidersHorizontal]];
    const unplacedCatalog = semester ? state.catalog.filter(c => !classificationReady(c) && periodPosition(c, semester.kind, undefined, semester.year) !== 'other') : [];
    return <div className={`app-shell v2-shell ${section === 'Salonera' ? 'salonera-layout' : ''} ${section === 'Salonera' && gridFocus ? 'grid-focus' : ''}`}>
    <aside className="sidebar">
      <a className="brand" href="#" onClick={e => { e.preventDefault(); setSection('Salonera'); }} aria-label="Inicio de Salonera FIC"><img className="fic-logo" src="/fic-logo.png" alt="Facultad de Información y Comunicación · Udelar"/><div><strong>Salonera</strong><small>FIC · Udelar</small></div></a>

      <nav aria-label="Navegación principal">{nav.map(([label, Icon]) => <button key={label} aria-label={label} title={label} className={section === label || label === 'Salonera' && section === 'Materias' ? 'nav-item active' : 'nav-item'} onClick={() => { setSection(label); setCycle(''); setQuery(''); setCareer(''); setCatalog(label === 'Catálogo' ? 'academics' : null); }}><Icon size={19}/><span className="nav-text">{label}</span>{section === label && <span className="nav-dot"/>}</button>)}</nav><label className="header-period"><span>Semestre de trabajo</span><select aria-label="Semestre de trabajo" disabled={busy || !state.semesters.length} value={state.active_semester} onChange={e => activate(e.target.value)}>{!state.semesters.length && <option value="">Creá tu primer semestre</option>}{state.semesters.map(s => <option key={s.id} value={s.id}>{semesterLabel(s)}</option>)}</select></label>

    </aside>
    <div className="workspace">
      <main>
        {phase !== 'saved' && <div className={`operation-feedback ${phase}`} role="status">{phase === 'saving' ? 'Guardando cambios…' : phase === 'pending' ? 'Validando cambios…' : 'Hay cambios pendientes de guardar'}</div>}
        {error && <div className="alert" role="alert">{error}<button onClick={() => setError('')} aria-label="Cerrar aviso"><X size={16}/></button></div>}
        <div className="page-heading"><div><h1>{section === 'Materias' ? 'Materias del semestre' : section === 'Catálogo' ? 'Catálogo de materias' : section}</h1>{section === 'Catálogo' && <p>La base general de materias para todos los semestres.</p>}{section === 'Semestres' && <p>Elegí dónde trabajar o prepará el próximo período.</p>}</div><div className="heading-actions">{section === 'Semestres' ? <><button className="secondary" onClick={() => copySemester()}><Layers3 size={16}/>Copiar un semestre</button><button className="primary" onClick={() => open('semesters', undefined, { year: new Date().getFullYear(), kind: 'Impar', source_id: '' })}><Plus size={16}/>Crear semestre</button></> : section === 'Catálogo' ? <button className="primary" onClick={() => open('catalog')}><Plus size={16}/>Nueva materia</button> : section !== 'Herramientas' && <button className="primary" disabled={busy || !semester} onClick={() => open('meetings', undefined, { day })}><Plus size={16}/>Reservar clase</button>}</div></div>

        {(section === 'Salonera' || section === 'Materias') && <div className="workspace-tabs" aria-label="Vista del semestre"><button aria-pressed={section === 'Salonera'} onClick={() => setSection('Salonera')}>Grilla de salones</button><button aria-pressed={section === 'Materias'} onClick={() => { setCatalog(null); setSection('Materias'); }}>Materias del semestre <span>{state.subjects.length}</span></button></div>}
        {section === 'Catálogo' && <section className="catalog-page"><div className="catalog-search"><SearchBox query={query} setQuery={setQuery}/></div><AcademicCatalog state={state} query={query} onBulk={() => setClassificationOpen(true)} onEdit={entry => open('catalog', { ...entry, id: entry.academic_id, semester_id: state.active_semester })}/></section>}
        {semester?.demo === 1 && !(section === 'Materias' && catalog === 'academics') && <div className="demo-notice"><span className="demo-tag">DEMOSTRACIÓN</span> Materias, códigos y docentes ficticios. Creá un semestre vacío para trabajar con datos reales.</div>}
        {section === 'Salonera' && <>
          <div className="schedule-statusbar">          <div className="review-strip"><span>{state.subjects.filter(s => subjectWarnings(state, s).length).length + (state.expected_courses?.length ?? 0)} materias con datos por revisar</span><button className="text-button" onClick={() => { setSection('Materias'); setCatalog(null); setOnlyPending(true); }}>Ver pendientes</button><button className="secondary" title="Deshacer el último cambio de una clase (Ctrl+Z)" disabled={busy || !undoable?.can_undo} onClick={() => undoable && undo(undoable.id)}>↶ Deshacer último cambio</button></div>
          <ConflictReview state={state} onEdit={m => open('meetings', m)} onRefresh={refresh}/>
        </div>
          <div className="schedule-controls"><div className="day-tabs" aria-label="Día de la semana">{DAYS.map((d, i) => <button aria-pressed={day === i} className={day === i ? 'selected' : ''} key={d} onClick={() => setDay(i)}>{d}</button>)}</div><div className="grid-toolbar-actions"><button className="secondary hand-tool" aria-label="Desplazar con la mano" aria-pressed={handMode} aria-keyshortcuts="H" title={handMode ? "Mano activa: arrastrá para desplazar. H o Esc para salir." : "Desplazar con la mano (H)"} disabled={!rooms.length} onClick={() => setHandMode(!handMode)}><Hand size={17}/></button><ScheduleHelp /><button className="secondary" aria-expanded={gridOptions} aria-controls="grid-options" onClick={() => setGridOptions(!gridOptions)}><SlidersHorizontal size={15}/>Filtros y vista{(floor || career || query) && <span className="filter-count">{[floor, career, query].filter(Boolean).length}</span>}</button><button className="secondary grid-focus-button" aria-pressed={gridFocus} title={gridFocus ? 'Volver a la vista normal (Esc)' : 'Usar toda la ventana para la grilla'} onClick={() => setGridFocus(!gridFocus)}>{gridFocus ? <Minimize2 size={16}/> : <Maximize2 size={16}/>}<span>{gridFocus ? 'Salir de vista ampliada' : 'Ampliar grilla'}</span></button></div></div>
          {(floor || career || query) && <div className="active-grid-filters"><span>{[floor && `Piso ${floor}`, career && state.careers.find(c => c.id === career)?.name, query && `Búsqueda: ${query}`].filter(Boolean).join(' · ')}</span><button className="text-button" onClick={() => { setFloor(''); setCareer(''); setQuery(''); }}>Limpiar filtros</button></div>}
          {gridOptions && <section className="grid-options" id="grid-options" aria-label="Filtros y vista de la salonera"><div className="filters"><SearchBox query={query} setQuery={setQuery}/><label className="select-filter"><Layers3 size={16}/><select aria-label="Filtrar por piso" value={floor} onChange={e => setFloor(e.target.value)}><option value="">Todos los pisos</option>{[...new Set(state.rooms.map(r => r.floor))].sort().map(f => <option value={f} key={f}>Piso {f}</option>)}</select></label><CareerFilter state={state} career={career} setCareer={setCareer}/><button className="secondary" onClick={() => setGridOptions(false)}>Plegar opciones</button></div><p>Espacio libre: clic o arrastre para reservar. Arrastrá una clase para moverla y sus bordes para ajustar la duración.</p></section>}
          <div className="schedule-card"><div className="schedule-label"><div><span className="tiny-dot"/><strong>{DAYS[day]}</strong><span>{semester && semesterLabel(semester)} · 08:00–23:00</span></div><span>{rooms.length} salones</span></div>
            {rooms.length ? <Schedule handMode={handMode} onHandModeChange={setHandMode} density={gridDensity} career={career} state={teachingState(state)} rooms={rooms} meetings={meetings} day={day} disabled={busy || !semester} onEdit={m => open('meetings', m)} onCreate={slot => open('meetings', undefined, slot)} onMove={moveMeeting} onError={setError}/> : <Empty title="Todavía no hay salones" text="Agregá el catálogo desde Semestres para comenzar."/>}
            <div className="virtual-lessons">{meetings.filter(m => m.modality !== 'Presencial').map(m => <button key={m.id} onClick={() => open('meetings', m)}><strong>{m.modality === 'Virtual' ? 'Virtual' : m.external_location + ' · Espacio externo'} · {time(m.start)}–{time(m.end)}</strong> {subjectOf(state, m)?.code} · {subjectOf(state, m)?.name}</button>)}</div><div className="schedule-footer"><div className="legend"><span><i className="cycle-inicial"/>Inicial</span><span><i className="cycle-profundizacion"/>Profundización</span><span><i className="cycle-graduacion"/>Graduación</span><span><i className="cycle-neutral"/>Varios ciclos / sin especificar</span></div><span>{meetings.filter(m => rooms.some(r => m.room_ids.includes(r.id))).length} clases visibles</span></div>
          </div>
        </>}
        {section === 'Materias' && <>
          <div className="period-list-toolbar"><label><input type="checkbox" checked={onlyPending} onChange={e => setOnlyPending(e.target.checked)}/> Solo datos por revisar ({state.subjects.filter(s => subjectWarnings(state, s).length).length})</label><div><button className="text-button" onClick={() => setExpectedOpen(true)}>Agregar una excepción</button></div></div>
          {Boolean(state.catalog_sync_issues?.length) && <section className="catalog-sync-notice" role="status"><strong>Novedades del catálogo por revisar</strong>{state.catalog_sync_issues!.map(issue => <p key={issue.academic_id}>{issue.message}</p>)}<button className="text-button" onClick={() => { setSection('Catálogo'); setCatalog('academics'); }}>Revisar catálogo</button></section>}
          {unplacedCatalog.length > 0 && <details className="unplaced-notice"><summary>{unplacedCatalog.length} materias del catálogo necesitan datos para determinar su período</summary><p>No se incorporan automáticamente hasta completar su clasificación.</p><button className="text-button" onClick={() => { setSection('Catálogo'); setCatalog('academics'); }}>Revisar catálogo</button></details>}
          <div className="section-toolbar"><div className="filters"><SearchBox query={query} setQuery={setQuery}/>{catalog === null && <><CareerFilter state={state} career={career} setCareer={setCareer}/><label className="select-filter"><select aria-label="Filtrar por ciclo" value={cycle} onChange={e => setCycle(e.target.value)}><option value="">Todos los ciclos</option>{[...new Set(state.subjects.map(s => s.cycle))].sort().map(c => <option key={c}>{c}</option>)}</select></label></>}</div></div>
          {catalog === null && Boolean(state.expected_courses?.length) && <section className="missing-courses"><h2>Falta completar la clasificación de {state.expected_courses!.length} materias</h2><p>Las planillas incluyen estas materias, pero no confirman todos sus tipos o ciclos por carrera. Conservamos sus datos y horarios de origen para revisión.</p>{state.expected_courses!.filter(e => (!career || e.career_ids.includes(career)) && normalize(e.code + ' ' + e.name).includes(normalize(query))).map(e => <article key={e.academic_id}><div><strong>{e.code} · {e.name}</strong><small>{e.career_ids.map(id => `${state.careers.find(c => c.id === id)?.name}: ${e.career_kinds[id] || 'tipo por confirmar'}`).join(' · ')}</small></div><button className="secondary" onClick={() => open('subjects', undefined, { catalog_id: e.academic_id, code: e.code, name: e.name, career_ids: e.career_ids, career_kinds: e.career_kinds, career_cycles: e.career_cycles, career_semesters: e.career_semesters, cycle: Object.values(e.career_cycles)[0] ?? '', notes: e.notes })}>Completar materia</button></article>)}</section>}

          {filteredSubjects.length ? <div className="subjects-list"><div className="list-heading"><span>MATERIA / CÓDIGO</span><span>CARRERA Y CICLO</span><span>GRUPOS Y HORARIOS</span><span /></div>{filteredSubjects.map(subject => {
                    const commissions = state.commissions.filter(c => c.subject_id === subject.id);
                    return <div className={`subject-row ${subjectWarnings(state, subject).length ? "pending-data" : ""}`} key={subject.id}>
            <button className="subject-title" onClick={() => open('subjects', subject)}><span className={`subject-marker ${cycleStyle(subject, career).className}`} aria-hidden="true"/><div><strong>{subject.name}</strong><span>{subject.code}</span></div></button>
            <div className="subject-careers">{state.careers.filter(c => subject.career_ids.includes(c.id)).map(c => <span key={c.id} className={`career-pill ${c.id}`}>{c.name} · {subject.career_kinds[c.id]} · {subject.career_cycles?.[c.id] ?? subject.cycle}{subject.career_semesters?.[c.id] ? ` · semestre ${subject.career_semesters[c.id]}` : ''}</span>)}<small>{subjectProgress(state, subject)}</small>{subjectWarnings(state, subject).map(w => <small className="subject-warning" key={w}>{w}</small>)}<details className="subject-more"><summary>Revisar datos / reglas</summary><PeriodSubjectActions state={state} subject={subject} onSaved={refresh}/><button className="text-button" onClick={() => setRuleSubject(subject)}>Horarios según el año</button></details></div>
            <div className="commission-list"><button className="text-button subject-status-action" onClick={() => openStatus(subject.academic_id, subject.code, subject.name)}>{statusLabel(subjectStatus(state, subject.academic_id)) + ' · Cambiar dictado'}</button>{inactiveStatus(subjectStatus(state, subject.academic_id)) && <p className="form-hint">{subjectStatus(state, subject.academic_id)?.reason}</p>}<details className="class-list-details"><summary>Clases y grupos ({commissions.length})</summary>{commissions.map(c => <div key={c.id}><button className="commission-name" onClick={() => open('commissions', c)}>{groupLabel(c.name)}<Pencil size={13}/></button>{state.meetings.filter(m => m.commission_id === c.id && meetingMatches(state, m, query)).map(m => <button className="meeting-summary" key={m.id} onClick={() => open('meetings', m)}><span>{DAYS[m.day].slice(0, 3)} · {time(m.start)}–{time(m.end)} · {m.modality === 'Virtual' ? 'Virtual' : m.modality === 'Externo' ? `${m.external_location} (externo)` : `Salones ${m.room_ids.map(id => state.rooms.find(r => r.id === id)?.name).join(', ')}`}</span><small>{state.teachers.filter(t => teacherIds(state, m).includes(t.id)).map(t => t.name).join(', ')}</small></button>)}<button className="text-button small" disabled={inactiveStatus(subjectStatus(state, subject.academic_id))} onClick={() => open('meetings', undefined, { commission_id: c.id })}><Plus size={12}/> Agregar horario</button></div>)}<button className="text-button small" onClick={() => open('commissions', undefined, { subject_id: subject.id })}><Plus size={13}/> Agregar otro grupo o turno</button></details></div><button className="icon-button" aria-label={`Editar ${subject.name}`} onClick={() => open('subjects', subject)}><ChevronRight size={19}/></button>
          </div>;
                })}</div> : <Empty title={query || career || cycle ? 'No hay coincidencias' : 'La distribución está lista para tus materias'} text={query || career || cycle ? 'Probá con otro nombre, código o docente.' : 'Las materias correspondientes se incorporan automáticamente al abrir el semestre. Podés completar el catálogo o reservar una clase.'}/>}
        </>}
        {section === 'Semestres' && <>
          <div className="semester-cards">{[...state.semesters].sort((a, b) => b.year - a.year || Number(a.kind === 'Par') - Number(b.kind === 'Par')).map(s => <article className={`semester-card ${s.id === state.active_semester ? 'current' : ''}`} key={s.id}><div className="semester-card-top"><span className="semester-number">{s.kind === 'Impar' ? '1.er' : '2.º'} semestre</span>{s.id === state.active_semester && <span className="active-badge"><Check size={13}/>En uso</span>}</div><h2>{s.year}</h2><div className="semester-card-actions"><button className="primary" disabled={busy} onClick={async () => { if (await activate(s.id))
            setSection('Salonera'); }}>{s.id === state.active_semester ? 'Ver salonera' : 'Usar este semestre'}<ArrowRight size={15}/></button><button className="secondary" disabled={busy} onClick={async () => { if (await activate(s.id)) {
            setCatalog(null);
            setSection('Materias');
        } }}>Ver materias</button><button className="text-button copy-semester" onClick={() => copySemester(s)}><Layers3 size={15}/>Copiar al año siguiente</button><button className="semester-delete" onClick={() => setDeletingSemester(s)}><Trash2 size={13}/>Eliminar semestre</button></div></article>)}</div>
          {!state.semesters.length && <Empty title="Creá el primer semestre" text="El catálogo incorporará las materias del período y después podrás asignar sus horarios."/>}
          <StudentFiles key={state.active_semester} state={state}/>

        </>}
        {section === 'Herramientas' && <section className="tools-page"><BackupPanel onRestored={refresh}/><section className="tools-section"><div><h2>Docentes</h2><p>Catálogo compartido entre todos los semestres.</p></div><button className="secondary" onClick={() => setCatalog(catalog === 'teachers' ? null : 'teachers')}>{catalog === 'teachers' ? 'Cerrar docentes' : 'Administrar docentes'}</button></section>{catalog === 'teachers' && <SearchBox query={query} setQuery={setQuery}/>}{catalog === 'teachers' && <Catalog title="Catálogo de docentes" button="Agregar docente" onNew={() => open('teachers')}>{state.teachers.filter(t => normalize(t.name).includes(normalize(query))).map(t => <button className="catalog-item" key={t.id} onClick={() => open('teachers', t)}><span><strong>{t.name}</strong><small>{t.notes || 'Sin observaciones'}</small></span><Pencil size={15}/></button>)}</Catalog>}
          <section className="initial-load"><div><h2>Traer horarios de una planilla</h2><p>Para incorporar los horarios que ya tenés en Excel. En los años siguientes, usá Copiar un semestre y ajustá lo necesario.</p></div><button className="secondary" aria-expanded={catalog === 'imports'} onClick={() => setCatalog(catalog === 'imports' ? null : 'imports')}>{catalog === 'imports' ? 'Cerrar revisión' : 'Importar horarios de Excel'}<ChevronDown size={15}/></button></section>
          {catalog === 'imports' && <ImportReview state={state} onRefresh={refresh} onOpenMeeting={openImportedMeeting}/>}
          <section className="room-management"><div><h2>Salones y disponibilidad</h2><p>Capacidad, equipamiento y horarios bloqueados de {semester ? semesterLabel(semester).toLowerCase() : 'este semestre'}.</p></div><button className="secondary" aria-expanded={catalog === 'rooms'} onClick={() => setCatalog(catalog === 'rooms' ? null : 'rooms')}><DoorOpen size={16}/>{catalog === 'rooms' ? 'Cerrar salones' : 'Administrar salones'}</button></section>
          {catalog === 'rooms' && <Catalog title="Salones" button="Agregar salón" onNew={() => open('rooms')}>{state.rooms.map(r => <button className="catalog-item" key={r.id} onClick={() => open('rooms', r)}><span><strong>Salón {r.name}</strong><small>Piso {r.floor} · {r.capacity} lugares · {r.active ? 'Habilitado' : 'No disponible'}</small></span><Pencil size={15}/></button>)}</Catalog>}
          <details className="history"><summary>Actividad reciente <span>{state.history.length} registros</span></summary>{state.history.length ? <ul>{state.history.map(a => <li key={a.id}><span>{a.action === 'create' ? 'Creación' : a.action === 'delete' ? 'Eliminación' : a.action === 'undo' ? 'Deshacer' : 'Modificación'} de {(a.entity === 'subject-status' ? 'estado de dictado' : names[a.entity as Entity] ?? 'disponibilidad')}</span>{a.description && <small className="audit-description">{a.description}</small>}<time>{new Date(a.created_at.replace(' ', 'T') + 'Z').toLocaleString('es-UY')}</time>{Boolean(a.can_undo) && <button className="text-button" disabled={busy} onClick={() => undo(a.id)}>Deshacer cambio de clase</button>}</li>)}</ul> : <p>No hay cambios registrados todavía.</p>}</details>
        </section>}
      </main>
    </div>
    {deletingSemester && <DeleteSemesterDialog semester={deletingSemester} onClose={() => setDeletingSemester(undefined)} onDeleted={refresh}/>}
    {expectedOpen && <ExpectedSubjects state={state} onClose={() => setExpectedOpen(false)} onSaved={refresh} onConfigure={entry => { setExpectedOpen(false); setSection('Catálogo'); setCatalog('academics'); open('catalog', { ...entry, id: entry.academic_id, semester_id: state.active_semester }); }}/>}
    {classificationOpen && <CatalogClassification state={state} onClose={() => setClassificationOpen(false)} onSaved={refresh}/>}
    {ruleSubject && <YearRules state={state} subject={ruleSubject} onClose={() => setRuleSubject(undefined)} onSaved={refresh}/>}
    {statusTarget && <SubjectStatusDialog target={statusTarget} onClose={() => setStatusTarget(undefined)} onSaved={async () => { await refresh(); }}/>}
    {panel && (panel.entity === 'meetings' && !panel.item ? <BookingPanel state={state} defaults={panel.defaults} onClose={() => { setPanel(undefined); setPhase('saved'); }} onSaved={refresh} onPhase={setPhase}/> : <Editor key={`${panel.entity}-${panel.item?.id ?? 'new'}`} panel={panel} state={state} onClose={() => { setPanel(undefined); setPhase('saved'); }} onSaved={async () => { await refresh(); if (panel.entity === 'subjects' && !panel.item)
        setCatalog(null); }} onPhase={setPhase}/>)}
  </div>;
}
function SearchBox({ query, setQuery }: {
    query: string;
    setQuery: (v: string) => void;
}) { return <label className="search-box"><Search size={17}/><input aria-label="Buscar por materia, código o docente" placeholder="Buscar materia, código o docente…" value={query} onChange={e => setQuery(e.target.value)}/>{query && <button onClick={() => setQuery('')} aria-label="Limpiar búsqueda"><X size={14}/></button>}</label>; }
function CareerFilter({ state, career, setCareer }: {
    state: State;
    career: string;
    setCareer: (v: string) => void;
}) { return <label className="select-filter"><GraduationCap size={17}/><select aria-label="Filtrar por carrera" value={career} onChange={e => setCareer(e.target.value)}><option value="">Todas las carreras</option>{state.careers.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>; }
function Empty({ title, text }: {
    title: string;
    text: string;
}) { return <div className="empty"><BookOpen size={30}/><h2>{title}</h2><p>{text}</p></div>; }
function Catalog({ title, button, onNew, children }: {
    title: string;
    button: string;
    onNew: () => void;
    children: ReactNode;
}) { return <div className="catalog"><div className="catalog-heading"><h3>{title}</h3><button className="text-button" onClick={onNew}><Plus size={15}/>{button}</button></div><div className="catalog-grid">{children}</div></div>; }
function initialData(panel: Panel, state: State): Record<string, any> {
    if (panel.item)
        return { ...panel.item, ...(panel.entity === 'rooms' ? { semester_id: state.active_semester } : {}) };
    const base = { notes: '', teacher_ids: [] };
    switch (panel.entity) {
        case 'subjects': return { ...base, semester_id: state.active_semester, name: '', code: '', cycle: '', kind: 'Obligatoria', career_ids: [], career_kinds: {}, ...panel.defaults };
        case 'commissions': return { ...base, subject_id: state.subjects[0]?.id ?? '', name: '', ...panel.defaults };
        case 'meetings': return { ...base, modality: 'Presencial', room_ids: [state.rooms.find(r => r.active)?.id].filter(Boolean), commission_id: state.commissions[0]?.id ?? '', day: 0, room_id: state.rooms.find(r => r.active)?.id ?? '', start: 480, end: 540, ...panel.defaults };
        case 'teachers': return { name: '', notes: '' };
        case 'rooms': return { name: '', floor: '', capacity: 0, notes: '', active: 1, restrictions: [], semester_id: state.active_semester };
        case 'catalog': return { name: '', code: '', notes: '', career_ids: [], career_kinds: {}, career_cycles: {}, career_semesters: {}, semester_id: state.active_semester };
        case 'semesters': return { year: new Date().getFullYear(), kind: 'Impar', source_id: '', ...panel.defaults };
    }
}
function Editor({ panel, state, onClose, onSaved, onPhase }: {
    panel: Panel;
    state: State;
    onClose: () => void;
    onSaved: () => Promise<void>;
    onPhase: (phase: Phase) => void;
}) {
    const existing = Boolean(panel.item);
    const draftKey = `fic-dev-draft:${panel.entity}:${panel.item?.id ?? 'new'}`;
    function removeDraft() { try {
        localStorage.removeItem(draftKey);
    }
    catch { } }
    const original = useRef(initialData(panel, state));
    const [data, setData] = useState<Record<string, any>>(() => {
        if (!existing)
            return original.current;
        try {
            const saved = localStorage.getItem(draftKey);
            return saved ? JSON.parse(saved) : original.current;
        }
        catch {
            return original.current;
        }
    });
    const [recovered] = useState(() => hash(data) !== hash(original.current));
    const [phase, setPhase] = useState<Phase>('saved');
    const [message, setMessage] = useState('');
    const [retry, setRetry] = useState(0);
    const [confirmDelete, setConfirmDelete] = useState(false);
    const [teacherBusy, setTeacherBusy] = useState(false);
    const [teachingTarget, setTeachingTarget] = useState<StatusTarget>();
    const [semesterMode, setSemesterMode] = useState(data.source_id ? 'copy' : 'empty');
    const form = useRef<HTMLFormElement>(null);
    const firstInput = useRef<HTMLDivElement>(null);
    const busy = useRef(false);
    const revision = useRef(recovered ? data.revision : original.current.revision);
    const lastSaved = useRef(hash(original.current));
    const latest = useRef(data);
    latest.current = data;
    const dirty = hash(data) !== lastSaved.current;
    function status(p: Phase, text = '') { setPhase(p); onPhase(p); setMessage(text); }
    function changeMany(patch: Record<string, unknown>) {
        const next = { ...data, ...patch, revision: revision.current };
        if (panel.entity === 'meetings' && ('start' in patch || 'end' in patch) && !('actual_start' in patch)) {
            const actual = editedActualTimes(data as Meeting, next as Meeting);
            Object.assign(next, { actual_start: actual.start, actual_end: actual.end });
        }
        if (existing) {
            try {
                localStorage.setItem(draftKey, JSON.stringify(next));
            }
            catch {
                setMessage('No se pudo conservar una copia pendiente en el navegador. Mantené este panel abierto hasta que se guarde.');
            }
        }
        setData(next);
    }
    function change(key: string, value: unknown) { changeMany({ [key]: value, ...(panel.entity === 'subjects' && key === 'cycle' ? { career_cycles: Object.fromEntries(data.career_ids.map((id: string) => [id, value])) } : {}) }); }
    function valid() {
        if (!form.current?.checkValidity())
            return 'Completá los campos obligatorios con valores válidos.';
        if (panel.entity === 'semesters' && state.semesters.some(s => s.year === Number(data.year) && s.kind === data.kind))
            return 'Ese semestre ya existe. Elegí otro año o período.';
        if (teacherBusy)
            return 'Esperá a que se agregue el docente.';
        if (panel.entity === 'subjects' && !data.career_ids?.length)
            return 'Seleccioná al menos una carrera.';
        if (panel.entity === 'meetings' && (!Number.isInteger(data.start) || !Number.isInteger(data.end) || data.start < 480 || data.end > 1380 || data.start >= data.end))
            return 'Ingresá un intervalo válido entre 08:00 y 23:00, con finalización posterior al inicio.';
        if (panel.entity === 'meetings') {
            const problem = roomProblem(state, data as any);
            if (problem)
                return problem;
        }
        if (panel.entity === 'meetings' && (!onGrid(data.start) || !onGrid(data.end)))
            return 'Elegí horarios terminados en :00 o :30. Los horarios anteriores no se redondean automáticamente.';
        return '';
    }
    useEffect(() => {
        const input = firstInput.current?.querySelector<HTMLInputElement>('input,select');
        input?.focus();
        const escape = (event: KeyboardEvent) => { if (event.key === 'Escape')
            document.getElementById('close-editor')?.click(); };
        document.addEventListener('keydown', escape);
        const previous = document.activeElement;
        const trap = (event: KeyboardEvent) => {
            if (event.key !== 'Tab')
                return;
            const controls = Array.from(document.querySelectorAll<HTMLElement>('.editor button:not(:disabled), .editor input, .editor select, .editor textarea')).filter(e => e.offsetParent !== null);
            const first = controls[0], last = controls.at(-1);
            if (event.shiftKey && document.activeElement === first) {
                event.preventDefault();
                last?.focus();
            }
            else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first?.focus();
            }
        };
        document.addEventListener('keydown', trap);
        return () => { document.removeEventListener('keydown', escape); document.removeEventListener('keydown', trap); if (previous instanceof HTMLElement)
            previous.focus(); };
    }, []);
    useEffect(() => {
        if (!existing)
            return;
        if (hash(data) === lastSaved.current) {
            if (!busy.current) {
                status('saved');
                try {
                    removeDraft();
                }
                catch { }
            }
            return;
        }
        onPhase('pending');
        setPhase('pending');
        const timer = window.setTimeout(async () => {
            if (busy.current)
                return;
            const invalid = valid();
            if (invalid) {
                status('error', invalid);
                return;
            }
            busy.current = true;
            status('saving');
            const snapshot = { ...data, revision: revision.current };
            try {
                const result = await api<Record<string, any>>(`/${panel.entity}/${panel.item!.id}`, 'PUT', snapshot);
                revision.current = result.revision;
                lastSaved.current = hash(snapshot);
                if (hash(latest.current) === hash(snapshot)) {
                    try {
                        removeDraft();
                    }
                    catch { }
                    status('saved');
                }
                else {
                    try {
                        localStorage.setItem(draftKey, JSON.stringify({ ...latest.current, revision: revision.current }));
                    }
                    catch {
                        setMessage('El cambio enviado se guardó. Mantené este panel abierto hasta que terminen de guardarse los cambios restantes.');
                    }
                    status('pending');
                }
                try {
                    await onSaved();
                }
                catch {
                    status('error', 'El cambio se guardó, pero no se pudo actualizar la vista. Volvé a abrir la aplicación para cargarlo.');
                }
            }
            catch (e) {
                status('error', (e as Error).message);
                try {
                    await onSaved();
                }
                catch { }
            }
            finally {
                busy.current = false;
                if (hash(latest.current) !== hash(snapshot))
                    setRetry(n => n + 1);
            }
        }, 700);
        return () => window.clearTimeout(timer);
    }, [data, retry, teacherBusy]);
    useEffect(() => {
        if (!dirty)
            return;
        const handler = (event: BeforeUnloadEvent) => { event.preventDefault(); };
        window.addEventListener('beforeunload', handler);
        return () => window.removeEventListener('beforeunload', handler);
    }, [dirty]);
    function close() {
        if (busy.current || teacherBusy || (existing && hash(latest.current) !== lastSaved.current)) {
            setMessage('Hay cambios pendientes. Esperá el guardado o corregí los datos antes de cerrar.');
            return;
        }
        if (!existing && hash(data) !== hash(original.current)) {
            setMessage('El registro todavía no fue creado. Completá los datos o usá “Descartar”.');
            return;
        }
        onClose();
    }
    async function create(event: FormEvent) {
        event.preventDefault();
        if (existing)
            return;
        const invalid = valid();
        if (invalid) {
            status('error', invalid);
            return;
        }
        busy.current = true;
        status('saving');
        try {
            await api(`/${panel.entity}`, 'POST', data);
            lastSaved.current = hash(data);
            await onSaved();
            onClose();
        }
        catch (e) {
            status('error', (e as Error).message);
        }
        finally {
            busy.current = false;
        }
    }
    async function remove() {
        busy.current = true;
        status('saving');
        try {
            await api(`/meetings/${panel.item!.id}`, 'DELETE', { revision: revision.current });
            removeDraft();
            await onSaved();
            onClose();
        }
        catch (e) {
            status('error', (e as Error).message);
        }
        finally {
            busy.current = false;
        }
    }
    const commission = state.commissions.find(c => c.id === data.commission_id);
    const subject = state.subjects.find(s => s.id === commission?.subject_id);
    const teachers = (hint?: string) => <TeacherPicker teachers={state.teachers} value={data.teacher_ids ?? []} onChange={ids => change('teacher_ids', ids)} onRefresh={onSaved} onBusy={setTeacherBusy} onValidationChange={() => setRetry(n => n + 1)} hint={hint}/>;
    const field = (label: string, key: string, type = 'text', extra: Record<string, any> = {}) => <label className="field"><span>{label}</span><input type={type} value={data[key] ?? ''} required maxLength={200} onChange={e => change(key, type === 'number' ? Number(e.target.value) : e.target.value)} {...extra}/></label>;
    const teachingSemester = state.semesters.find(s => s.id === state.active_semester);
    if (teachingTarget)
        return <SubjectStatusDialog target={teachingTarget} onClose={() => setTeachingTarget(undefined)} onSaved={async () => { await onSaved(); }}/>;
    return <div className="editor-backdrop" onMouseDown={e => { if (e.target === e.currentTarget)
        close(); }}><aside className="editor" role="dialog" aria-modal="true" aria-labelledby="editor-title">
    <header className="editor-header"><div><div className="eyebrow">{existing ? 'EDICIÓN RÁPIDA' : 'NUEVO REGISTRO'}</div><h2 id="editor-title">{panel.entity === 'semesters' ? (semesterMode === 'copy' ? 'Copiar semestre' : 'Crear semestre') : `${existing ? 'Editar' : 'Crear'} ${names[panel.entity]}`}</h2></div><button className="icon-button" id="close-editor" aria-label="Cerrar panel" onClick={close}><X size={21}/></button></header>
    <form ref={form} onSubmit={create} className="editor-form"><div className="editor-body" ref={firstInput}>
      {recovered && <div className="inline-notice"><ShieldCheck size={17}/> Se recuperaron cambios pendientes de este navegador. Revisalos antes de continuar.</div>}
      {panel.entity === 'meetings' && <>
        {existing && subject && teachingSemester && <section className="review-teaching-status"><strong>{semesterLabel(teachingSemester)}</strong><p>Esta decisión afecta a todos los grupos, clases y carreras de la materia en este semestre.</p><button type="button" className="secondary" disabled={dirty || busy.current} onClick={() => setTeachingTarget({ academic_id: subject.academic_id, code: subject.code, name: subject.name, year: teachingSemester.year, kind: teachingSemester.kind, status: subjectStatus(state, subject.academic_id) })}>{statusLabel(subjectStatus(state, subject.academic_id)) + ' · Cambiar dictado'}</button></section>}

        {existing && subject && inactiveStatus(subjectStatus(state, subject.academic_id)) && <p className="inline-notice">Esta materia no tiene dictado activo. Podés corregir sus horarios conservados; editarlos no reactiva sus reservas.</p>}{existing && subject && <div className={`editor-subject ${careerClass(subject)}`}><span>{subject.code}</span><h3>{subject.name}</h3><p>{commission && groupLabel(commission.name)} · Ciclo {subject.cycle}</p><p>{state.careers.filter(c => subject.career_ids.includes(c.id)).map(c => `${c.name}: ${subject.career_kinds[c.id]}`).join(' · ')}</p>{subject.notes && <div className="internal-notes">{subject.notes}</div>}</div>}
        {!existing && <label className="field"><span>Materia y grupo/turno</span><select required value={data.commission_id} onChange={e => change('commission_id', e.target.value)}><option value="">Seleccioná un grupo</option>{state.commissions.map(c => <option key={c.id} value={c.id}>{state.subjects.find(s => s.id === c.subject_id)?.name} — {c.name}</option>)}</select>{state.commissions.length === 0 && <small>Primero creá una materia y un grupo desde Materias.</small>}</label>}
        <DayPicker day={data.day} onChange={day => change('day', day)}/>
        <RoomFields rooms={state.rooms} ids={data.room_ids ?? (data.room_id ? [data.room_id] : [])} modality={data.modality ?? 'Presencial'} virtualUrl={data.virtual_url ?? ''} externalLocation={data.external_location ?? ''} specialUse={Boolean(data.special_room_use)} onChange={changeMany}/>
        <TimeFields start={data.start} end={data.end} onChange={changeMany}/><p className="form-hint">Al cambiar el inicio se conserva la duración. La finalización se ajusta de forma independiente.</p>
        <RealTimeFields meeting={data as Meeting} onChange={changeMany}/>
        {data.modality === 'Presencial' && <div className="room-info"><MapPin size={15}/>{state.rooms.find(r => r.id === data.room_id)?.capacity ?? 0} lugares · {state.rooms.find(r => r.id === data.room_id)?.notes || 'Sin observaciones del salón'}</div>}
        <fieldset><legend>Docentes de esta clase · opcional</legend>{teachers('Sin selección, se utilizan los docentes del grupo o de la materia.')}{data.teacher_ids.length === 0 && <p className="inherit-info">Docentes heredados: {state.teachers.filter(t => (commission?.teacher_ids.length ? commission.teacher_ids : subject?.teacher_ids ?? []).includes(t.id)).map(t => t.name).join(', ') || 'Sin asignación'}</p>}</fieldset>

      </>}
      {panel.entity === 'catalog' && <>{field('Nombre completo', 'name')}{field('Código académico', 'code')}
        <p className="form-hint">Esta clasificación es la referencia para preparar períodos nuevos. No reemplaza la de los períodos ya organizados. El nombre y código también se actualizan en el período activo, conservando los históricos de los demás.</p>
        <CareerFields careers={state.careers} ids={data.career_ids ?? []} kinds={data.career_kinds ?? {}} requireKinds={false} onChange={(ids, kinds) => changeMany({ career_ids: ids, career_kinds: kinds })}/>
        <CurricularFields careers={state.careers} data={data} allowAnnual onChange={(career, semester, semesters) => changeMany(curricularChange(data, career, semester, semesters))}/>
        <fieldset><legend>Período habitual de dictado</legend><p className="form-hint">Podés indicar primer semestre, segundo o ambos. En una optativa alcanza este dato cuando la malla no fija un semestre curricular exacto.</p>{(data.career_ids ?? []).map((id: string) => { const periods = data.career_periods?.[id] ?? []; return <label className="field" key={id}><span>Dictado en {state.careers.find(c => c.id === id)?.name}</span><select value={periods.length === 2 ? 'both' : periods[0] ?? ''} onChange={e => changeMany({ career_periods: { ...data.career_periods, [id]: e.target.value === 'both' ? ['Impar', 'Par'] : e.target.value ? [e.target.value] : [] } })}><option value="">Según semestre curricular / por confirmar</option><option value="Impar">Primer semestre (impar)</option><option value="Par">Segundo semestre (par)</option><option value="both">Ambos períodos</option></select></label>; })}</fieldset>
        <fieldset><legend>Frecuencia de dictado</legend>{(data.career_ids ?? []).map((id: string) => <label className="field" key={id}><span>Años de dictado en {state.careers.find(c => c.id === id)?.name}</span><select value={data.career_years?.[id] ?? 'Todos'} onChange={e => changeMany({ career_years: { ...data.career_years, [id]: e.target.value } })}><option value="Todos">Todos los años</option><option value="Par">Solo años pares (2026, 2028…)</option><option value="Impar">Solo años impares (2027, 2029…)</option></select></label>)}</fieldset>
        {Object.values(data.curriculum_reviews ?? {}).some(Boolean) && <div className="inline-notice"><div>{Object.entries(data.curriculum_reviews ?? {}).filter(([, value]) => value).map(([id, reason]) => <p key={id}>{state.careers.find(c => c.id === id)?.name}: {String(reason)}</p>)}<button type="button" className="secondary" onClick={() => changeMany({ confirm_curriculum: true, curriculum_reviews: {} })}>Confirmar esta clasificación</button></div></div>}
        {Object.entries(data.curriculum_sources ?? {}).map(([id, source]) => <p className="form-hint" key={id}>{state.careers.find(c => c.id === id)?.name}: referencia tomada de {String(source)}.</p>)}
      </>}
      {panel.entity === 'subjects' && <>
        {field('Nombre completo', 'name')}{field('Código académico', 'code')}
        <CareerFields careers={state.careers} ids={data.career_ids} kinds={data.career_kinds ?? Object.fromEntries(data.career_ids.map((id: string) => [id, data.kind]))} onChange={(ids, kinds) => changeMany({ career_ids: ids, career_kinds: kinds })}/>
        <CurricularFields careers={state.careers} data={data} required={!existing} onChange={(career, semester) => changeMany(curricularChange(data, career, semester))}/>
        <p className="form-hint">Esta ficha conserva la clasificación de este período. La referencia para los períodos nuevos se modifica desde Catálogo general.</p>
        <fieldset><legend>Docentes asociados · opcional</legend>{teachers()}</fieldset>
        <div className="inline-notice"><BookOpen size={16}/> Una materia compartida se registra una sola vez. Sus carreras y grupos usan la misma referencia académica.</div>
      </>}
      {panel.entity === 'commissions' && <>
        {!existing && <label className="field"><span>Materia</span><select required value={data.subject_id} onChange={e => change('subject_id', e.target.value)}><option value="">Seleccioná una materia</option>{state.subjects.map(s => <option key={s.id} value={s.id}>{s.name} ({s.code})</option>)}</select></label>}
        <GroupNameField value={data.name} onChange={value => change('name', value)}/>
        <fieldset><legend>Docentes del grupo · opcional</legend>{teachers('Sin selección, se utilizan los docentes de la materia.')}</fieldset>
        <p className="form-hint">Cada grupo/turno puede tener varias clases semanales, con horarios y salones independientes.</p>
      </>}
      {panel.entity === 'teachers' && <>{field('Nombre y apellido', 'name')}<p className="form-hint">El catálogo se comparte entre semestres. Asigná este docente a una materia, grupo/turno o clase.</p></>}
      {panel.entity === 'rooms' && <>{field('Número o nombre del salón', 'name')}<div className="field-row">{field('Piso', 'floor')}{field('Capacidad máxima', 'capacity', 'number', { min: 0, max: 10000 })}</div><p className="form-hint">El catálogo se comparte entre semestres. La capacidad es un dato de consulta y no decide la asignación.</p><RoomAvailability roomName={data.name} active={data.active ?? 1} restrictions={data.restrictions ?? []} onChange={changeMany}/></>}
      {panel.entity === 'semesters' && <><div className="creation-choices"><button type="button" aria-pressed={semesterMode === 'copy'} onClick={() => { setSemesterMode('copy'); const source = state.semesters.find(s => s.id === state.active_semester) ?? state.semesters[0]; changeMany({ source_id: source?.id ?? '', ...(source ? { year: source.year + 1, kind: source.kind } : {}) }); }}><Layers3 size={18}/><span>Copiar un semestre<small>Conservar sus cursos y ajustar los cambios.</small></span></button><button type="button" aria-pressed={semesterMode === 'empty'} onClick={() => { setSemesterMode('empty'); change('source_id', ''); }}><Plus size={18}/><span>Desde el catálogo<small>Incorporar las materias del período.</small></span></button></div>{semesterMode === 'copy' && <label className="field"><span>Semestre que querés copiar</span><select required value={data.source_id} onChange={e => { const source = state.semesters.find(s => s.id === e.target.value); changeMany({ source_id: e.target.value, ...(source ? { year: source.year + 1, kind: source.kind } : {}) }); }}><option value="">Elegí un semestre</option>{state.semesters.map(s => <option value={s.id} key={s.id}>{semesterLabel(s)}</option>)}</select></label>}<div className="field-row">{field('Año del nuevo semestre', 'year', 'number', { min: 2000, max: 2200 })}<label className="field"><span>Período</span><select value={data.kind} onChange={e => change('kind', e.target.value)}><option value="Impar">Primer semestre</option><option value="Par">Segundo semestre</option></select></label></div><div className="copy-preview"><strong>{semesterLabel(data as any)}</strong><p>{semesterMode === 'copy' ? 'Se copiarán las materias, grupos, horarios y disponibilidad de salones, sin modificar el origen. Revisá también las materias marcadas como no dictadas para decidir si vuelven a dictarse.' : 'Se incorporarán automáticamente las materias clasificadas que correspondan al período elegido, tanto obligatorias como optativas, sin reservar horarios. Las que tengan datos incompletos quedarán señaladas en el catálogo.'}</p></div>{state.semesters.some(s => s.year === Number(data.year) && s.kind === data.kind) && <p className="editor-message">Ese semestre ya existe. Elegí otro año o período.</p>}</>}
      {panel.entity !== 'semesters' && <label className="field"><span>{panel.entity === 'catalog' || panel.entity === 'subjects' ? 'Observaciones de la materia' : 'Observaciones internas'}</span><textarea value={data.notes ?? ''} maxLength={10000} rows={4} placeholder="Equipamiento, indicaciones u otra información de trabajo…" onChange={e => change('notes', e.target.value)}/></label>}
      {message && <div className="editor-message" role="alert"><AlertCircle size={17}/><span>{message}</span></div>}
    </div><footer className="editor-footer">
      {existing ? <><div className={`save-state ${phase}`} role="status">{phase === 'saving' ? <LoaderCircle size={16} className="spin"/> : phase === 'error' ? <AlertCircle size={16}/> : <CheckCircle2 size={16}/>}<span>{phase === 'saved' ? 'Cambios guardados' : phase === 'saving' ? 'Guardando…' : phase === 'pending' ? 'Esperando validación…' : 'Revisá los cambios pendientes'}</span></div>{phase === 'error' && <div className="editor-actions"><button type="button" className="secondary" disabled={busy.current} onClick={() => setRetry(n => n + 1)}>Reintentar</button><button type="button" className="text-button" disabled={busy.current} onClick={() => { removeDraft(); onClose(); }}>Descartar pendientes</button></div>}{panel.entity === 'meetings' && <div className="delete-area">{confirmDelete ? <><span>¿Quitar esta clase semanal?</span><button type="button" className="danger" disabled={busy.current} onClick={remove}>Quitar clase</button><button type="button" className="text-button" onClick={() => setConfirmDelete(false)}>Cancelar</button></> : <button type="button" className="text-button muted" disabled={phase === 'saving' || dirty} onClick={() => setConfirmDelete(true)}><Trash2 size={14}/> Quitar clase</button>}</div>}</> : <div className="editor-actions"><button type="button" className="secondary" disabled={phase === 'saving'} onClick={onClose}>Descartar</button><button type="submit" className="primary" disabled={phase === 'saving'}>{phase === 'saving' ? <LoaderCircle size={16} className="spin"/> : <Plus size={16}/>}{panel.entity === 'semesters' ? (semesterMode === 'copy' ? 'Crear copia' : 'Crear semestre') : `Crear ${names[panel.entity]}`}</button></div>}
    </footer></form>
  </aside></div>;
}
