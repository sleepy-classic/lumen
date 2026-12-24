/* Lumen site worker (Freebuff Sites).
   Serves the built static app from env.ASSETS, with an SPA fallback for
   navigation requests and security headers on every response. */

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
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

function withHeaders(res, url) {
  const headers = new Headers(res.headers);
  headers.set('Content-Security-Policy', CSP);
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  headers.set('X-Frame-Options', 'DENY');
  headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
  headers.set('Cross-Origin-Opener-Policy', 'same-origin');

  const type = headers.get('Content-Type') || '';
  if (type.includes('text/html')) {
    headers.set('Cache-Control', 'no-cache');
  } else if (url.pathname === '/sw.js') {
    headers.set('Cache-Control', 'no-cache');
    headers.set('Service-Worker-Allowed', '/');
  } else if (url.pathname.startsWith('/assets/')) {
    headers.set('Cache-Control', 'public, max-age=31536000, immutable');
  } else if (url.pathname === '/manifest.webmanifest' || url.pathname.startsWith('/icons/') || url.pathname === '/boot.js') {
    headers.set('Cache-Control', 'public, max-age=86400');
  }
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

function isNavigation(request) {
  if (request.mode === 'navigate') return true;
  const accept = request.headers.get('Accept') || '';
  return accept.includes('text/html');
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('Method Not Allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
    }

    let res = await env.ASSETS.fetch(request);

    if (res.status === 404 && isNavigation(request)) {
      const indexUrl = new URL('/', url);
      const indexRes = await env.ASSETS.fetch(new Request(indexUrl.toString(), { method: 'GET', headers: request.headers }));
      const headers = new Headers(indexRes.headers);
      headers.set('Content-Type', 'text/html; charset=utf-8');
      res = new Response(indexRes.body, { status: 200, headers });
    }

    return withHeaders(res, url);
  },
};
