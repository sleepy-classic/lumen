/* Window events the shell can use to drive the fullscreen lyrics view. */
export const LYRICS_EVENTS = {
  /** Dispatch on window to open the fullscreen lyrics view of the mounted panel. */
  open: 'lumen:lyrics-open',
  /** Dispatched on window by the panel when the fullscreen view closes. */
  close: 'lumen:lyrics-close',
} as const;

export function requestFullscreenLyrics(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(LYRICS_EVENTS.open));
}
