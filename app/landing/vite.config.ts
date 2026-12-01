import { defineConfig, type Connect } from 'vite';
import { resolve } from 'node:path';
import preregister from './api/preregister.mjs';

const registration: Connect.NextHandleFunction = (req, res, next) => {
  if (req.url?.split('?')[0] !== '/api/preregister') return next();
  void preregister(req, res);
};

export default defineConfig({
  plugins: [{
    name: 'catus-registration',
    configureServer(server) { server.middlewares.use(registration); },
    configurePreviewServer(server) { server.middlewares.use(registration); },
  }],
  server: { port: 4173, strictPort: true },
  preview: { port: 4173, strictPort: true },
  build: {
    rollupOptions: {
      input: { main: resolve(import.meta.dirname, 'index.html'), privacy: resolve(import.meta.dirname, 'privacy.html') },
    },
  },
});
