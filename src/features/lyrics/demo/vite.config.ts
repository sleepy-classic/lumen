import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

/* Standalone demo for the lyrics area. Run from the project root:
   npx vite --config src/features/lyrics/demo/vite.config.ts */
export default defineConfig({
  root: new URL('.', import.meta.url).pathname,
  plugins: [react()],
  server: { port: 3001, host: '0.0.0.0' },
  preview: { port: 3001, host: '0.0.0.0' },
});
