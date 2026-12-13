import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';
import { hostname } from 'node:os';

// Dev: Vite serves the app and forwards /api to the Go server (go run . with ADDR=:8090).
export default defineConfig({
  plugins: [tailwindcss()],
  server: {
    host: '0.0.0.0',
    port: 5185,
    strictPort: true,
    allowedHosts: [hostname().toLowerCase(), 'localhost'],
    proxy: { '/api': 'http://127.0.0.1:8090', '/health': 'http://127.0.0.1:8090' },
  },
  build: { outDir: 'dist', emptyOutDir: true },
});
