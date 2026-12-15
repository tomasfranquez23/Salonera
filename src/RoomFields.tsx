import type { Room } from './types.ts';
export default function RoomFields({ rooms, ids, modality, onChange, virtualUrl = '', externalLocation = '', specialUse = false }: {
    rooms: Room[];
    ids: string[];
    modality: string;
    virtualUrl?: string;
    externalLocation?: string;
    specialUse?: boolean;
    onChange: (patch: Record<string, any>) => void;
}) {
    function choose(next: string[]) { onChange({ room_ids: next, room_id: next[0] ?? null }); }
    return <div className="room-fields">
    <label className="field"><span>Modalidad</span><select value={modality} onChange={e => onChange({ modality: e.target.value, room_ids: [], room_id: null, special_room_use: false, virtual_url: '', external_location: '' })}><option>Presencial</option><option>Virtual</option><option value="Externo">Presencial en espacio externo</option></select></label>
    {modality === 'Virtual' && <label className="field"><span>Enlace de la clase virtual</span><input type="url" maxLength={2048} placeholder="https://…" value={virtualUrl} onChange={e => onChange({ virtual_url: e.target.value })}/><small>Opcional. Este enlace se incluye en los archivos para estudiantes.</small></label>}
    {modality === 'Externo' && <><label className="field"><span>Nombre del espacio externo</span><input maxLength={200} value={externalLocation} placeholder="Ej.: Estudio de TV" onChange={e => onChange({ external_location: e.target.value })}/></label><p className="form-hint">Se informa dónde se dicta la clase. Este espacio no se reserva desde la salonera.</p></>}
    {modality === 'Presencial' && <><label className="field"><span>Agregar salón</span><select aria-label="Agregar salón" value="" onChange={e => { if (e.target.value)
        choose([...ids, e.target.value]); }}><option value="">Elegí uno o varios salones</option>{rooms.filter(r => !ids.includes(r.id)).map(r => <option key={r.id} value={r.id} disabled={!r.active}>{r.name} · Piso {r.floor} · {r.capacity} lugares{r.special_use ? ' · Uso específico' : ''}{!r.active ? ' · No disponible' : ''}</option>)}</select></label><div className="teacher-chips">{ids.map(id => <span className="teacher-chip" key={id}>{rooms.find(r => r.id === id)?.name ?? 'Salón no habilitado'}<button type="button" aria-label={`Quitar salón ${rooms.find(r => r.id === id)?.name ?? id}`} onClick={() => choose(ids.filter(r => r !== id))}>×</button></span>)}</div><p className="form-hint">Los salones seleccionados se reservan simultáneamente para una sola clase.</p>{ids.some(id => rooms.find(r => r.id === id)?.special_use) && <label className="availability-toggle"><input type="checkbox" checked={specialUse} onChange={e => onChange({ special_room_use: e.target.checked })}/>Esta clase necesita específicamente el laboratorio de restauración</label>}</>}
  </div>;
}
