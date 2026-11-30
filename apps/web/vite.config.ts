import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineWebViteConfig, spaShellEmbedPlugin } from '@rexezuge/tooling/vite';

export default defineWebViteConfig({
  plugins: [react(), tailwindcss(), spaShellEmbedPlugin({ path: '../../apps/api/src/generated/spa-shell.ts' })],
  proxy: {
    // `origin: true` rewrites `Origin` / `Referer` to the worker's origin, so a local `/user` mutation passes the
    // worker's origin guard (dev only; the kit refuses it for a non-loopback target).
    '/user': { target: 'http://localhost:8787', changeOrigin: true, origin: true },
    '/api': { target: 'http://localhost:8787', changeOrigin: true },
  },
});
