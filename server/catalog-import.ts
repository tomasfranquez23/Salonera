export interface SourceRow {
    line: number;
    code: string;
    name: string;
    section: string;
    notes: string;
}
export interface CatalogCandidate {
    code: string;
    name: string;
    sources: SourceRow[];
}
export interface CatalogIssue {
    type: 'code_multiple_names' | 'name_multiple_codes' | 'missing_code';
    description: string;
    rows: SourceRow[];
}
export interface CatalogAnalysis {
    totalRows: number;
    items: CatalogCandidate[];
    issues: CatalogIssue[];
    repeatedRows: number;
    resolvedMarkers: SourceRow[];
}
export function normalizeName(value: string) { return value.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').toLocaleLowerCase('es'); }
const codeKey = (value: string) => value.trim().toUpperCase();
export function validAcademicCode(value: string) { return /^[a-z0-9]+$/i.test(value) && !/^x+$/i.test(value) && !/^\d+(?:to|do|ro|mo|vo)$/i.test(value); }
function records(text: string) {
    const result: {
        line: number;
        cells: string[];
    }[] = [];
    let cells: string[] = [], cell = '', quoted = false, line = 1, start = 1;
    for (let i = 0; i < text.length; i++) {
        const char = text[i];
        if (char === '"' && (quoted || cell === '')) {
            if (quoted && text[i + 1] === '"') {
                cell += '"';
                i++;
            }
            else
                quoted = !quoted;
        }
        else if (char === '\t' && !quoted) {
            cells.push(cell);
            cell = '';
        }
        else if (char === '\n' && !quoted) {
            cells.push(cell.replace(/\r$/, ''));
            result.push({ line: start, cells });
            cells = [];
            cell = '';
            line++;
            start = line;
        }
        else {
            if (char === '\n')
                line++;
            cell += char;
        }
    }
    if (quoted)
        throw new Error('Hay un campo entre comillas sin cerrar. Revisá el archivo antes de importar.');
    if (cell || cells.length) {
        cells.push(cell.replace(/\r$/, ''));
        result.push({ line: start, cells });
    }
    return result;
}
export function analyzeCatalog(text: string): CatalogAnalysis {
    const rows: SourceRow[] = [];
    let section = 'Bloque inicial sin encabezado';
    for (const record of records(text.replace(/^\uFEFF/, ''))) {
        const code = (record.cells[0] ?? '').trim(), raw = (record.cells[1] ?? '').trim().replace(/\s+/g, ' ');
        if (!code && !raw)
            continue;
        if (normalizeName(code) === 'cod') {
            section = raw;
            continue;
        }
        if (!raw)
            throw new Error(`La línea ${record.line} no contiene nombre. Se requiere código y nombre separados por tabulación.`);
        const notes: string[] = [];
        const name = raw.replace(/\s*\((?:CUPO\s*\d+|no se dicta[^)]*)\)/gi, n => { notes.push(n.trim()); return ''; }).replace(/\s*-\s*A PARTIR DE\s+\d{4}\s*$/i, n => { notes.push(n.trim()); return ''; }).trim();
        rows.push({ line: record.line, code, name, section, notes: notes.join(' · ') });
    }
    const valid = rows.filter(r => validAcademicCode(r.code));
    const byCode = new Map<string, SourceRow[]>(), byName = new Map<string, SourceRow[]>();
    for (const row of valid) {
        const key = codeKey(row.code), name = normalizeName(row.name);
        byCode.set(key, [...byCode.get(key) ?? [], row]);
        byName.set(name, [...byName.get(name) ?? [], row]);
    }
    const issues: CatalogIssue[] = [], blocked = new Set<string>();
    for (const [code, group] of byCode) {
        if (new Set(group.map(r => normalizeName(r.name))).size > 1) {
            issues.push({ type: 'code_multiple_names', description: `El código ${code} está asociado a nombres diferentes. No se eligió uno automáticamente.`, rows: group });
            blocked.add(code);
        }
    }
    for (const [, group] of byName) {
        if (new Set(group.map(r => codeKey(r.code))).size > 1) {
            issues.push({ type: 'name_multiple_codes', description: `“${group[0].name}” aparece con códigos diferentes. No se fusionaron.`, rows: group });
            group.forEach(r => blocked.add(codeKey(r.code)));
        }
    }
    const resolvedMarkers: SourceRow[] = [];
    const markers = new Map<string, SourceRow[]>();
    for (const row of rows.filter(r => !validAcademicCode(r.code))) {
        const matches = byName.get(normalizeName(row.name)) ?? [];
        const codes = [...new Set(matches.map(r => codeKey(r.code)))];
        if (codes.length === 1 && !blocked.has(codes[0]))
            resolvedMarkers.push(row);
        else
            markers.set(normalizeName(row.name), [...markers.get(normalizeName(row.name)) ?? [], row]);
    }
    for (const group of markers.values())
        issues.push({ type: 'missing_code', description: `“${group[0].name}” no tiene un código válido e inequívoco en este archivo.`, rows: group });
    const items: CatalogCandidate[] = [];
    for (const [key, group] of byCode) {
        if (blocked.has(key))
            continue;
        const extra = resolvedMarkers.filter(r => normalizeName(r.name) === normalizeName(group[0].name));
        items.push({ code: group[0].code, name: group[0].name, sources: [...group, ...extra].sort((a, b) => a.line - b.line) });
    }
    items.sort((a, b) => a.name.localeCompare(b.name, 'es'));
    return { totalRows: rows.length, items, issues, repeatedRows: valid.length - new Set(valid.map(r => `${codeKey(r.code)}\0${normalizeName(r.name)}`)).size, resolvedMarkers };
}
