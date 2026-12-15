import { PDFDocument, StandardFonts, rgb, PDFString } from 'pdf-lib';
import { DAYS, time } from '../src/types.ts';
import type { State } from '../src/types.ts';
import type { ImportPlan } from '../src/import-types.ts';
import { roomProblem } from '../src/conflicts.ts';
import { publicClassUrl } from '../src/locations.ts';
import { teachingState, notTaughtCode, subjectStatus, inactiveStatus, statusLabel } from '../src/teaching.ts';
import { actualTimes } from '../src/class-times.ts';
export interface PublicRow {
    code: string;
    name: string;
    cycle: string;
    group: string;
    day: string;
    start: string;
    end: string;
    rooms: string;
    url?: string;
    reservation_start?: string;
    reservation_end?: string;
    status?: string;
    reason?: string;
    curricular_semester?: number | null;
}
export interface PublicSchedule {
    year: number;
    kind: string;
    draft: boolean;
    careers: {
        id: string;
        name: string;
        rows: PublicRow[];
    }[];
}
const safe = (value: string) => String(value).replace(/[\u0000-\u001f]/g, ' ').replace(/[‐‑–—]/g, '-').replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/[^\x20-\x7e\u00a0-\u00ff]/g, '');
const rank = (cycle: string) => ({ Inicial: 0, Intermedio: 1, Profundización: 1, Graduación: 2 }[cycle] ?? 3);
const publicOrder = (a: PublicRow, b: PublicRow) => rank(a.cycle) - rank(b.cycle) || a.cycle.localeCompare(b.cycle, 'es') || a.name.localeCompare(b.name, 'es') || a.group.localeCompare(b.group, 'es') || DAYS.indexOf(a.day) - DAYS.indexOf(b.day) || a.start.localeCompare(b.start);
export function publicSchedule(state: State, careerId?: string): PublicSchedule {
    const original = state;
    state = teachingState(state);
    const semester = state.semesters.find(s => s.id === state.active_semester);
    if (!semester)
        throw new Error('Seleccioná una distribución.');
    return { year: semester.year, kind: semester.kind, draft: true, careers: state.careers.filter(c => !careerId || c.id === careerId).map(c => ({ id: c.id, name: c.name, rows: state.meetings.flatMap(m => {
                const group = state.commissions.find(g => g.id === m.commission_id)!, subject = state.subjects.find(s => s.id === group.subject_id)!;
                if (!subject.career_ids.includes(c.id))
                    return [];
                const actual = actualTimes(m);
                return [{ code: subject.code, name: subject.name, cycle: subject.career_cycles?.[c.id] ?? subject.cycle, group: group.name, day: DAYS[m.day], start: time(actual.start), end: time(actual.end), reservation_start: time(m.start), reservation_end: time(m.end), status: 'Se dicta', curricular_semester: subject.career_semesters?.[c.id] ?? null, rooms: m.modality === 'Virtual' ? 'Virtual' : m.modality === 'Externo' ? `${m.external_location} (espacio externo)` : m.room_ids.map(id => state.rooms.find(r => r.id === id)?.name ?? 'Por confirmar').join(', '), url: m.modality === 'Virtual' ? publicClassUrl(m.virtual_url) : '' }];
            }).concat(original.subjects.filter(s => s.career_ids.includes(c.id)).flatMap(s => {
                const st = subjectStatus(original, s.academic_id), hasClasses = state.meetings.some(m => state.commissions.some(g => g.id === m.commission_id && g.subject_id === s.id));
                if (!inactiveStatus(st) && hasClasses)
                    return [];
                const label = inactiveStatus(st) ? statusLabel(st) : 'Horario a confirmar', reason = inactiveStatus(st) ? st?.reason ?? '' : '';
                return [{ code: s.code, name: s.name, cycle: s.career_cycles?.[c.id] ?? s.cycle, group: '', day: '', start: '', end: '', reservation_start: '', reservation_end: '', status: label, curricular_semester: s.career_semesters?.[c.id] ?? null, rooms: `${label}${reason ? ' · ' + reason : ''}`, url: '' }];
            })).concat((original.expected_courses ?? []).filter(e => e.career_ids.includes(c.id)).map(e => { const st = subjectStatus(original, e.academic_id), label = inactiveStatus(st) ? statusLabel(st) : 'Datos de cursado a confirmar', reason = inactiveStatus(st) ? st?.reason ?? '' : ''; return { code: e.code, name: e.name, cycle: e.career_cycles[c.id] ?? '', group: '', day: '', start: '', end: '', reservation_start: '', reservation_end: '', status: label, curricular_semester: e.career_semesters[c.id] ?? null, rooms: label + (reason ? ' · ' + reason : ''), url: '' }; })).sort(publicOrder) })) };
}
export function proposalSchedule(plan: ImportPlan, state: State, careerId?: string): PublicSchedule {
    return { year: plan.year, kind: plan.kind, draft: true, careers: state.careers.filter(c => !careerId || c.id === careerId).map(c => ({ id: c.id, name: c.name, rows: plan.lessons.filter(l => l.selected && !l.excluded_reason && !notTaughtCode(state.subject_statuses, l.code) && c.id in l.career_kinds).map(l => ({ code: l.code, name: l.name, cycle: l.career_cycles[c.id] || 'Por confirmar', group: l.group, day: l.day === null ? 'Por confirmar' : DAYS[l.day], start: l.start === null ? 'Por confirmar' : time(l.start), end: l.end === null ? '' : time(l.end), rooms: l.modality === 'Virtual' ? 'Virtual' : l.modality === 'Externo' ? `${l.external_location} (espacio externo)` : l.room_ids.length && !roomProblem(state, { ...l, room_id: l.room_ids[0], day: l.day ?? 0, start: l.start ?? 480, end: l.end ?? 510 }) ? l.room_ids.map(id => state.rooms.find(r => r.id === id)?.name ?? 'Por confirmar').join(', ') : 'Por confirmar', url: l.modality === 'Virtual' ? publicClassUrl(l.virtual_url) : '' })).sort(publicOrder) })) };
}
export function validatePublicSchedule(value: PublicSchedule) {
    const invalid = () => new Error('El archivo de horarios contiene datos inválidos.');
    if (!value || !Number.isSafeInteger(value.year) || value.year < 2000 || value.year > 2200 || !['Par', 'Impar'].includes(value.kind) || typeof value.draft !== 'boolean' || !Array.isArray(value.careers))
        throw invalid();
    for (const career of value.careers) {
        if (!career || typeof career.id !== 'string' || typeof career.name !== 'string' || !career.name.trim() || !Array.isArray(career.rows))
            throw invalid();
        for (const row of career.rows) {
            if (!row || ['code', 'name', 'cycle', 'group', 'day', 'start', 'end', 'rooms'].some(key => typeof row[key as keyof PublicRow] !== 'string'))
                throw invalid();
            if (['status', 'reason', 'reservation_start', 'reservation_end', 'url'].some(key => row[key as keyof PublicRow] !== undefined && typeof row[key as keyof PublicRow] !== 'string'))
                throw invalid();
            if (row.url && !publicClassUrl(row.url))
                throw invalid();
            if (row.curricular_semester !== undefined && row.curricular_semester !== null && (!Number.isSafeInteger(row.curricular_semester) || row.curricular_semester < 1 || row.curricular_semester > 8))
                throw invalid();
        }
    }
    if (!value.careers.length || !value.careers.some(c => c.rows.length))
        throw new Error('Todavía no hay clases para exportar.');
    return value;
}
export async function schedulePdf(schedule: PublicSchedule) {
    validatePublicSchedule(schedule);
    const pdf = await PDFDocument.create(), font = await pdf.embedFont(StandardFonts.Helvetica), bold = await pdf.embedFont(StandardFonts.HelveticaBold);
    pdf.setTitle(`Horarios FIC - ${schedule.kind} ${schedule.year}`);
    pdf.setAuthor('FIC - Udelar');
    pdf.setLanguage('es-UY');
    const widths = [54, 270, 83, 77, 66, 86, 138], margin = 34, pageW = 842, pageH = 595, lineHeight = 12;
    const wrap = (value: string, width: number, face = font) => { const lines: string[] = []; let current = ''; for (const word of safe(value).split(/\s+/)) {
        const next = current ? `${current} ${word}` : word;
        if (face.widthOfTextAtSize(next, 9) <= width - 12)
            current = next;
        else {
            if (current)
                lines.push(current);
            if (face.widthOfTextAtSize(word, 9) > width - 12) {
                let part = '';
                for (const char of word) {
                    if (face.widthOfTextAtSize(part + char, 9) > width - 12) {
                        lines.push(part);
                        part = '';
                    }
                    part += char;
                }
                current = part;
            }
            else
                current = word;
        }
    } if (current || !lines.length)
        lines.push(current); return lines; };
    for (const career of schedule.careers) {
        if (!career.rows.length)
            continue;
        let page = pdf.addPage([pageW, pageH]), y = pageH - 34;
        const header = () => {
            page.drawText('FIC / UDELAR', { x: margin, y, font: bold, size: 10, color: rgb(.15, .32, .27) });
            y -= 25;
            page.drawText(safe(career.name), { x: margin, y, font: bold, size: 20 });
            y -= 20;
            page.drawText(`${schedule.kind} ${schedule.year} - Horarios semanales${schedule.draft ? ' - BORRADOR PARA REVISION' : ''}`, { x: margin, y, font, size: 10, color: rgb(.35, .4, .37) });
            y -= 24;
            page.drawRectangle({ x: margin, y: y - 20, width: pageW - 2 * margin, height: 25, color: rgb(.9, .94, .91) });
            let x = margin;
            for (const [i, title] of ['Código', 'Materia', 'Ciclo', 'Grupo / turno', 'Día', 'Horario', 'Salones / modalidad'].entries()) {
                page.drawText(title, { x: x + 6, y: y - 11, font: bold, size: 9 });
                x += widths[i];
            }
            y -= 27;
        };
        header();
        const bodyTop = y;
        for (const row of career.rows) {
            const link = publicClassUrl(row.url);
            const cells = [row.code, row.name, row.cycle, row.group, row.day, `${row.start}${row.end ? ' - ' + row.end : ''}`, row.rooms + (link ? ' ' + link : '')].map((v, i) => wrap(v, widths[i], i === 1 ? bold : font));
            const lines = Math.max(...cells.map(c => c.length));
            let offset = 0;
            if (y - (lines * lineHeight + 14) < 38 && y < bodyTop) {
                page = pdf.addPage([pageW, pageH]);
                y = pageH - 34;
                header();
            }
            while (offset < lines) {
                const count = Math.min(lines - offset, Math.max(1, Math.floor((y - 38 - 14) / lineHeight))), height = count * lineHeight + 14;
                let x = margin;
                for (let i = 0; i < cells.length; i++) {
                    const chunk = cells[i].slice(offset, offset + count);
                    if (offset && i === 0 && !chunk.length)
                        chunk.push(safe(row.code));
                    for (let n = 0; n < chunk.length; n++)
                        page.drawText(chunk[n], { x: x + 6, y: y - 11 - n * lineHeight, font: i === 1 ? bold : font, size: 9 });
                    x += widths[i];
                }
                if (link) {
                    const left = margin + widths.slice(0, 6).reduce((a, b) => a + b, 0);
                    const annotation = pdf.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [left, y - height, left + widths[6], y], Border: [0, 0, 0], A: { Type: 'Action', S: 'URI', URI: PDFString.of(link) } });
                    page.node.addAnnot(pdf.context.register(annotation));
                }
                y -= height;
                page.drawLine({ start: { x: margin, y }, end: { x: pageW - margin, y }, thickness: .5, color: rgb(.84, .88, .85) });
                offset += count;
                if (offset < lines) {
                    page = pdf.addPage([pageW, pageH]);
                    y = pageH - 34;
                    header();
                }
            }
        }
    }
    const pages = pdf.getPages();
    for (let i = 0; i < pages.length; i++)
        pages[i].drawText(`${schedule.kind} ${schedule.year} | FIC - Udelar | ${i + 1} / ${pages.length}`, { x: margin, y: 18, font, size: 8, color: rgb(.45, .5, .46) });
    return Buffer.from(await pdf.save());
}
export function scheduleHtml(schedule: PublicSchedule) {
    validatePublicSchedule(schedule);
    const esc = (v: string) => v.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
    return `<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Horarios FIC ${schedule.kind} ${schedule.year}</title><style>body{font:16px system-ui,sans-serif;color:#203a31;margin:32px auto;max-width:1200px;padding:0 20px}h1{font-size:28px}h2{margin-top:40px}table{border-collapse:collapse;width:100%;font-size:14px}th,td{text-align:left;padding:12px;border-bottom:1px solid #d9e2dc;vertical-align:top}th{background:#e8f0ea}caption{text-align:left;margin:12px 0}.table{overflow:auto}@media print{body{margin:10px}thead{display:table-header-group}tr{break-inside:avoid}}</style><h1>Horarios FIC - ${schedule.kind} ${schedule.year}</h1>${schedule.draft ? '<p>Borrador para revisión. Los datos por confirmar todavía no constituyen un horario publicado.</p>' : ''}${schedule.careers.map(c => `<h2>${esc(c.name)}</h2><div class="table"><table><caption>Semana habitual de lunes a sábado</caption><thead><tr>${['Código', 'Materia', 'Ciclo', 'Grupo / turno', 'Día', 'Horario', 'Salones / modalidad'].map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${c.rows.map(r => `<tr>${[r.code, r.name, r.cycle, r.group, r.day, r.start + (r.end ? ' - ' + r.end : '')].map(v => `<td>${esc(v)}</td>`).join('')}<td>${esc(r.rooms)}${publicClassUrl(r.url) ? `<br><a href="${esc(publicClassUrl(r.url))}">${esc(publicClassUrl(r.url))}</a>` : ''}</td></tr>`).join('')}</tbody></table></div>`).join('')}</html>`;
}
