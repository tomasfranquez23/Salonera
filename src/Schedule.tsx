import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react';
import type { State, Meeting, Room } from './types.ts';
import { DAYS, time } from './types.ts';
import { roomProblem, findConflicts } from './conflicts.ts';
import { DAY_START, DAY_END, STEP, drawInterval, moveInterval, resizeInterval, overlaps } from './scheduling.ts';
import { meetingAtSlot } from './class-times.ts';
import { cycleStyle } from './cycle-style.ts';
type Slot = {
    day: number;
    room_id: string;
    start: number;
    end: number;
    room_ids?: string[];
    modality?: 'Presencial' | 'Virtual';
};
type Mode = 'move' | 'start' | 'end' | 'create';
type Gesture = {
    sourceRoom: string;
    mode: Mode;
    meeting?: Meeting;
    pointerId: number;
    x: number;
    y: number;
    scrollY: number;
    scrollX: number;
    anchor: number;
    active: boolean;
    slot: Slot;
    inside: boolean;
};
type Preview = Slot & {
    id?: string;
    mode: Mode;
    conflict?: string;
};
export default function Schedule({ handMode, onHandModeChange, density, career = '', state, rooms, meetings, day, onEdit, onCreate, onMove, onError, disabled }: {
    handMode: boolean;
    onHandModeChange: (active: boolean) => void;
    density: 'compact' | 'detail' | 'day';
    career?: string;
    state: State;
    rooms: Room[];
    meetings: Meeting[];
    day: number;
    onEdit: (meeting: Meeting) => void;
    onCreate: (slot: Slot) => void;
    onMove: (meeting: Meeting, slot: Slot) => Promise<void>;
    onError: (message: string) => void;
    disabled: boolean;
}) {
    const root = useRef<HTMLDivElement>(null), header = useRef<HTMLDivElement>(null), headTrack = useRef<HTMLDivElement>(null), rail = useRef<HTMLDivElement>(null);
    const lanes = useRef(new Map<string, HTMLDivElement>()), gesture = useRef<Gesture | null>(null);
    const pan = useRef<{
        id: number;
        x: number;
        y: number;
        left: number;
        top: number;
    } | null>(null);
    const [panning, setPanning] = useState(false);
    const [zoom, setZoom] = useState(() => { try {
        const n = Number(localStorage.getItem('salonera-camera-zoom'));
        return n >= 20 && n <= 250 ? n : 100;
    }
    catch {
        return 100;
    } });
    const zoomAnchor = useRef<{
        x: number;
        y: number;
        column: number;
        minute: number;
    } | null>(null);
    const [preview, setPreview] = useState<Preview>(), [saving, setSaving] = useState(false), [inspected, setInspected] = useState<{
        start: number;
        end: number;
    }>();
    const [viewport, setViewport] = useState({ width: 1000, height: window.innerHeight });
    useEffect(() => { const node = root.current; if (!node)
        return; const resize = () => setViewport({ width: node.clientWidth, height: window.innerHeight }); const observer = new ResizeObserver(resize); observer.observe(node); window.addEventListener('resize', resize); resize(); return () => { observer.disconnect(); window.removeEventListener('resize', resize); }; }, []);
    const baseHalfHour = density === 'detail' ? 40 : 28;
    const baseRoomWidth = Math.max(density === 'detail' ? 210 : 148, (viewport.width - 68) / Math.max(1, rooms.length));
    const fit = Math.min((viewport.width - 68) / (Math.max(1, rooms.length) * baseRoomWidth), Math.max(240, viewport.height - 160) / (30 * baseHalfHour));
    const minimumZoom = Math.max(54 / baseRoomWidth * 100, Math.min(100, fit * 100)), effectiveZoom = Math.max(minimumZoom, zoom);
    const halfHour = Math.max(12, baseHalfHour * effectiveZoom / 100), pixelsPerMinute = halfHour / STEP, roomWidth = Math.max(54, baseRoomWidth * effectiveZoom / 100), tableWidth = 68 + rooms.length * roomWidth;
    const overview = roomWidth < 100 || halfHour < 14;
    useEffect(() => { if (zoom < minimumZoom)
        setZoom(minimumZoom); }, [minimumZoom, zoom]);
    const busy = disabled || saving;
    const previousConflicts = useMemo(() => findConflicts(state), [state]);
    const subjectFor = (meeting: Meeting) => state.subjects.find(s => s.id === state.commissions.find(c => c.id === meeting.commission_id)?.subject_id)!;
    function syncHorizontal() {
        const node = root.current;
        if (!node)
            return;
        if (headTrack.current)
            headTrack.current.style.transform = `translateX(${-node.scrollLeft}px)`;
        if (rail.current && Math.abs(rail.current.scrollLeft - node.scrollLeft) > 1)
            rail.current.scrollLeft = node.scrollLeft;
    }
    function bounds() { const r = root.current!.getBoundingClientRect(), h = header.current!.getBoundingClientRect(); return { left: r.left + 68, right: r.right, top: Math.max(lanes.current.values().next().value?.getBoundingClientRect().top ?? r.top, h.bottom), bottom: Math.min(r.bottom - 16, window.innerHeight - 18) }; }
    function conflict(slot: Slot, id?: string) {
        const unavailable = roomProblem(state, slot);
        if (unavailable)
            return unavailable;
        const other = state.meetings.find(m => m.id !== id && m.day === slot.day && (m.room_ids ?? [m.room_id]).some(r => (slot.room_ids ?? [slot.room_id]).includes(r!)) && overlaps(m, slot));
        if (other)
            return `Coincide con ${subjectFor(other).name} (${time(other.start)}–${time(other.end)}).`;
        if (id) {
            const original = state.meetings.find(m => m.id === id)!;
            if (slot.room_ids && slot.room_ids.length < (original.room_ids ?? [original.room_id]).length)
                return 'Ese salón ya forma parte de la clase.';
            const next = findConflicts({ ...state, meetings: state.meetings.map(m => m.id === id ? meetingAtSlot(m, slot) : m) }).find(c => !previousConflicts.some(p => p.key === c.key));
            if (next)
                return next.message;
        }
    }
    function newSlot(roomId: string, start: number): Slot { const next = state.rooms.find(r => r.id === roomId)?.restrictions.filter(r => r.day === day && r.start > start).sort((a, b) => a.start - b.start)[0]; return { day, room_id: roomId, start, end: Math.min(DAY_END, start + 60, next?.start ?? DAY_END) }; }
    function begin(event: ReactPointerEvent, mode: Mode, roomId: string, meeting?: Meeting) {
        if (busy || handMode || event.button !== 0 || !root.current)
            return;
        event.preventDefault();
        event.stopPropagation();
        const lane = lanes.current.get(roomId);
        if (!lane)
            return;
        const anchor = DAY_START + (event.clientY - lane.getBoundingClientRect().top) / pixelsPerMinute;
        const start = Math.max(DAY_START, Math.min(DAY_END - STEP, Math.floor(anchor / STEP) * STEP));
        const slot = meeting ? { day, room_id: roomId, room_ids: meeting.room_ids, start: meeting.start, end: meeting.end } : newSlot(roomId, start);
        gesture.current = { sourceRoom: roomId, mode, meeting, pointerId: event.pointerId, x: event.clientX, y: event.clientY, scrollY: window.scrollY, scrollX: root.current.scrollLeft, anchor, active: false, slot, inside: true };
        root.current.setPointerCapture(event.pointerId);
        if (mode === 'create')
            setPreview({ ...slot, mode, conflict: conflict(slot) });
    }
    function update(clientX: number, clientY: number) {
        const g = gesture.current, container = root.current;
        if (!g || !container)
            return;
        if (Math.hypot(clientX - g.x, clientY - g.y) > 5 || Math.abs(window.scrollY - g.scrollY) > 2 || Math.abs(container.scrollLeft - g.scrollX) > 2)
            g.active = true;
        if (!g.active)
            return;
        const visible = bounds();
        const lane = [...lanes.current.entries()].find(([, node]) => { const r = node.getBoundingClientRect(); return clientX >= r.left && clientX < r.right; });
        g.inside = Boolean(lane) && clientY >= visible.top && clientY <= visible.bottom && clientX >= visible.left && clientX <= visible.right;
        const sourceLane = lanes.current.get(g.sourceRoom);
        if (!sourceLane)
            return;
        const cursorTime = DAY_START + (clientY - sourceLane.getBoundingClientRect().top) / pixelsPerMinute;
        const delta = cursorTime - g.anchor;
        if (g.mode === 'create') {
            const interval = drawInterval(g.anchor, g.anchor + delta);
            g.slot = { day, room_id: lane?.[0] ?? g.slot.room_id, ...interval };
        }
        else if (g.meeting) {
            const m = g.meeting;
            const interval = g.mode === 'move' ? moveInterval(m.start, m.end, delta) : resizeInterval(m.start, m.end, (g.mode === 'start' ? m.start : m.end) + delta, g.mode);
            const target = g.mode === 'move' ? (lane?.[0] ?? g.sourceRoom) : g.sourceRoom;
            g.slot = { day, room_id: target, room_ids: [...new Set(m.room_ids.map(id => id === g.sourceRoom ? target : id))], ...interval };
        }
        setPreview({ ...g.slot, id: g.meeting?.id, mode: g.mode, conflict: g.inside ? conflict(g.slot, g.meeting?.id) : 'Soltá dentro de la grilla para confirmar.' });
    }
    const updateRef = useRef(update);
    updateRef.current = update;
    const pointer = useRef({ x: 0, y: 0 });
    useLayoutEffect(() => {
        const node = root.current, anchor = zoomAnchor.current, first = lanes.current.values().next().value;
        if (!node)
            return;
        if (anchor && first) {
            node.scrollLeft = anchor.column * roomWidth - (anchor.x - node.getBoundingClientRect().left - 68);
            window.scrollBy(0, first.getBoundingClientRect().top + (anchor.minute - DAY_START) * pixelsPerMinute - anchor.y);
            zoomAnchor.current = null;
        }
        syncHorizontal();
        const g = gesture.current;
        if (g?.meeting) {
            const lane = lanes.current.get(g.sourceRoom);
            if (lane) {
                const m = g.meeting, delta = g.mode === 'end' ? g.slot.end - m.end : g.slot.start - m.start;
                g.anchor = DAY_START + (pointer.current.y - lane.getBoundingClientRect().top) / pixelsPerMinute - delta;
            }
        }
        if (g?.active)
            updateRef.current(pointer.current.x, pointer.current.y);
    }, [pixelsPerMinute, roomWidth, rooms.length]);
    const wheelRef = useRef((event: WheelEvent) => { });
    wheelRef.current = event => {
        const node = root.current;
        if (!node || event.ctrlKey || event.metaKey || pan.current)
            return;
        const amount = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? window.innerHeight : 1);
        if (event.altKey && amount) {
            event.preventDefault();
            const first = lanes.current.values().next().value;
            if (!first)
                return;
            const next = Math.max(minimumZoom, Math.min(250, effectiveZoom * Math.exp(-Math.max(-120, Math.min(120, amount)) * .0025)));
            if (Math.abs(next - effectiveZoom) < .001)
                return;
            pointer.current = { x: event.clientX, y: event.clientY };
            zoomAnchor.current = { x: event.clientX, y: event.clientY, column: (node.scrollLeft + event.clientX - node.getBoundingClientRect().left - 68) / roomWidth, minute: DAY_START + (event.clientY - first.getBoundingClientRect().top) / pixelsPerMinute };
            setZoom(next);
            try {
                localStorage.setItem('salonera-camera-zoom', String(next));
            }
            catch { }
        }
        else if (event.shiftKey && (amount || event.deltaX)) {
            event.preventDefault();
            node.scrollLeft += amount || event.deltaX;
            syncHorizontal();
        }
    };
    useEffect(() => { const node = root.current; if (!node)
        return; const handler = (e: WheelEvent) => wheelRef.current(e); node.addEventListener('wheel', handler, { passive: false }); return () => node.removeEventListener('wheel', handler); }, []);
    useEffect(() => {
        const down = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                if (gesture.current || pan.current || handMode) {
                    e.preventDefault();
                    cancelInteraction();
                    onHandModeChange(false);
                }
                return;
            }
            if (e.code !== 'KeyH' || e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.isComposing || gesture.current || pan.current || document.querySelector('[aria-modal="true"],dialog[open]') || (e.target as HTMLElement).closest('input,textarea,select,[contenteditable="true"]'))
                return;
            e.preventDefault();
            onHandModeChange(!handMode);
        };
        const scroll = () => { if (gesture.current?.active)
            updateRef.current(pointer.current.x, pointer.current.y);
        else if (!gesture.current)
            setInspected(undefined); };
        document.addEventListener('keydown', down);
        window.addEventListener('blur', cancelInteraction);
        window.addEventListener('scroll', scroll, { passive: true });
        return () => { document.removeEventListener('keydown', down); window.removeEventListener('blur', cancelInteraction); window.removeEventListener('scroll', scroll); };
    }, [handMode, onHandModeChange]);
    function cancelInteraction() {
        const id = pan.current?.id ?? gesture.current?.pointerId;
        pan.current = null;
        gesture.current = null;
        setPanning(false);
        setPreview(undefined);
        setInspected(undefined);
        if (id !== undefined && root.current?.hasPointerCapture(id))
            root.current.releasePointerCapture(id);
    }
    useEffect(() => { cancelInteraction(); }, [day, handMode]);
    function beginPan(event: ReactPointerEvent) {
        const node = root.current;
        if (!node || gesture.current || !(event.button === 1 || event.button === 0 && handMode))
            return;
        event.preventDefault();
        event.stopPropagation();
        pan.current = { id: event.pointerId, x: event.clientX, y: event.clientY, left: node.scrollLeft, top: window.scrollY };
        setPanning(true);
        setInspected(undefined);
        node.setPointerCapture(event.pointerId);
    }
    useEffect(() => {
        if (!preview)
            return;
        let frame = 0;
        const tick = () => {
            const container = root.current, g = gesture.current;
            if (container && g?.active) {
                const r = bounds(), p = pointer.current;
                const dy = p.y < r.top + 48 ? -9 : p.y > r.bottom - 38 ? 9 : 0, dx = p.x < r.left + 35 ? -9 : p.x > r.right - 35 ? 9 : 0;
                const oldY = window.scrollY, oldX = container.scrollLeft;
                if (dy)
                    window.scrollBy(0, dy);
                if (dx)
                    container.scrollLeft += dx;
                if (oldY !== window.scrollY || oldX !== container.scrollLeft) {
                    syncHorizontal();
                    updateRef.current(p.x, p.y);
                }
            }
            frame = requestAnimationFrame(tick);
        };
        frame = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(frame);
    }, [Boolean(preview)]);
    async function finish(event: ReactPointerEvent) {
        if (pan.current?.id === event.pointerId) {
            event.preventDefault();
            pan.current = null;
            setPanning(false);
            if (root.current?.hasPointerCapture(event.pointerId))
                root.current.releasePointerCapture(event.pointerId);
            return;
        }
        const g = gesture.current;
        if (!g || event.pointerId !== g.pointerId)
            return;
        update(event.clientX, event.clientY);
        gesture.current = null;
        if (root.current?.hasPointerCapture(event.pointerId))
            root.current.releasePointerCapture(event.pointerId);
        if (!g.active) {
            setPreview(undefined);
            if (g.meeting)
                onEdit(g.meeting);
            else {
                const error = conflict(g.slot);
                if (error)
                    onError(error);
                else
                    onCreate(g.slot);
            }
            return;
        }
        const error = conflict(g.slot, g.meeting?.id);
        if (!g.inside || error) {
            setPreview(undefined);
            if (error)
                onError(`No se guardó el cambio: ${error}`);
            return;
        }
        if (g.mode === 'create') {
            setPreview(undefined);
            onCreate(g.slot);
            return;
        }
        const original = g.meeting!;
        if (g.sourceRoom === g.slot.room_id && original.start === g.slot.start && original.end === g.slot.end) {
            setPreview(undefined);
            return;
        }
        setSaving(true);
        try {
            await onMove(original, g.slot);
        }
        finally {
            setSaving(false);
            setPreview(undefined);
        }
    }
    const activeRange = preview ?? inspected;
    return <div style={{ '--half-hour': `${halfHour}px` } as CSSProperties} className={`schedule-interaction page-schedule ${density} ${overview ? 'overview' : ''} ${halfHour < 18 ? 'tight-hours' : ''}  ${roomWidth < 115 ? 'narrow-rooms' : ''} ${preview ? 'interacting' : ''} ${handMode ? 'hand-mode' : ''} ${panning ? 'panning' : ''}`}>
    {preview && <div className={`drag-feedback ${preview.conflict ? 'invalid' : ''}`} role="status">{saving ? 'Guardando…' : `${time(preview.start)}–${time(preview.end)} · Salón ${state.rooms.find(r => r.id === preview.room_id)?.name}`}{preview.conflict && <span>{preview.conflict}</span>}</div>}
    <div ref={header} className="schedule-head"><div className="time-corner" title={DAYS[day]}><strong>{DAYS[day].slice(0, 3)}</strong><span>Hora</span></div><div className="schedule-head-clip"><div ref={headTrack} className="schedule-head-track" style={{ width: rooms.length * roomWidth }}>{rooms.map(room => { const short = roomWidth < 115 ? room.name.replace(/Sala de Informática/i, '409').replace(/Sala (?:de )?Redacción/i, 'Red.').replace(/Sala de Mezclas/i, 'Mez.').replace(/Sala de Video/i, 'Video').replace(/Lab\. de restauración/i, 'Rest.') : room.name; return <div key={room.id} className="room-heading" style={{ width: roomWidth }} title={`${room.name} · Piso ${room.floor} · ${room.capacity} lugares${room.notes ? ' · ' + room.notes : ''}`}><strong>{short}</strong><span className="room-capacity" aria-label={`Capacidad: ${room.capacity} lugares`}>{room.capacity}</span></div>; })}</div></div></div>
    <div ref={root} className="schedule-scroll" onScroll={syncHorizontal} onAuxClick={e => { if (e.button === 1)
        e.preventDefault(); }} tabIndex={0} aria-label={`Salonera del ${['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'][day]}, de 08:00 a 23:00`} onPointerDownCapture={beginPan} onPointerMove={e => { pointer.current = { x: e.clientX, y: e.clientY }; const p = pan.current; if (p && root.current) {
        root.current.scrollLeft = p.left - (e.clientX - p.x);
        window.scrollTo(0, p.top - (e.clientY - p.y));
        syncHorizontal();
    }
    else
        update(e.clientX, e.clientY); }} onPointerUp={finish} onPointerLeave={() => { if (!gesture.current)
        setInspected(undefined); }} onPointerCancel={cancelInteraction}>
      <div className="timetable" style={{ gridTemplateColumns: `68px repeat(${rooms.length}, ${roomWidth}px)`, width: tableWidth, gridTemplateRows: `${(DAY_END - DAY_START) * pixelsPerMinute}px` }}>
        <div className="time-ruler">{Array.from({ length: 31 }, (_, i) => <span key={i} className={`${i % 2 ? 'half-hour' : 'whole-hour'} ${activeRange?.start === DAY_START + i * STEP ? 'range-start' : ''} ${activeRange?.end === DAY_START + i * STEP ? 'range-end' : ''}`} style={{ top: i * halfHour }}>{time(DAY_START + i * STEP)}</span>)}</div>
        {rooms.map(room => <div ref={node => { if (node)
            lanes.current.set(room.id, node);
        else
            lanes.current.delete(room.id); }} key={room.id} className="room-lane" aria-label={`Salón ${room.name}`}>
          {Array.from({ length: 30 }, (_, i) => <button key={i} disabled={busy || Boolean(roomProblem(state, { day, room_id: room.id, start: DAY_START + i * STEP, end: DAY_START + (i + 1) * STEP }))} className="empty-slot" onPointerEnter={() => { if (!handMode && !pan.current && !gesture.current)
            setInspected({ start: DAY_START + i * STEP, end: DAY_START + (i + 1) * STEP }); }} onFocus={() => setInspected({ start: DAY_START + i * STEP, end: DAY_START + (i + 1) * STEP })} onBlur={() => { if (!gesture.current)
            setInspected(undefined); }} style={{ top: i * halfHour, height: halfHour }} aria-label={`Reservar ${time(DAY_START + i * STEP)} en salón ${room.name}`} title="Hacé clic o arrastrá para reservar" onPointerDown={e => begin(e, 'create', room.id)} onClick={e => { if (e.detail === 0 && !handMode) {
            const slot = newSlot(room.id, DAY_START + i * STEP), error = conflict(slot);
            if (error)
                onError(error);
            else
                onCreate(slot);
        } }}><span>{time(DAY_START + i * STEP)}–{time(DAY_START + (i + 1) * STEP)}</span></button>)}
          {(room.active ? room.restrictions.filter(r => r.day === day) : [{ start: DAY_START, end: DAY_END, notes: room.notes || 'Salón no habilitado' }]).map((r, i) => <div key={`blocked-${i}`} className="room-blocked" style={{ top: (r.start - DAY_START) * pixelsPerMinute, height: (r.end - r.start) * pixelsPerMinute }} aria-label={`Salón ${room.name} bloqueado ${time(r.start)}–${time(r.end)}`} title={`${time(r.start)}–${time(r.end)} · ${r.notes}`}><strong>Bloqueado</strong><span className="blocked-time"><time>{time(r.start)}</time><span>–</span><time>{time(r.end)}</time></span><span className="blocked-note">{r.notes}</span></div>)}
          {meetings.filter(m => m.room_ids.includes(room.id)).map(m => {
                const subject = subjectFor(m), commission = state.commissions.find(c => c.id === m.commission_id)!;
                const height = (m.end - m.start) * pixelsPerMinute, nameLines = overview ? Math.max(0, Math.min(2, Math.floor((height - 22) / 13))) : Math.max(1, Math.min(8, Math.floor((height - 40) / 14)));
                return <button key={m.id} disabled={busy} className={`class-block ${cycleStyle(subject, career).className} ${(m.end - m.start) * pixelsPerMinute < 62 ? 'compact' : ''} ${(m.end - m.start) * pixelsPerMinute < 30 ? 'tiny-class' : ''} ${overview && nameLines > 0 ? 'has-name' : ''} ${preview?.id === m.id ? 'drag-original' : ''}`} style={{ top: (m.start - DAY_START) * pixelsPerMinute, height: (m.end - m.start) * pixelsPerMinute }} onPointerEnter={() => { if (!handMode && !pan.current && !gesture.current)
                    setInspected({ start: m.start, end: m.end }); }} onFocus={() => setInspected({ start: m.start, end: m.end })} onBlur={() => { if (!gesture.current)
                    setInspected(undefined); }} onPointerDown={e => begin(e, 'move', room.id, m)} onClick={e => { if (e.detail === 0 && !handMode)
                    onEdit(m); }} aria-label={`${subject.name}, ${subject.code}, ${time(m.start)} a ${time(m.end)}, salón ${room.name}`} title={`${subject.name} (${subject.code}) · ${cycleStyle(subject, career).label} · ${commission.name} · ${time(m.start)}–${time(m.end)}. Arrastrá para mover; usá los bordes para cambiar la duración.`}>
              <span className="resize-handle start" aria-hidden="true" title="Arrastrar para cambiar el inicio" onPointerDown={e => begin(e, 'start', room.id, m)}/>
              <span className="block-top"><span className="block-code" style={{ fontSize: overview ? Math.max(8, Math.min((m.end - m.start) * pixelsPerMinute < 30 ? 9 : 10, (roomWidth - 18) / (Math.max(1, subject.code.length) * .62))) : undefined }}>{subject.code}</span><span className="block-time">{time(m.start)}–{time(m.end)}</span></span>
              <strong style={{ WebkitLineClamp: Math.max(1, nameLines) }}>{subject.name}</strong><span className="block-commission">{commission.name}</span>
              <span className="resize-handle end" aria-hidden="true" title="Arrastrar para cambiar la finalización" onPointerDown={e => begin(e, 'end', room.id, m)}/>
            </button>;
            })}
          {preview?.room_id === room.id && <div className={`schedule-ghost ${preview.conflict ? 'invalid' : ''}`} style={{ top: (preview.start - DAY_START) * pixelsPerMinute, height: (preview.end - preview.start) * pixelsPerMinute }}><strong>{time(preview.start)}–{time(preview.end)}</strong><span>{preview.id && state.meetings.some(m => m.id === preview.id) ? subjectFor(state.meetings.find(m => m.id === preview.id)!).name : 'Nueva clase'}</span></div>}
        </div>)}
        {activeRange && <div className="grid-time-guide" aria-hidden="true" style={{ top: (activeRange.start - DAY_START) * pixelsPerMinute, height: (activeRange.end - activeRange.start) * pixelsPerMinute }}/>}
      </div>
    </div>
    {tableWidth > viewport.width + 1 && <div className="schedule-panbar" ref={rail} tabIndex={0} aria-label="Desplazar salones horizontalmente" onScroll={() => { if (root.current && rail.current) {
        root.current.scrollLeft = rail.current.scrollLeft;
        syncHorizontal();
    } }}><div style={{ width: tableWidth }}/></div>}
  </div>;
}
