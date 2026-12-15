import { Worker } from 'node:worker_threads';
import type { BookData } from './planillas.ts';
let readers = 0;
export async function readWorkbook(name: string, buffer: Buffer): Promise<BookData> {
    if (readers >= 2)
        throw new Error('Hay otras planillas en proceso. Volvé a intentar cuando terminen.');
    readers++;
    let worker: Worker | undefined;
    try {
        return await new Promise<BookData>((resolve, reject) => {
            worker = new Worker(new URL('./workbook-worker.ts', import.meta.url), { workerData: { name, buffer }, resourceLimits: { maxOldGenerationSizeMb: 192, stackSizeMb: 4 } });
            const timer = setTimeout(() => { reject(new Error('La planilla excede el tiempo de lectura admitido.')); void worker?.terminate(); }, 15000);
            worker.once('message', message => { if (message.error)
                reject(new Error('La planilla está dañada o excede los límites de lectura.'));
            else
                resolve(message.book); });
            worker.once('error', () => reject(new Error('La planilla está dañada o excede los límites de lectura.')));
            worker.once('exit', () => { clearTimeout(timer); reject(new Error('No se pudo leer la planilla.')); });
        });
    }
    finally {
        if (worker)
            await worker.terminate();
        readers--;
    }
}
