import { useSyncExternalStore } from 'react';
import type { Track } from './types';

/* Tiny UI event stores: overlays (sheets) and toasts. Keeps components decoupled. */

export type Overlay =
  | { kind: 'trackMenu'; track: Track; queuePos?: number; source?: string }
  | { kind: 'addToPlaylist'; track: Track }
  | { kind: 'sleep' }
  | null;

let overlay: Overlay = null;
const overlaySubs = new Set<() => void>();

export function openOverlay(o: Overlay): void {
  overlay = o;
  overlaySubs.forEach((f) => f());
}

export function closeOverlay(): void {
  if (overlay === null) return;
  overlay = null;
  overlaySubs.forEach((f) => f());
}

export function useOverlay(): Overlay {
  return useSyncExternalStore(
    (cb) => {
      overlaySubs.add(cb);
      return () => overlaySubs.delete(cb);
    },
    () => overlay,
    () => overlay,
  );
}

let toast: { id: number; text: string } | null = null;
const toastSubs = new Set<() => void>();
let toastTimer: ReturnType<typeof setTimeout> | null = null;

export function showToast(text: string): void {
  toast = { id: Date.now() + Math.random(), text };
  toastSubs.forEach((f) => f());
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast = null;
    toastSubs.forEach((f) => f());
  }, 2800);
}

export function useToast(): { id: number; text: string } | null {
  return useSyncExternalStore(
    (cb) => {
      toastSubs.add(cb);
      return () => toastSubs.delete(cb);
    },
    () => toast,
    () => toast,
  );
}
