import { useSyncExternalStore } from 'react';

export interface RouteInfo {
  path: string;
  search: string;
  href: string;
}

/* Vite's base is '/' on the main host and '/lumen/' on GitHub Pages. */
export const BASE_PATH = import.meta.env.BASE_URL.replace(/\/+$/, '');

/** Adds the deployment base to an app path (hrefs, history entries). */
export function withBase(to: string): string {
  if (!BASE_PATH) return to;
  if (to === BASE_PATH || to.startsWith(BASE_PATH + '/') || to.startsWith(BASE_PATH + '?')) return to;
  return `${BASE_PATH}${to.startsWith('/') ? to : `/${to}`}`;
}

function appPath(pathname: string): string {
  let p = pathname;
  if (BASE_PATH && (p === BASE_PATH || p.startsWith(BASE_PATH + '/'))) p = p.slice(BASE_PATH.length);
  return p.replace(/\/+$/, '') || '/';
}

let current: RouteInfo = read();
const listeners = new Set<() => void>();

function read(): RouteInfo {
  const { pathname, search, hash } = window.location;
  return { path: appPath(pathname), search, href: pathname + search + hash };
}

function emit() {
  current = read();
  listeners.forEach((l) => l());
  window.dispatchEvent(new Event('lumen:location'));
}

window.addEventListener('popstate', emit);
window.addEventListener('hashchange', emit);

export function navigate(to: string, opts: { replace?: boolean } = {}): void {
  const target = withBase(to);
  if (target === current.href) return;
  if (opts.replace) window.history.replaceState(null, '', target);
  else window.history.pushState(null, '', target);
  emit();
}

export function useRoute(): RouteInfo {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => current,
    () => current,
  );
}

/** Hash links used by the social area (#/playlist/…, #/story/track/…). */
export function useLocationHash(): string {
  return useSyncExternalStore(
    (cb) => {
      window.addEventListener('hashchange', cb);
      window.addEventListener('popstate', cb);
      window.addEventListener('lumen:location', cb);
      return () => {
        window.removeEventListener('hashchange', cb);
        window.removeEventListener('popstate', cb);
        window.removeEventListener('lumen:location', cb);
      };
    },
    () => window.location.hash,
    () => window.location.hash,
  );
}

export function hrefFor(path: string, query?: Record<string, string | undefined>): string {
  if (!query) return withBase(path);
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) if (v != null && v !== '') p.set(k, v);
  const s = p.toString();
  return withBase(s ? `${path}?${s}` : path);
}

/** Link click helper: plain left click navigates in-app; modified clicks keep browser behaviour. */
export function linkHandler(to: string) {
  return (e: React.MouseEvent) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    navigate(to);
  };
}
