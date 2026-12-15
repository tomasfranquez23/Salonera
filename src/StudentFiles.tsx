import { useEffect, useState } from 'react';
import type { State } from './types.ts';
import { api } from './api.ts';
import { semesterLabel } from './labels.ts';
import { subjectStatus } from './teaching.ts';
export default function StudentFiles({ state }: {
    state: State;
}) {
    const [career, setCareer] = useState(''), [versions, setVersions] = useState<{
        id: string;
        created_at: string;
    }[]>([]), [message, setMessage] = useState(''), [busy, setBusy] = useState(false);
    function refresh() { return api<{
        id: string;
        created_at: string;
    }[]>(`/publications?semester=${state.active_semester}`).then(setVersions); }
    useEffect(() => { refresh().catch(e => setMessage(e.message)); }, [state.active_semester]);
    async function publish() { setBusy(true); try {
        await api('/publications', 'POST', { semester_id: state.active_semester });
        await refresh();
        setMessage('Versión definitiva guardada. Podés seguir trabajando sin modificar sus archivos.');
    }
    catch (e) {
        setMessage((e as Error).message);
    }
    finally {
        setBusy(false);
    } }
    const query = career ? `?career=${career}` : '';
    return <section className="student-files"><h2>Horarios para estudiantes</h2><p>{state.semesters.find(s => s.id === state.active_semester) && semesterLabel(state.semesters.find(s => s.id === state.active_semester)!)} · Descargá los horarios de una carrera o de las tres.</p><div className="student-file-filters"><label className="field"><span>Carrera</span><select value={career} onChange={e => setCareer(e.target.value)}><option value="">Las tres carreras</option>{state.careers.map(c => <option value={c.id} key={c.id}>{c.name}</option>)}</select></label></div>{state.subjects.length ? <div className="import-tools"><a className="secondary" href={`/api/exports/${state.active_semester}/pdf${query}`}>Descargar PDF</a><a className="secondary" href={`/api/exports/${state.active_semester}/html${query}`}>Descargar página de consulta</a><a className="secondary" href={`/api/exports/${state.active_semester}/xlsx${query}`}>Descargar Excel para Sheets</a><button className="primary" disabled={busy} onClick={publish}>Guardar versión definitiva</button></div> : <p className="form-hint">Agregá materias y horarios desde la salonera para generar los archivos.</p>}{state.subjects.length > 0 && <p className="form-hint">Las descargas muestran el trabajo actual. Excel funciona sin Internet y puede subirse a Google Sheets o Drive. Es una copia de consulta de horarios, no un respaldo completo de la aplicación. La versión definitiva requiere revisar los conflictos y asignar horarios o confirmar el estado de dictado de cada materia.</p>}{message && <p className="inline-notice" role="status">{message}</p>}{versions.map((v, i) => <div className="publication-row" key={v.id}><span>{i === 0 ? 'Última versión' : 'Versión anterior'} · {new Date(v.created_at.replace(' ', 'T') + 'Z').toLocaleString('es-UY', { timeZone: 'America/Montevideo' })}</span><a className="text-button" href={`/api/publications/${v.id}/pdf${query}`}>PDF</a><a className="text-button" href={`/api/publications/${v.id}/html${query}`}>Página de consulta</a><a className="text-button" href={`/api/publications/${v.id}/xlsx${query}`}>Excel</a></div>)}</section>;
}
