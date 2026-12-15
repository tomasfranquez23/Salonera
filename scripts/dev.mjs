import { spawn } from 'node:child_process';
import { checkRuntime } from './runtime-version.mjs';
import { health, projectRoot } from './server-control.mjs';
checkRuntime();
if (await health())
    throw new Error('El puerto está ocupado. Detené la instancia de Salonera antes de iniciar el modo de desarrollo.');
const options = { cwd: projectRoot, stdio: 'inherit', env: { ...process.env, SALONERA_LOCAL_DEV: '1' } };
const children = [spawn(process.execPath, ['--watch', 'server/index.ts'], options), spawn(process.execPath, ['node_modules/vite/bin/vite.js'], options)];
let stopping = false;
function stop(code = 0) { if (stopping)
    return; stopping = true; for (const child of children)
    child.kill(); process.exitCode = code; }
for (const child of children) {
    child.on('error', error => { console.error(error); stop(1); });
    child.on('exit', code => stop(code ?? 0));
}
process.on('SIGINT', () => stop());
process.on('SIGTERM', () => stop());
