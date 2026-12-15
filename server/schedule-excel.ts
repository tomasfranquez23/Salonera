import ExcelJS from 'exceljs';
import type { PublicSchedule } from './student-files.ts';
import { validatePublicSchedule } from './student-files.ts';
import { semesterLabel } from '../src/labels.ts';
export async function scheduleExcel(schedule: PublicSchedule) {
    validatePublicSchedule(schedule);
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'FIC · Udelar';
    workbook.created = new Date();
    for (const career of schedule.careers) {
        const sheet = workbook.addWorksheet(career.name, { views: [{ state: 'frozen', ySplit: 4 }], pageSetup: { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: '1:4' } });
        const headings = ['Código', 'Materia', 'Ciclo', 'Semestre en carrera', 'Grupo / turno', 'Día', 'Inicio de clase', 'Fin de clase', 'Reserva desde', 'Reserva hasta', 'Salones / modalidad', 'Enlace virtual', 'Estado de dictado', 'Motivo público'];
        sheet.columns = [14, 57, 22, 18, 22, 15, 18, 18, 18, 18, 40, 48, 26, 60].map(width => ({ width }));
        sheet.mergeCells('A1:N1');
        sheet.getCell('A1').value = `Horarios FIC · ${semesterLabel({ year: schedule.year, kind: schedule.kind as 'Par' | 'Impar' })} · ${career.name}`;
        sheet.getCell('A1').font = { size: 16, bold: true, color: { argb: 'FF214C3D' } };
        sheet.getRow(1).height = 32;
        sheet.mergeCells('A2:N2');
        sheet.getCell('A2').value = `${schedule.draft ? 'Trabajo actual, pendiente de aprobación' : 'Versión definitiva'} · Copia de consulta. No reemplaza el respaldo completo de la aplicación.`;
        sheet.getRow(2).height = 26;
        sheet.getRow(4).values = headings;
        sheet.getRow(4).height = 32;
        sheet.getRow(4).eachCell(cell => { cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF214C3D' } }; cell.font = { bold: true, color: { argb: 'FFFFFFFF' } }; cell.alignment = { vertical: 'middle', wrapText: true }; });
        for (const r of career.rows) {
            const row = sheet.addRow([r.code, r.name, r.cycle, r.curricular_semester ?? '', r.group, r.day, r.start, r.end, r.reservation_start ?? r.start, r.reservation_end ?? r.end, r.rooms, r.url ?? '', r.status ?? 'Se dicta', r.reason ?? '']);
            row.height = Math.min(409, Math.max(38, ...[r.name.length / 54, r.rooms.length / 37, (r.reason ?? '').length / 57, (r.url ?? '').length / 45].map(n => Math.ceil(n) * 15 + 8)));
            row.eachCell({ includeEmpty: true }, cell => { cell.font = { size: 11, color: { argb: 'FF233D34' } }; cell.alignment = { vertical: 'top', wrapText: true }; if (row.number % 2)
                cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF0F5F1' } }; });
        }
        sheet.autoFilter = { from: 'A4', to: `N${Math.max(4, sheet.rowCount)}` };
    }
    return Buffer.from(await workbook.xlsx.writeBuffer());
}
