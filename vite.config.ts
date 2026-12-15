import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
const port = Number(process.env.PORT ?? 3001);
if (!Number.isInteger(port) || port < 1024 || port > 65535)
    throw new Error('PORT inválido.');
export default defineConfig({
    plugins: [react()],
    server: {
        host: '127.0.0.1', port: 5173, strictPort: true,
        allowedHosts: ['127.0.0.1', 'localhost'],
        cors: false,
        proxy: { '/api': { target: `http://127.0.0.1:${port}`, changeOrigin: true } },
    },
});
