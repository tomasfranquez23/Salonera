import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
export const projectRoot = fileURLToPath(new URL('../', import.meta.url));
export const port = Number(process.env.PORT ?? 3001);
if (!Number.isInteger(port) || port < 1024 || port > 65535)
    throw new Error('Puerto inválido.');
export const controlPath = resolve(dirname(resolve(projectRoot, process.env.SALONERA_DB ?? 'data/salonera.sqlite')), `server-${port}.json`);
export function belongsToProject(current) {
    try {
        const runtime = JSON.parse(readFileSync(controlPath, 'utf8'));
        return current?.app === 'fic-salonera' && current.instance_id === runtime.instance_id && runtime.project === projectRoot && runtime.port === port && runtime.database === resolve(projectRoot, process.env.SALONERA_DB ?? 'data/salonera.sqlite');
    }
    catch {
        return false;
    }
}
export async function health() {
    try {
        const response = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(1200) });
        return response.ok ? await response.json().catch(() => ({ app: null })) : { app: null };
    }
    catch (error) {
        if (error.cause?.code === 'ECONNREFUSED')
            return null;
        throw new Error(`No se pudo verificar el puerto ${port}. No se abrirá otra instancia.`, { cause: error });
    }
}
export async function stopServer() {
    const current = await health();
    if (!current) {
        console.log(`Salonera ya está detenida. El puerto ${port} está libre.`);
        return;
    }
    let runtime;
    try {
        runtime = JSON.parse(readFileSync(controlPath, 'utf8'));
    }
    catch {
        throw new Error('No se encontró el control de esta instancia. No se detuvo ningún proceso ajeno.');
    }
    if (!belongsToProject(current) || !/^[a-f0-9]{64}$/.test(runtime.token))
        throw new Error('La instancia no coincide con este proyecto y su base de datos. No se detuvo ningún proceso.');
    const response = await fetch(`http://127.0.0.1:${port}/api/control/stop`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Salonera-Client': '1', 'X-Salonera-Control': runtime.token }, body: '{}', signal: AbortSignal.timeout(3000) });
    if (!response.ok)
        throw new Error('El servidor no aceptó el cierre.');
    for (let attempt = 0; attempt < 60; attempt++) {
        await delay(100);
        const next = await health();
        if (!next) {
            console.log(`Salonera cerrada. Puerto ${port} liberado.`);
            return;
        }
        if (next.instance_id !== runtime.instance_id)
            throw new Error('El puerto cambió de instancia durante el cierre. No se detendrá la nueva instancia.');
    }
    throw new Error('El servidor está terminando solicitudes pendientes. Volvé a intentar en unos segundos.');
}
