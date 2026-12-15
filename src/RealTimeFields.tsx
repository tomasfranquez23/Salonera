import type { ClockTimes } from './class-times.ts';
import { minutes, time } from './types.ts';
import { actualTimes, reservationBounds } from './class-times.ts';
export default function RealTimeFields({ meeting, onChange }: {
    meeting: ClockTimes;
    onChange: (patch: Record<string, number>) => void;
}) {
    const actual = actualTimes(meeting), different = actual.start !== meeting.start || actual.end !== meeting.end;
    return <details className="real-times" open={different || undefined}><summary>Horario real de clase {different ? `${time(actual.start)}–${time(actual.end)}` : '· si difiere de la reserva'}</summary><p className="form-hint">El PDF muestra la hora real. La reserva cubre toda la clase en bloques de 30 minutos.</p><div className="field-row">{(['start', 'end'] as const).map(edge => <label className="field" key={edge}><span>{edge === 'start' ? 'Inicio real' : 'Finalización real'}</span><input aria-label={edge === 'start' ? 'Inicio real' : 'Finalización real'} type="time" min="08:00" max="23:00" step="60" value={time(actual[edge])} onChange={e => { if (!e.target.value)
        return; const real = { ...actual, [edge]: minutes(e.target.value) }; onChange({ actual_start: real.start, actual_end: real.end, ...reservationBounds(real.start, real.end) }); }}/></label>)}</div></details>;
}
