import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { readFile, stat, realpath } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { AppError, Store } from './database.ts';
import type { Entity } from '../src/types.ts';
import { analyzeFicWorkbooks, readSourceWorkbook, ignoredWorkbook } from './planillas.ts';
import { getImportDraft, stageImport, saveImportDraft, commitImport, previewImport, setImportSubjectStatus } from './distribution-import.ts';
import type { ImportPlan } from '../src/import-types.ts';
import { publicSchedule, proposalSchedule, schedulePdf, scheduleHtml } from './student-files.ts';
import type { PublicSchedule } from './student-files.ts';
import { findConflicts } from '../src/conflicts.ts';
import { semesterDeletion, deleteSemester } from './semester-delete.ts';
import { randomUUID } from 'node:crypto';
import { authorizeConflict, addExpectedSubjects, saveScheduleRule } from './planning.ts';
import { scheduleExcel } from './schedule-excel.ts';
import { bulkClassifyCatalog, reviewPeriodSubject } from './period-subjects.ts';
import { subjectPeriodPosition } from '../src/period-curriculum.ts';
import { exportBackup, previewBackup, restoreBackup } from './backups.ts';
import { inactiveStatus, subjectStatus } from '../src/teaching.ts';
import { checkLocalRequest } from './security.ts';
const entities = ['subjects', 'commissions', 'meetings', 'teachers', 'rooms'];
export function createApp(store: Store, publicDir = resolve('dist'), control?: {
    token: string;
    instanceId: string;
    stop: () => void;
}, options: {
    development?: boolean;
} = {}) {
    return createServer({ requestTimeout: 30000, headersTimeout: 10000, keepAliveTimeout: 5000, maxHeaderSize: 16384, connectionsCheckingInterval: 1000 }, async (req, res) => {
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Referrer-Policy', 'no-referrer');
        res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
        res.setHeader('X-Frame-Options', 'DENY');
        res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
        res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; frame-src 'none'; worker-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
        try {
            checkLocalRequest(req, options.development);
            const url = new URL(req.url ?? '/', 'http://127.0.0.1');
            if (url.pathname.startsWith('/api/')) {
                res.setHeader('Cache-Control', 'no-store');
                if (!['GET', 'HEAD'].includes(req.method ?? '')) {
                    if (req.headers['x-salonera-client'] !== '1' || !/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] ?? ''))
                        throw new AppError('Solicitud de escritura no autorizada.', 403);
                    if (req.headers['content-encoding'] && req.headers['content-encoding'] !== 'identity')
                        throw new AppError('No se admiten solicitudes comprimidas.', 415);
                }
                if (req.method === 'GET' && url.pathname === '/api/state') {
                    const semester = url.searchParams.get('semester') ?? store.active();
                    if (semester && !store.one('SELECT id FROM semesters WHERE id=?', semester))
                        throw new AppError('Semestre inexistente.', 404);
                    return json(res, 200, store.state(semester));
                }
                if (req.method === 'GET' && url.pathname === '/api/health')
                    return json(res, 200, { ok: true, app: 'fic-salonera', version: '0.11.0', instance_id: control?.instanceId });
                if (req.method === 'GET' && url.pathname === '/api/backups/download') {
                    res.setHeader('Content-Disposition', `attachment; filename="salonera-respaldo-${new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Montevideo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())}.json"`);
                    return json(res, 200, exportBackup(store));
                }
                if (req.method === 'POST' && url.pathname === '/api/backups/preview')
                    return json(res, 200, previewBackup(store, (await body(req, 64 * 1024 * 1024)).backup));
                if (req.method === 'POST' && url.pathname === '/api/backups/restore')
                    return json(res, 200, await restoreBackup(store, await body(req, 64 * 1024 * 1024)));
                if (req.method === 'POST' && url.pathname === '/api/control/stop') {
                    if (!control || req.headers['x-salonera-control'] !== control.token)
                        throw new AppError('Control de cierre no autorizado.', 403);
                    await body(req);
                    json(res, 200, { ok: true });
                    setImmediate(control.stop);
                    return;
                }
                const semesterMatch = /^\/api\/semesters\/([^/]+)(\/deletion)?$/.exec(url.pathname);
                if (semesterMatch && req.method === 'GET' && semesterMatch[2])
                    return json(res, 200, semesterDeletion(store, semesterMatch[1]));
                if (semesterMatch && req.method === 'DELETE' && !semesterMatch[2])
                    return json(res, 200, await deleteSemester(store, semesterMatch[1], await body(req)));
                if (req.method === 'POST' && url.pathname === '/api/semesters')
                    return json(res, 201, store.createSemester({ ...await body(req), populate_catalog: true }));
                if (req.method === 'POST' && url.pathname === '/api/workspace') {
                    await body(req);
                    return json(res, 200, store.workspace());
                }
                if (req.method === 'POST' && url.pathname === '/api/semesters/prepare') {
                    const data = await body(req);
                    return json(res, 200, store.populateSemester(data.semester_id));
                }
                if (req.method === 'POST' && url.pathname === '/api/reservations')
                    return json(res, 201, store.createReservation(await body(req)));
                if (req.method === 'POST' && url.pathname === '/api/subject-status')
                    return json(res, 200, store.setSubjectStatus(await body(req)));
                if (req.method === 'POST' && url.pathname === '/api/conflict-approvals')
                    return json(res, 200, authorizeConflict(store, await body(req)));
                if (req.method === 'POST' && url.pathname === '/api/expected-subjects')
                    return json(res, 200, addExpectedSubjects(store, await body(req)));
                if (req.method === 'POST' && url.pathname === '/api/period-subject')
                    return json(res, 200, reviewPeriodSubject(store, await body(req)));
                if (req.method === 'POST' && url.pathname === '/api/catalog/classification')
                    return json(res, 200, bulkClassifyCatalog(store, await body(req)));
                if (req.method === 'POST' && url.pathname === '/api/schedule-rules')
                    return json(res, 200, saveScheduleRule(store, await body(req)));
                if (req.method === 'POST' && url.pathname === '/api/undo') {
                    const data = await body(req);
                    if (!Number.isSafeInteger(data.audit_id))
                        throw new AppError('Cambio inválido.');
                    return json(res, 200, store.undoMeeting(data.audit_id));
                }
                if (req.method === 'GET' && url.pathname === '/api/imports')
                    return json(res, 200, store.all("SELECT id,revision,semester_id,created_at,json_extract(payload_json,'$.year') AS year,json_extract(payload_json,'$.kind') AS kind FROM distribution_imports ORDER BY created_at DESC,rowid DESC LIMIT 20"));
                if (req.method === 'POST' && url.pathname === '/api/imports/preview') {
                    const data = await body(req, 12000000);
                    if (!Array.isArray(data.files) || !data.files.length || data.files.length > 8)
                        throw new AppError('Elegí las planillas XLSX de las carreras y el listado de materias.');
                    const books = [], ignored = [];
                    for (const file of data.files) {
                        if (typeof file.name !== 'string' || typeof file.base64 !== 'string')
                            throw new AppError('Archivo inválido.');
                        if (ignoredWorkbook(file.name)) {
                            ignored.push(file.name + ' (excluida; no se abrió)');
                            continue;
                        }
                        if (books.length >= 4)
                            throw new AppError('Se admiten hasta cuatro planillas de datos.');
                        try {
                            books.push(await readSourceWorkbook(file.name, Buffer.from(file.base64, 'base64')));
                        }
                        catch (e) {
                            throw new AppError((e as Error).message);
                        }
                    }
                    const plan = analyzeFicWorkbooks(books, store.state());
                    plan.ignored.push(...ignored);
                    return json(res, 200, stageImport(store, plan));
                }
                const importMatch = /^\/api\/imports\/([a-f0-9]+)(?:\/(commit|conflicts|subject-status|preview\.(pdf|html)))?$/.exec(url.pathname);
                if (importMatch) {
                    const id = importMatch[1];
                    if (req.method === 'GET' && !importMatch[2])
                        return json(res, 200, getImportDraft(store, id));
                    if (req.method === 'PUT' && !importMatch[2]) {
                        const data = await body(req, 2000000);
                        return json(res, 200, saveImportDraft(store, id, data.revision, data.plan as ImportPlan));
                    }
                    if (req.method === 'POST' && importMatch[2] === 'commit') {
                        const data = await body(req);
                        return json(res, 200, commitImport(store, id, data.revision, data.accept_conflicts === true));
                    }
                    if (req.method === 'GET' && importMatch[2] === 'conflicts')
                        return json(res, 200, previewImport(store, id, Number(url.searchParams.get('revision'))));
                    if (req.method === 'POST' && importMatch[2] === 'subject-status')
                        return json(res, 200, setImportSubjectStatus(store, id, await body(req)));
                    if (req.method === 'GET' && importMatch[3]) {
                        const draft = getImportDraft(store, id);
                        return download(res, proposalSchedule(draft.plan, { ...store.state(), subject_statuses: draft.subject_statuses }, url.searchParams.get('career') ?? undefined), importMatch[3]);
                    }
                }
                if (req.method === 'GET' && url.pathname === '/api/publications')
                    return json(res, 200, store.all('SELECT id,semester_id,created_at FROM publications WHERE semester_id=? ORDER BY created_at DESC', url.searchParams.get('semester') ?? store.active()));
                if (req.method === 'POST' && url.pathname === '/api/publications') {
                    const data = await body(req), state = store.state(data.semester_id ?? store.active());
                    if (state.subjects.some(s => !s.period_exception && subjectPeriodPosition(state, s) === 'other'))
                        throw new AppError('Revisá las materias que corresponden a otro período: retiralas o confirmá su inclusión excepcional antes de publicar.', 409);
                    if (findConflicts(state).length)
                        throw new AppError('Corregí los conflictos de la distribución antes de publicar.', 409);
                    const withoutSchedule = state.subjects.filter(s => !inactiveStatus(subjectStatus(state, s.academic_id)) && !state.meetings.some(m => state.commissions.some(g => g.id === m.commission_id && g.subject_id === s.id)));
                    if (withoutSchedule.length)
                        throw new AppError(`${withoutSchedule.length} materias todavía no tienen horario: ${withoutSchedule.slice(0, 3).map(s => s.name).join(', ')}${withoutSchedule.length > 3 ? '…' : ''}. Asignales sus clases o indicá si no se dictan o están por confirmar antes de guardar la versión definitiva.`, 409);
                    const schedule = publicSchedule(state);
                    if (!schedule.careers.some(c => c.rows.length))
                        throw new AppError('No hay clases activas para publicar.');
                    schedule.draft = false;
                    const id = randomUUID();
                    store.transaction(() => { store.db.prepare('INSERT INTO publications(id,semester_id,snapshot_json) VALUES (?,?,?)').run(id, state.active_semester, JSON.stringify(schedule)); store.audit('publications', id, 'publish', null, { semester_id: state.active_semester, classes: state.meetings.length }); });
                    return json(res, 201, { id });
                }
                const exportMatch = /^\/api\/(exports|publications)\/([^/]+)\/(pdf|html|xlsx)$/.exec(url.pathname);
                if (req.method === 'GET' && exportMatch) {
                    let schedule: PublicSchedule;
                    if (exportMatch[1] === 'exports')
                        schedule = publicSchedule(store.state(exportMatch[2]), url.searchParams.get('career') ?? undefined);
                    else {
                        const published = store.one('SELECT snapshot_json FROM publications WHERE id=?', exportMatch[2]);
                        if (!published)
                            throw new AppError('La publicación no existe.', 404);
                        schedule = JSON.parse(published.snapshot_json);
                        const career = url.searchParams.get('career');
                        if (career)
                            schedule.careers = schedule.careers.filter(c => c.id === career);
                    }
                    return download(res, schedule, exportMatch[3]);
                }
                if (req.method === 'POST' && url.pathname === '/api/active-semester') {
                    const data = await body(req);
                    store.setActive(data.id);
                    return json(res, 200, { ok: true });
                }
                const catalogMatch = /^\/api\/catalog(?:\/([^/]+))?$/.exec(url.pathname);
                if (catalogMatch && ((req.method === 'PUT' && catalogMatch[1]) || (req.method === 'POST' && !catalogMatch[1])))
                    return json(res, req.method === 'POST' ? 201 : 200, store.saveCatalog(catalogMatch[1], await body(req)));
                const match = /^\/api\/(subjects|commissions|meetings|teachers|rooms)(?:\/([^/]+))?$/.exec(url.pathname);
                if (match && entities.includes(match[1])) {
                    if ((req.method === 'POST' && !match[2]) || (req.method === 'PUT' && match[2]))
                        return json(res, req.method === 'POST' ? 201 : 200, store.save(match[1] as Entity, await body(req), match[2]));
                    if (req.method === 'DELETE' && match[1] === 'meetings' && match[2]) {
                        const data = await body(req);
                        store.transaction(() => {
                            const row = store.one('SELECT * FROM meetings WHERE id=?', match[2]);
                            if (!row)
                                throw new AppError('La clase ya no existe.', 404);
                            if (row.revision !== data.revision)
                                throw new AppError('La clase cambió. Actualizá la página antes de quitarla.', 409);
                            store.audit('meetings', match[2], 'delete', store.hydrate('meetings', row), null);
                            store.db.prepare('DELETE FROM meetings WHERE id=?').run(match[2]);
                        });
                        return json(res, 200, { ok: true });
                    }
                }
                throw new AppError('Ruta no encontrada.', 404);
            }
            if (!['GET', 'HEAD'].includes(req.method ?? ''))
                throw new AppError('Método no permitido.', 405);
            let decoded: string;
            try {
                decoded = decodeURIComponent(url.pathname);
            }
            catch {
                throw new AppError('Ruta inválida.');
            }
            if (!['/', '/index.html', '/fic-logo.png'].includes(decoded) && !/^\/assets\/[\w.-]+\.(?:js|css|svg|png|woff2?)$/.test(decoded))
                throw new AppError('Archivo no encontrado.', 404);
            let path = resolve(publicDir, '.' + decoded);
            if (!path.startsWith(resolve(publicDir) + sep) && path !== resolve(publicDir))
                throw new AppError('Ruta inválida.', 403);
            let exists = await stat(path).catch(() => null);
            if (!exists?.isFile()) {
                if (extname(path))
                    throw new AppError('Archivo no encontrado.', 404);
                path = resolve(publicDir, 'index.html');
                exists = await stat(path).catch(() => null);
            }
            if (!exists)
                throw new AppError('La aplicación todavía no está compilada.', 503);
            const directory = await realpath(publicDir), actual = await realpath(path);
            if (!actual.startsWith(directory + sep))
                throw new AppError('Ruta inválida.', 403);
            const mime: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };
            res.setHeader('Content-Type', mime[extname(path)] ?? 'application/octet-stream');
            res.setHeader('Cache-Control', extname(path) === '.html' ? 'no-cache' : 'public, max-age=3600');
            res.statusCode = 200;
            res.end(req.method === 'HEAD' ? undefined : await readFile(path));
        }
        catch (error) {
            const known = error instanceof AppError;
            if (!known)
                console.error(error);
            json(res, known ? error.status : 500, { error: known ? error.message : 'No se pudo completar la operación. No se confirmó ningún cambio. Revisá el servidor.' });
        }
    });
}
function json(res: ServerResponse, status: number, data: unknown) { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(data)); }
async function body(req: IncomingMessage, limit = 65536): Promise<Record<string, any>> {
    if (Number(req.headers['content-length'] ?? 0) > limit)
        throw new AppError('Solicitud demasiado grande.', 413);
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req) {
        size += chunk.length;
        if (size > limit)
            throw new AppError('Solicitud demasiado grande.', 413);
        chunks.push(chunk);
    }
    try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString());
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
            throw new Error();
        return parsed;
    }
    catch {
        throw new AppError('El contenido de la solicitud no es válido.');
    }
}
async function download(res: ServerResponse, schedule: PublicSchedule, format: string) {
    if (!schedule.careers.some(c => c.rows.length))
        throw new AppError('No hay clases de esa carrera para exportar.');
    res.setHeader('Content-Type', format === 'xlsx' ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : format === 'pdf' ? 'application/pdf' : 'text/html; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="horarios-FIC-${schedule.kind}-${schedule.year}${schedule.draft ? '-borrador' : ''}.${format}"`);
    res.end(format === 'xlsx' ? await scheduleExcel(schedule) : format === 'pdf' ? await schedulePdf(schedule) : scheduleHtml(schedule));
}
