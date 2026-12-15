export async function api<T>(path: string, method = 'GET', data?: unknown): Promise<T> {
    const response = await fetch(`/api${path}`, {
        method, headers: method === 'GET' ? {} : { 'Content-Type': 'application/json', 'X-Salonera-Client': '1' },
        body: data === undefined ? undefined : JSON.stringify(data),
        signal: AbortSignal.timeout(path === '/imports/preview' ? 70000 : path.startsWith('/backups/') ? 45000 : 12000),
    }).catch(() => { throw new Error('No hay conexión con el servidor local. Tus cambios pendientes se conservan en este navegador.'); });
    const result = await response.json().catch(() => { throw new Error('El servidor devolvió una respuesta inesperada.'); });
    if (!response.ok)
        throw new Error(result.error ?? 'No se pudo completar la operación.');
    return result;
}
