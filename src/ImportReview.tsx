import { useEffect, useRef, useState } from 'react';
import { api } from './api.ts';
import { DAYS, time } from './types.ts';
import type { State } from './types.ts';
import type { ImportDraft, ImportLesson, ImportPreview } from './import-types.ts';
import { importProblems } from './import-validation.ts';
import { TIME_OPTIONS, shiftStart } from './scheduling.ts';
import RoomFields from './RoomFields.tsx';
import DayPicker from './DayPicker.tsx';
import GroupNameField from './GroupNameField.tsx';
import { semesterLabel } from './labels.ts';
import { notTaughtCode } from './teaching.ts';
import SubjectStatusDialog from './SubjectStatusDialog.tsx';
import type { StatusTarget } from './SubjectStatusDialog.tsx';
import { editedActualTimes } from './class-times.ts';
import RealTimeFields from './RealTimeFields.tsx';
import type { ClockTimes as Meeting } from './class-times.ts';
export default function ImportReview({ state, onRefresh, onOpenMeeting }: {
    state: State;
    onRefresh: () => Promise<void>;
    onOpenMeeting?: (id: string, semester: string) => Promise<void>;
}) {
    const [draft, setDraft] = useState<ImportDraft>(), [message, setMessage] = useState(''), [busy, setBusy] = useState(false), [saving, setSaving] = useState(false), [editing, setEditing] = useState<string>(), [query, setQuery] = useState(''), [onlyProblems, setOnlyProblems] = useState(false), [limit, setLimit] = useState(30), [accept, setAccept] = useState(false);
    const [imports, setImports] = useState<{
        id: string;
        semester_id: string | null;
        year: number;
        kind: 'Par' | 'Impar';
        created_at: string;
    }[]>([]);
    const revision = useRef(0), lastSaved = useRef(''), failed = useRef(''), locked = useRef(false), latest = useRef(draft);
    latest.current = draft;
    const [statusTarget, setStatusTarget] = useState<StatusTarget>(), [onlyInactive, setOnlyInactive] = useState(false), [preview, setPreview] = useState<ImportPreview>(), [previewBusy, setPreviewBusy] = useState(false), [previewError, setPreviewError] = useState(''), [previewRetry, setPreviewRetry] = useState(0);
    function load(value: ImportDraft) { revision.current = value.revision; lastSaved.current = JSON.stringify(value.plan); try {
        const local = JSON.parse(localStorage.getItem(`fic-import-draft:${value.id}`) ?? 'null');
        if (local && local.revision === value.revision) {
            setDraft({ ...value, plan: local.plan });
            setMessage('Se recuperó una revisión pendiente del navegador.');
            return;
        }
    }
    catch { } setDraft(value); }
    useEffect(() => { api<typeof imports>('/imports').then(async (rows) => { setImports(rows); const first = rows.find(r => r.semester_id === state.active_semester) ?? rows[0]; if (first)
        load(await api<ImportDraft>(`/imports/${first.id}`)); }).catch(e => setMessage(e.message)); }, []);
    useEffect(() => {
        if (draft) {
            try {
                if (JSON.stringify(draft.plan) === lastSaved.current)
                    localStorage.removeItem(`fic-import-draft:${draft.id}`);
                else
                    localStorage.setItem(`fic-import-draft:${draft.id}`, JSON.stringify({ revision: revision.current, plan: draft.plan }));
            }
            catch {
                setMessage('No se pudo conservar la copia pendiente. Mantené abierta la revisión hasta que se guarde.');
            }
        }
        if (!draft || JSON.stringify(draft.plan) === lastSaved.current || JSON.stringify(draft.plan) === failed.current)
            return;
        const timer = setTimeout(async () => {
            if (locked.current)
                return;
            locked.current = true;
            setSaving(true);
            const snapshot = draft;
            try {
                const result = await api<ImportDraft>(`/imports/${draft.id}`, 'PUT', { revision: revision.current, plan: snapshot.plan });
                revision.current = result.revision;
                lastSaved.current = JSON.stringify(result.plan);
                if (latest.current === snapshot)
                    setDraft(result);
                setMessage('Revisión guardada.');
            }
            catch (e) {
                failed.current = JSON.stringify(snapshot.plan);
                setMessage((e as Error).message);
            }
            finally {
                locked.current = false;
                setSaving(false);
            }
        }, 600);
        return () => clearTimeout(timer);
    }, [draft, saving]);
    function changeRow(id: string, patch: Partial<ImportLesson>) { setDraft(d => d ? { ...d, plan: { ...d.plan, lessons: d.plan.lessons.map(r => { if (r.id !== id || r.meeting_id)
                return r; const next = { ...r, ...patch }; if (('start' in patch || 'end' in patch) && !('actual_start' in patch) && r.start !== null && r.end !== null && next.start !== null && next.end !== null) {
                const actual = editedActualTimes(r as Meeting, next as Meeting);
                Object.assign(next, { actual_start: actual.start, actual_end: actual.end });
            } return next; }) } } : d); }
    async function upload(files: FileList | null) {
        if (!files?.length)
            return;
        setBusy(true);
        setMessage('Leyendo las planillas…');
        try {
            const payload = [];
            for (const file of Array.from(files)) {
                if (/asignacion.*salones/.test(file.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase())) {
                    payload.push({ name: file.name, base64: '' });
                    continue;
                }
                const bytes = new Uint8Array(await file.arrayBuffer());
                let binary = '';
                for (let i = 0; i < bytes.length; i += 8192)
                    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
                payload.push({ name: file.name, base64: btoa(binary) });
            }
            load(await api<ImportDraft>('/imports/preview', 'POST', { files: payload }));
            setMessage('Propuesta preparada. Revisá los datos antes de importar.');
        }
        catch (e) {
            setMessage((e as Error).message);
        }
        finally {
            setBusy(false);
        }
    }
    async function commit() { if (!draft || saving || locked.current)
        return; setBusy(true); setMessage('Importando las clases seleccionadas…'); try {
        const result = await api<{
            draft: ImportDraft;
            imported: number;
            conflicts: unknown[];
        }>(`/imports/${draft.id}/commit`, 'POST', { revision: revision.current, accept_conflicts: accept });
        load(result.draft);
        await onRefresh();
        setMessage(`Se importaron ${result.imported} clases. ${result.conflicts.length} conflictos para revisar.`);
    }
    catch (e) {
        setMessage((e as Error).message);
    }
    finally {
        setBusy(false);
    } }
    const inactive = (r: ImportLesson) => notTaughtCode(draft?.subject_statuses, r.code);
    const rows = draft?.plan.lessons.filter(r => !r.excluded_reason) ?? [], selected = rows.filter(r => r.selected && !r.meeting_id && !inactive(r)), problems = rows.filter(r => !r.meeting_id && !inactive(r) && importProblems(r, state).length), visible = rows.filter(r => (!onlyProblems || !inactive(r) && importProblems(r, state).length) && (!onlyInactive || inactive(r)) && `${r.code} ${r.name}`.toLowerCase().includes(query.toLowerCase())), row = rows.find(r => r.id === editing);
    const dirty = Boolean(draft && JSON.stringify(draft.plan) !== lastSaved.current);
    const statusSignature = JSON.stringify(draft?.subject_statuses ?? []);
    useEffect(() => {
        setAccept(false);
        setPreview(undefined);
        setPreviewError('');
        if (!draft || dirty || saving) {
            setPreviewBusy(false);
            return;
        }
        let cancelled = false;
        setPreviewBusy(true);
        api<ImportPreview>(`/imports/${draft.id}/conflicts?revision=${draft.revision}`).then(result => { if (!cancelled)
            setPreview(result); }).catch(e => { if (!cancelled)
            setPreviewError(e.message); }).finally(() => { if (!cancelled)
            setPreviewBusy(false); });
        return () => { cancelled = true; };
    }, [draft?.id, draft?.revision, dirty, saving, statusSignature, previewRetry]);
    function openStatus(r: ImportLesson) { if (!draft)
        return; setStatusTarget({ code: r.code, name: r.name, year: draft.plan.year, kind: draft.plan.kind, status: draft.subject_statuses?.find(s => s.code.toLowerCase() === r.code.toLowerCase()), draft_id: draft.id, row_id: r.id, draft_revision: draft.revision }); }
    useEffect(() => { if (!dirty)
        return; const before = (e: BeforeUnloadEvent) => e.preventDefault(); window.addEventListener('beforeunload', before); return () => window.removeEventListener('beforeunload', before); }, [dirty]);
    return <section className="import-review"><div className="catalog-heading"><div><h2>Revisar la carga inicial</h2><p className="form-hint">Cargá por separado las planillas de cada semestre y año. Revisá las clases antes de incorporarlas.</p></div><label className="secondary">Elegir archivos de Excel<input type="file" accept=".xlsx" multiple disabled={busy || saving || dirty} onChange={e => upload(e.target.files)} hidden/></label></div>
    {message && <p className="inline-notice" role="status">{message}</p>}
    {imports.length > 0 && <label className="field"><span>Planillas que querés revisar</span><select disabled={busy || saving || dirty} value={draft?.id ?? ''} onChange={e => { setEditing(undefined); setAccept(false); setQuery(''); setPreview(undefined); api<ImportDraft>(`/imports/${e.target.value}`).then(load).catch(e => setMessage(e.message)); }}>{imports.map(d => <option key={d.id} value={d.id}>{semesterLabel(d)} · Carga {new Date(d.created_at.replace(' ', 'T') + 'Z').toLocaleString('es-UY')}</option>)}</select></label>}
    {draft && <><div className="import-summary"><strong>{semesterLabel(draft.plan)}</strong><span>{rows.length} clases de origen · {new Set(rows.map(r => r.code)).size} materias · {problems.length} clases con datos por completar</span><span>{saving ? 'Guardando…' : dirty ? 'Cambios pendientes' : 'Revisión guardada'}</span></div><p className="form-hint">{new Set(rows.filter(inactive).map(r => r.code)).size} materias marcadas como «No se dicta este semestre». Sus horarios conservados no ocupan salones; el estado de dictado se informa en los archivos para estudiantes.</p>
    <label className="field"><span>Fuente de los horarios de esta propuesta</span><select value={draft.plan.authority} disabled={busy} onChange={e => setDraft({ ...draft, plan: { ...draft.plan, authority: e.target.value as 'pending' | 'careers' } })}><option value="pending">Pendiente de confirmar</option><option value="careers">Planillas de las carreras · {semesterLabel(draft.plan)}</option></select><small>El listado general se utiliza para contrastar códigos y clasificación. Si debe prevalecer, dejá la propuesta pendiente hasta revisar sus diferencias.</small></label>
    <details><summary>Archivos y procedencia</summary>{draft.plan.files.map(f => <p className="form-hint" key={f.hash}>{f.name} · {f.sheets.join(', ')}</p>)}{draft.plan.ignored.map((s, i) => <p className="form-hint" key={i}>{s}</p>)}<p className="form-hint">{draft.plan.lessons.filter(r => r.excluded_reason).length} filas conservadas fuera de la propuesta: exclusiones y clases compartidas unificadas.</p>{draft.plan.comparison.map((s, i) => <p className="editor-message" key={i}>{s}</p>)}</details>
    <div className="import-tools"><input aria-label="Buscar en la importación" placeholder="Buscar materia o código…" value={query} onChange={e => { setQuery(e.target.value); setLimit(30); }}/><label><input type="checkbox" checked={onlyProblems} onChange={e => { setOnlyProblems(e.target.checked); setOnlyInactive(false); setLimit(30); }}/> Solo pendientes</label><label><input type="checkbox" checked={onlyInactive} onChange={e => { setOnlyInactive(e.target.checked); setOnlyProblems(false); setLimit(30); }}/> Solo no dictadas</label><button className="secondary" disabled={busy} onClick={() => setDraft({ ...draft, plan: { ...draft.plan, lessons: draft.plan.lessons.map(r => ({ ...r, selected: !r.excluded_reason && !r.meeting_id && importProblems(r, state).length === 0 })) } })}>Seleccionar solo las completas</button></div>
    <section className="import-conflicts" aria-label="Conflictos antes de importar"><h3>Conflictos antes de importar</h3>
      {dirty || saving ? <p className="form-hint">Se comprobarán cuando termine de guardarse la revisión.</p> : previewBusy ? <p role="status">Comprobando las clases seleccionadas…</p> : previewError ? <div className="editor-message"><p>{previewError}</p><button className="secondary" onClick={() => setPreviewRetry(n => n + 1)}>Volver a comprobar</button></div> : preview && <>
        <p className={preview.conflicts.length ? 'conflict-summary' : 'form-hint'}>{preview.eligible} clases completas seleccionadas · {preview.conflicts.length} conflictos · {preview.problems.length} clases seleccionadas con datos incompletos</p>
        <p className="form-hint">La comprobación no importa ni cambia tu distribución. Se actualiza al guardar horarios, seleccionar clases o marcar una materia como no dictada.</p>
        {preview.conflicts.length > 0 && <details open><summary>Ver {preview.conflicts.length} conflictos detectados</summary><div className="preview-conflict-list">{preview.conflicts.map((conflict, index) => <article className="preview-conflict" key={conflict.key}><strong>{index + 1}. {conflict.type}</strong><p>{conflict.message}</p><div>{conflict.classes.map((c, i) => <div className="preview-class" key={i}><span><strong>{c.code} · {c.name}</strong><small>{c.group} · {DAYS[c.day]} {time(c.start)}–{time(c.end)} · {c.location}</small></span>{c.row_id ? <button className="secondary" onClick={() => setEditing(c.row_id)}>Revisar clase</button> : c.meeting_id && onOpenMeeting ? <button className="secondary" onClick={() => onOpenMeeting(c.meeting_id!, c.semester_id)}>Abrir clase importada</button> : null}</div>)}</div></article>)}</div></details>}
        {preview.problems.length > 0 && <details><summary>Ver datos que faltan completar</summary>{preview.problems.map(p => <p key={p.row_id}>{p.message} <button className="text-button" onClick={() => setEditing(p.row_id)}>Revisar clase</button></p>)}</details>}
        {!preview.conflicts.length && !preview.problems.length && <p className="inline-notice">No se detectaron conflictos en las clases seleccionadas.</p>}
      </>}
    </section>
    <div className="import-table"><table><thead><tr><th>Importar</th><th>Materia / grupo</th><th>Día y horario</th><th>Salones</th><th>Revisión</th></tr></thead><tbody>{visible.slice(0, limit).map(r => <tr key={r.id}><td><input type="checkbox" aria-label={`Importar ${r.code} ${r.group} ${r.raw_day}`} checked={r.selected && !inactive(r)} disabled={busy || Boolean(r.meeting_id) || inactive(r)} onChange={e => changeRow(r.id, { selected: e.target.checked })}/></td><td><strong>{r.code} · {r.name}</strong>{inactive(r) && <span className="not-taught-badge">No se dicta este semestre</span>}<small>{r.group} · {Object.keys(r.career_kinds).map(id => state.careers.find(c => c.id === id)?.name).join(', ')}</small></td><td>{r.day === null ? 'Por confirmar' : DAYS[r.day]}<small>{r.start === null || r.end === null ? 'Por confirmar' : `${time(r.start)}–${time(r.end)}`}</small></td><td>{r.modality === 'Virtual' ? 'Virtual' : r.modality === 'Externo' ? `${r.external_location} (externo)` : r.room_ids.map(id => state.rooms.find(x => x.id === id)?.name).join(', ') || 'Por confirmar'}</td><td>{r.meeting_id ? <span>Importada</span> : <button className={`text-button ${importProblems(r, state).length ? 'review-required' : ''}`} onClick={() => setEditing(r.id)}>{!inactive(r) && importProblems(r, state).length ? 'Revisar' : 'Ver datos'}</button>}<button className="text-button course-status-button" disabled={busy || saving || dirty} onClick={() => openStatus(r)}>{inactive(r) ? 'Reactivar / motivo' : 'No se dicta este semestre'}</button>{inactive(r) && <small>{draft.subject_statuses?.find(s => s.code.toLowerCase() === r.code.toLowerCase())?.reason}</small>}</td></tr>)}</tbody></table></div>{visible.length > limit && <button className="secondary" onClick={() => setLimit(n => n + 30)}>Mostrar más clases</button>}
    <div className="import-actions"><label><input type="checkbox" checked={accept} onChange={e => setAccept(e.target.checked)}/> Conservar posibles superposiciones de origen para revisarlas en la salonera</label><p className="form-hint">Los bloqueos de salón y los datos incompletos siempre deben corregirse. Las clases no seleccionadas siguen en esta revisión; no se borran.</p><button className="primary" disabled={busy || saving || dirty || previewBusy || !preview || Boolean(previewError) || draft.plan.authority !== 'careers' || !selected.length || selected.some(r => importProblems(r, state).length) || Boolean(preview.conflicts.length && !accept)} onClick={commit}>Importar {selected.length} clases seleccionadas</button><a className="secondary" href={`/api/imports/${draft.id}/preview.pdf`}>PDF de la propuesta</a><a className="secondary" href={`/api/imports/${draft.id}/preview.html`}>Archivo de consulta</a></div></>}
    {row && !row.meeting_id && !statusTarget && <div className="editor-backdrop"><aside className="editor" role="dialog" aria-modal="true" aria-label="Revisar clase importada"><header className="editor-header"><h2>Revisar clase</h2><button className="secondary" onClick={() => setEditing(undefined)}>Cerrar revisión</button></header><div className="editor-body"><section className="review-teaching-status"><strong>{draft && semesterLabel(draft.plan)}</strong><p>{inactive(row) ? 'Esta materia está marcada como no dictada.' : 'Si la materia no se dicta este semestre, indicá el motivo o la resolución.'}</p><button className="secondary" disabled={busy || saving || dirty} onClick={() => openStatus(row)}>{inactive(row) ? 'Reactivar / motivo' : 'No se dicta este semestre'}</button><small>Se aplica a toda la materia: todos sus grupos, clases y carreras en este semestre.</small>{(dirty || saving) && <small>Esperá a que se guarden los cambios de la clase para modificar su dictado.</small>}</section><label className="field"><span>Nombre</span><input readOnly={state.catalog.some(c => c.code.toLowerCase() === row.code.toLowerCase())} value={row.name} onChange={e => changeRow(row.id, { name: e.target.value })}/></label><p className="form-hint">Las materias ya identificadas usan el nombre del catálogo. Para cambiarlo, editá la materia desde Materias.</p><label className="field"><span>Código</span><input value={row.code} onChange={e => changeRow(row.id, { code: e.target.value })}/></label><GroupNameField key={row.id} value={row.group} onChange={group => changeRow(row.id, { group })}/>{Object.keys(row.career_kinds).map(id => <div className="restriction-edit" key={id}><strong>{state.careers.find(c => c.id === id)?.name}</strong><label className="field"><span>Tipo de materia</span><select value={row.career_kinds[id]} onChange={e => changeRow(row.id, { career_kinds: { ...row.career_kinds, [id]: e.target.value as 'Obligatoria' | 'Optativa' } })}><option value="">Por confirmar</option><option>Obligatoria</option><option>Optativa</option></select></label><label className="field"><span>Ciclo</span><input value={row.career_cycles[id]} onChange={e => changeRow(row.id, { career_cycles: { ...row.career_cycles, [id]: e.target.value } })}/></label><label className="field"><span>Semestre dentro de la carrera</span><select value={row.career_semesters?.[id] ?? ''} onChange={e => changeRow(row.id, { career_semesters: { ...row.career_semesters, [id]: e.target.value ? Number(e.target.value) : null } })}><option value="">Por confirmar</option>{Array.from({ length: 8 }, (_, i) => <option key={i} value={i + 1}>{i + 1}º semestre</option>)}</select></label></div>)}<DayPicker day={row.day} onChange={day => changeRow(row.id, { day })}/><div className="field-row">{(['start', 'end'] as const).map(key => <label className="field" key={key}><span>{key === 'start' ? 'Inicio' : 'Finalización'}</span><select value={row[key] ?? ''} onChange={e => { const value = e.target.value === '' ? null : Number(e.target.value); changeRow(row.id, key === 'start' && value !== null && row.start !== null && row.end !== null ? shiftStart(row.start, row.end, value) : { [key]: value }); }}><option value="">Por confirmar</option>{TIME_OPTIONS.map(m => <option key={m} value={m}>{time(m)}</option>)}</select></label>)}</div>{row.start !== null && row.end !== null && <RealTimeFields meeting={row as Meeting} onChange={patch => changeRow(row.id, patch)}/>}<RoomFields rooms={state.rooms} ids={row.room_ids} modality={row.modality} virtualUrl={row.virtual_url ?? ''} externalLocation={row.external_location ?? ''} specialUse={Boolean(row.special_room_use)} onChange={patch => changeRow(row.id, patch)}/><label className="field"><span>Observaciones de la materia</span><textarea rows={4} value={row.notes} onChange={e => changeRow(row.id, { notes: e.target.value })}/></label><div className="source-detail"><strong>Datos de origen</strong><p>{row.raw_day} · {row.raw_time} · {row.raw_room.replace(/https?:\S+/g, '[enlace en la celda de salón]')}</p>{row.sources.map((s, i) => <p key={i}>{s.file} · {s.sheet} · fila {s.row}</p>)}</div>{row.warnings.length > 0 && (row.reviewed ? <details><summary>Observaciones de origen ya revisadas</summary>{row.warnings.map((warning, i) => <p className="form-hint" key={i}>{warning}</p>)}</details> : row.warnings.map((warning, i) => <p className="editor-message" key={i}>{warning}</p>))}<label className="availability-toggle"><input type="checkbox" checked={Boolean(row.reviewed)} onChange={e => changeRow(row.id, { reviewed: e.target.checked })}/> Revisé los datos y las observaciones de origen</label>{importProblems(row, state).map((problem, i) => <p className="editor-message" key={i}>{problem}</p>)}</div><footer className="editor-footer"><span>{saving ? 'Guardando revisión…' : dirty ? 'Cambios pendientes' : 'Revisión guardada'}</span></footer></aside></div>}
    {statusTarget && <SubjectStatusDialog target={statusTarget} onClose={() => setStatusTarget(undefined)} onSaved={async (value) => { if (value)
        load(value); await onRefresh(); }}/>}
  </section>;
}
