import { useSyncExternalStore } from 'react';

export interface RouteInfo {
  path: string;
  search: string;
  href: string;
}

let current: RouteInfo = read();
const listeners = new Set<() => void>();

function read(): RouteInfo {
  const { pathname, search, hash } = window.location;
  return { path: pathname.replace(/\/+$/, '') || '/', search, href: pathname + search + hash };
}

function emit() {
  current = read();
  listeners.forEach((l) => l());
}

window.addEventListener('popstate', emit);

export function navigate(to: string, opts: { replace?: boolean } = {}): void {
  if (to === current.href) return;
  if (opts.replace) window.history.replaceState(null, '', to);
  else window.history.pushState(null, '', to);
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

export function hrefFor(path: string, query?: Record<string, string | undefined>): string {
  if (!query) return path;
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) if (v != null && v !== '') p.set(k, v);
  const s = p.toString();
  return s ? `${path}?${s}` : path;
}

/** Link click helper: plain left click navigates in-app; modified clicks keep browser behaviour. */
export function linkHandler(to: string) {
  return (e: React.MouseEvent) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    navigate(to);
  };
}
