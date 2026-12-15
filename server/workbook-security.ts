import { inflateRawSync } from 'node:zlib';
export function validateWorkbookArchive(buffer: Buffer) {
    const invalid = () => new Error('La planilla está dañada o no es un archivo XLSX compatible.');
    const excessive = () => new Error('La planilla supera el límite de contenido descomprimido admitido (64 MB).');
    if (buffer.length < 22 || buffer.length > 5000000)
        throw invalid();
    let end = -1;
    for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 65557); i--)
        if (buffer.readUInt32LE(i) === 0x06054b50 && i + 22 + buffer.readUInt16LE(i + 20) === buffer.length) {
            end = i;
            break;
        }
    if (end < 0 || buffer.readUInt16LE(end + 4) !== 0 || buffer.readUInt16LE(end + 6) !== 0)
        throw invalid();
    const count = buffer.readUInt16LE(end + 10), size = buffer.readUInt32LE(end + 12), offset = buffer.readUInt32LE(end + 16);
    if (!count || count > 512 || count !== buffer.readUInt16LE(end + 8) || offset + size !== end)
        throw invalid();
    let cursor = offset, total = 0;
    const names = new Set<string>();
    for (let i = 0; i < count; i++) {
        if (cursor + 46 > end || buffer.readUInt32LE(cursor) !== 0x02014b50)
            throw invalid();
        const flags = buffer.readUInt16LE(cursor + 8), method = buffer.readUInt16LE(cursor + 10), compressed = buffer.readUInt32LE(cursor + 20), uncompressed = buffer.readUInt32LE(cursor + 24), length = buffer.readUInt16LE(cursor + 28), extra = buffer.readUInt16LE(cursor + 30), comment = buffer.readUInt16LE(cursor + 32), local = buffer.readUInt32LE(cursor + 42);
        if (flags & 1 || ![0, 8].includes(method) || buffer.readUInt16LE(cursor + 34) !== 0 || cursor + 46 + length + extra + comment > end)
            throw invalid();
        const name = buffer.toString('utf8', cursor + 46, cursor + 46 + length);
        if (!name || name.includes('\\') || name.includes('\0') || name.startsWith('/') || name.includes(':') || name.split('/').includes('..') || names.has(name))
            throw invalid();
        names.add(name);
        total += uncompressed;
        if (uncompressed > 16 * 1024 * 1024 || total > 64 * 1024 * 1024)
            throw excessive();
        if (local + 30 > offset || buffer.readUInt32LE(local) !== 0x04034b50 || buffer.readUInt16LE(local + 8) !== method || buffer.readUInt16LE(local + 6) !== flags)
            throw invalid();
        const localLength = buffer.readUInt16LE(local + 26), start = local + 30 + localLength + buffer.readUInt16LE(local + 28);
        if (start + compressed > offset || buffer.toString('utf8', local + 30, local + 30 + localLength) !== name)
            throw invalid();
        const data = buffer.subarray(start, start + compressed);
        let expanded: Buffer;
        try {
            expanded = method === 0 ? data : inflateRawSync(data, { maxOutputLength: Math.max(1, Math.min(uncompressed, 16 * 1024 * 1024)) });
        }
        catch {
            throw invalid();
        }
        if (expanded.length !== uncompressed || name.endsWith('.xml') && /<!\s*(?:DOCTYPE|ENTITY)\b/i.test(expanded.toString('utf8')))
            throw invalid();
        cursor += 46 + length + extra + comment;
    }
    if (cursor !== end || !names.has('[Content_Types].xml') || !names.has('xl/workbook.xml'))
        throw invalid();
}
