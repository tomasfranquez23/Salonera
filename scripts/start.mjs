import { checkRuntime } from './runtime-version.mjs';
checkRuntime();
{
    const { health, port, belongsToProject } = await import('./server-control.mjs');
    const current = await health();
    if (current?.app === 'fic-salonera') {
        if (!belongsToProject(current))
            throw new Error('Hay otra versión o base abierta en este puerto. Cerrala desde su carpeta antes de iniciar esta copia. No se modificó ninguna instancia.');
        console.log(`Salonera ya está abierta en http://127.0.0.1:${port}. Se reutiliza esa instancia.`);
    }
    else if (current)
        throw new Error(`El puerto ${port} está ocupado. No se abrirá otro puerto ni otra instancia.`);
    else
        await import('../server/index.ts');
}
