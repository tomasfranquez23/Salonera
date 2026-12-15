import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync, readFileSync, unlinkSync } from 'node:fs';
import { Store } from './database.ts';
import { createApp } from './http.ts';
import { checkRuntime } from '../scripts/runtime-version.mjs';
checkRuntime();
process.umask(0o077);
const port = Number(process.env.PORT ?? 3001);
if (!Number.isInteger(port) || port < 1024 || port > 65535)
    throw new Error('PORT inválido.');
const project = fileURLToPath(new URL('../', import.meta.url));
const filename = resolve(project, process.env.SALONERA_DB ?? 'data/salonera.sqlite');
const controlFile = resolve(dirname(filename), `server-${port}.json`);
const token = randomBytes(32).toString('hex'), instanceId = randomUUID();
const store = new Store(filename);
if (process.env.SALONERA_SETUP !== '0')
    store.initializeFic();
const server = createApp(store, resolve(project, 'dist'), { token, instanceId, stop }, { development: process.env.SALONERA_LOCAL_DEV === '1' });
server.listen(port, '127.0.0.1', () => {
    mkdirSync(dirname(controlFile), { recursive: true });
    writeFileSync(controlFile, JSON.stringify({ pid: process.pid, port, project, database: filename, token, instance_id: instanceId }), { mode: 0o600 });
    console.log(`Salonera FIC disponible en http://127.0.0.1:${port}`);
    console.log(`Base de datos: ${filename}`);
});
server.on('error', (error) => { console.error(error); store.close(); process.exitCode = 1; });
let closing = false;
function stop() {
    if (closing)
        return;
    closing = true;
    const deadline = setTimeout(() => server.closeAllConnections(), 8000);
    deadline.unref();
    server.close(() => {
        clearTimeout(deadline);
        store.close();
        try {
            if (JSON.parse(readFileSync(controlFile, 'utf8')).instance_id === instanceId)
                unlinkSync(controlFile);
        }
        catch { }
        process.exit();
    });
    server.closeIdleConnections();
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
