import type { Meeting } from './types.ts';
export type ClockTimes = Pick<Meeting, 'start' | 'end' | 'actual_start' | 'actual_end'>;
export function reservationBounds(start: number, end: number) { return { start: Math.floor(start / 30) * 30, end: Math.ceil(end / 30) * 30 }; }
export function actualTimes(m: Pick<Meeting, 'start' | 'end' | 'actual_start' | 'actual_end'>) { return { start: m.actual_start ?? m.start, end: m.actual_end ?? m.end }; }
export function editedActualTimes(before: ClockTimes | undefined, next: ClockTimes) {
    if (!before)
        return actualTimes(next);
    if (next.actual_start !== before.actual_start || next.actual_end !== before.actual_end)
        return actualTimes(next);
    const actual = actualTimes(before), delta = next.start - before.start;
    if (next.end - before.end === delta)
        return { start: actual.start + delta, end: actual.end + delta };
    return { start: next.start !== before.start ? next.start : actual.start, end: next.end !== before.end ? next.end : actual.end };
}
export function meetingAtSlot(meeting: Meeting, slot: Partial<Meeting>): Meeting {
    const next = { ...meeting, ...slot }, actual = editedActualTimes(meeting, next);
    return { ...next, actual_start: actual.start, actual_end: actual.end };
}
