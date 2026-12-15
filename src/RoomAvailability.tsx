import { DAYS } from './types.ts';
import type { RoomRestriction } from './types.ts';
import TimeFields from './TimeFields.tsx';
export default function RoomAvailability({ active, restrictions, roomName = '', onChange }: {
    active: number;
    restrictions: RoomRestriction[];
    roomName?: string;
    onChange: (patch: Record<string, unknown>) => void;
}) {
    const fixedEvening = ['203', '204'].includes(roomName);
    function update(index: number, patch: Partial<RoomRestriction>) { onChange({ restrictions: restrictions.map((r, i) => i === index ? { ...r, ...patch } : r) }); }
    return <fieldset className="availability"><legend>Disponibilidad en este semestre</legend><label className="availability-toggle"><input type="checkbox" checked={Boolean(active)} onChange={e => onChange({ active: e.target.checked ? 1 : 0 })}/> Habilitado para reservar</label><p className="form-hint">Los bloqueos y la habilitación se aplican solamente a la distribución activa.</p>{fixedEvening && <p className="inline-notice">Bloqueo fijo de lunes a sábado, de 18:00 a 23:00. Este salón no pertenece a FIC en ese horario y no se puede habilitar.</p>}{restrictions.map((r, i) => fixedEvening && r.start === 1080 && r.end === 1380 ? null : <div className="restriction-edit" key={i}><label className="field"><span>Día bloqueado</span><select value={r.day} onChange={e => update(i, { day: Number(e.target.value) })}>{DAYS.map((day, index) => <option key={day} value={index}>{day}</option>)}</select></label><TimeFields start={r.start} end={r.end} onChange={p => update(i, p)}/><label className="field"><span>Motivo</span><input value={r.notes} maxLength={1000} onChange={e => update(i, { notes: e.target.value })}/></label><button className="text-button" type="button" onClick={() => onChange({ restrictions: restrictions.filter((_, n) => n !== i) })}>Quitar bloqueo</button></div>)}<button className="secondary" type="button" onClick={() => onChange({ restrictions: [...restrictions, { day: 0, start: fixedEvening ? 480 : 1080, end: fixedEvening ? 540 : 1380, notes: '' }] })}>Agregar bloqueo</button></fieldset>;
}
