import type { IncomingMessage } from 'node:http';
import { AppError } from './database.ts';
export function checkLocalRequest(req: IncomingMessage, development = false) {
    const port = req.socket.localPort, host = req.headers.host?.toLowerCase();
    if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress ?? '') || !port || !['127.0.0.1:' + port, 'localhost:' + port].includes(host ?? ''))
        throw new AppError('Acceso limitado al equipo local.', 403);
    if (!req.url?.startsWith('/') || req.url.startsWith('//'))
        throw new AppError('Ruta inválida.');
    const origin = req.headers.origin, ownOrigin = 'http://' + host;
    const developmentOrigin = development && ['http://127.0.0.1:5173', 'http://localhost:5173'].includes(origin ?? '');
    if (origin !== undefined && origin !== ownOrigin && !developmentOrigin)
        throw new AppError('Origen no autorizado.', 403);
    const site = req.headers['sec-fetch-site'];
    if (req.url.startsWith('/api/') && site !== undefined && !['same-origin', 'none'].includes(String(site)) && !developmentOrigin)
        throw new AppError('Acceso desde otro sitio no autorizado.', 403);
}
