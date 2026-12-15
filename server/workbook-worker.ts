import ExcelJS from 'exceljs';
import { parentPort, workerData } from 'node:worker_threads';
import { createHash } from 'node:crypto';
import type { BookData, SheetData } from './planillas.ts';
try {
    const { name, buffer: input } = workerData, buffer = Buffer.from(input), workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer as any);
    if (workbook.worksheets.length > 32)
        throw new Error('Demasiadas hojas.');
    let count = 0;
    const book: BookData = { name, hash: createHash('sha256').update(buffer).digest('hex'), sheets: workbook.worksheets.map(sheet => {
            const rows: SheetData['rows'] = [];
            if (sheet.state === 'visible')
                sheet.eachRow(row => {
                    if (++count > 20000)
                        throw new Error('Demasiadas filas.');
                    const cells: Record<string, string> = {};
                    for (let i = 1; i <= Math.min(sheet.columnCount, 40); i++) {
                        const cell = row.getCell(i), value = cell.value;
                        if (cell.isMerged && cell.master.col !== cell.col || value == null)
                            continue;
                        const result = typeof value === 'object' && 'formula' in value ? value.result : value;
                        cells[cell.address.replace(/\d+/g, '')] = result instanceof Date ? result.toISOString() : typeof result === 'object' && result && 'richText' in result ? result.richText.map(t => t.text).join('') : typeof result === 'object' && result && 'hyperlink' in result ? String(result.hyperlink) : typeof result === 'object' && result && 'error' in result ? result.error : String(result ?? '').replace(/\s+/g, ' ').trim();
                    }
                    if (Object.keys(cells).length)
                        rows.push({ row: row.number, cells });
                });
            return { name: sheet.name, state: sheet.state, rows };
        }) };
    parentPort!.postMessage({ book });
}
catch {
    parentPort!.postMessage({ error: true });
}
