import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const rawBase = process.env.BASE_PATH || '/';
const base = ('/' + rawBase.replace(/^\/+|\/+$/g, '')).replace(/\/+$/, '') + '/';

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://archive.org https://*.archive.org",
  "media-src 'self' blob: https://archive.org https://*.archive.org",
  "connect-src 'self' https://archive.org https://*.archive.org https://*.supabase.co wss://*.supabase.co https://lrclib.net https://api.mymemory.translated.net",
  "font-src 'self'",
  "manifest-src 'self'",
  "worker-src 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join('; ');

/* Keeps the source HTML and manifest at root-relative paths, then rewrites
   them for a sub-path host such as GitHub Pages (/lumen/). */
function lumenBasePlugin(): Plugin {
  let building = false;
  return {
    name: 'lumen-base-paths',
    configResolved(config) {
      building = config.command === 'build';
    },
    transformIndexHtml(html) {
      let out = html;
      if (base !== '/') {
        out = out.replace(/(href|src)="\/(manifest\.webmanifest|icons\/[^"]+|sitemap\.xml|boot\.js)"/g, (_match, attr, rel) => `${attr}="${base}${rel}"`);
      }
      if (building) {
        out = out.replace('<head>', `<head>\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />`);
      }
      return out;
    },
    closeBundle() {
      if (base === '/') return;
      const file = path.resolve('dist/manifest.webmanifest');
      if (!fs.existsSync(file)) return;
      const raw = fs.readFileSync(file, 'utf8');
      const rewritten = raw
        .replace(/"id":\s*"\/"/, `"id": "${base}"`)
        .replace(/"start_url":\s*"\/"/, `"start_url": "${base}"`)
        .replace(/"scope":\s*"\/"/, `"scope": "${base}"`)
        .replace(/"src":\s*"\/(icons\/[^"]+)"/g, `"src": "${base}$1"`)
        .replace(/"url":\s*"\/(search|library|for-you)"/g, `"url": "${base}$1"`);
      fs.writeFileSync(file, rewritten);
    },
  };
}

export default defineConfig({
  base,
  plugins: [react(), lumenBasePlugin()],
  build: {
    target: 'es2020',
    /* Lazy chunks (lyrics, account/social) bring their own CSS, so first load stays lean. */
    cssCodeSplit: true,
    assetsInlineLimit: 2048,
    chunkSizeWarningLimit: 300,
  },
  server: { port: 3000, host: '0.0.0.0' },
  preview: { port: 4173, host: '0.0.0.0' },
});
