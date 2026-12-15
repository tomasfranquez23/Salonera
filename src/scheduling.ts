export const DAY_START = 480;
export const DAY_END = 1380;
export const STEP = 30;
export const PIXELS_PER_MINUTE = 76 / 60;
export const TIME_OPTIONS = Array.from({ length: 31 }, (_, i) => DAY_START + i * STEP);
export function onGrid(value: number) { return Number.isInteger(value) && value % STEP === 0; }
export function snap(value: number) { return Math.round(value / STEP) * STEP; }
export function shiftStart(start: number, end: number, next: number) {
    return { start: next, end: next + (end - start) };
}
export function moveInterval(start: number, end: number, delta: number) {
    const duration = end - start;
    const next = Math.max(DAY_START, Math.min(DAY_END - duration, snap(start + delta)));
    return shiftStart(start, end, next);
}
export function resizeInterval(start: number, end: number, value: number, edge: 'start' | 'end') {
    return edge === 'start'
        ? { start: Math.max(DAY_START, Math.min(end - STEP, snap(value))), end }
        : { start, end: Math.min(DAY_END, Math.max(start + STEP, snap(value))) };
}
export function drawInterval(anchor: number, current: number) {
    const start = Math.max(DAY_START, Math.min(DAY_END - STEP, Math.floor(Math.min(anchor, current) / STEP) * STEP));
    const end = Math.min(DAY_END, Math.max(start + STEP, Math.ceil(Math.max(anchor, current) / STEP) * STEP));
    return { start, end };
}
export function overlaps(a: {
    start: number;
    end: number;
}, b: {
    start: number;
    end: number;
}) {
    return a.start < b.end && b.start < a.end;
}
