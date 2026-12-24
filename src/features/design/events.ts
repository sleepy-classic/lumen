/**
 * Custom events the design views emit. They bubble, so the core shell can
 * listen once on any ancestor (or on `root`).
 */

export const LUMEN_EVENTS = {
  /** A play button was pressed. `playId` is e.g. `track:velvet-static`. */
  play: 'lumen:play',
  /** Now playing / lock screen controls. */
  player: 'lumen:player',
  /** Mood chip selected or cleared. */
  mood: 'lumen:mood',
  /** Sleep timer started, stopped or finished. */
  sleep: 'lumen:sleep',
  /** Shuffle all toggled. */
  shuffle: 'lumen:shuffle',
  /** "See all" or similar navigation request from a home section. */
  navigate: 'lumen:navigate',
  /** Home sections were reordered. */
  order: 'lumen:orderchange',
  /** A share card PNG was downloaded. */
  share: 'lumen:share',
} as const;

export type LumenEventName = (typeof LUMEN_EVENTS)[keyof typeof LUMEN_EVENTS];

export interface LumenPlayDetail {
  kind: 'track' | 'album' | 'mix' | 'playlist' | 'continue';
  id: string;
  title?: string;
  /** First known track, so a shell can start playback right away. */
  trackId?: string;
  source: 'home' | 'widgets';
}

export interface LumenPlayerDetail {
  action: 'toggle' | 'next' | 'prev' | 'like';
  trackId: string;
  playing: boolean;
  liked: boolean;
  progress: number;
  source: 'now-playing' | 'lock-screen';
}

export interface LumenMoodDetail {
  mood: string | null;
}

export interface LumenSleepDetail {
  state: 'started' | 'stopped' | 'finished';
  minutes: number | null;
}

export interface LumenShuffleDetail {
  active: boolean;
  count: number;
}

export interface LumenNavigateDetail {
  section?: string;
  target: string;
}

export interface LumenOrderDetail {
  order: string[];
}

export interface LumenShareDetail {
  kind: 'lyric' | 'recap';
  format: 'story' | 'wide';
  file: string;
}

export interface LumenEventMap {
  'lumen:play': LumenPlayDetail;
  'lumen:player': LumenPlayerDetail;
  'lumen:mood': LumenMoodDetail;
  'lumen:sleep': LumenSleepDetail;
  'lumen:shuffle': LumenShuffleDetail;
  'lumen:navigate': LumenNavigateDetail;
  'lumen:orderchange': LumenOrderDetail;
  'lumen:share': LumenShareDetail;
}

/** Dispatches a bubbling custom event from a view element. */
export function emitLumenEvent<K extends LumenEventName>(
  target: EventTarget,
  name: K,
  detail: K extends keyof LumenEventMap ? LumenEventMap[K] : unknown,
): void {
  const view = target as { ownerDocument?: Document | null };
  const doc = view.ownerDocument ?? (typeof document !== 'undefined' ? document : null);
  const EventCtor = (doc?.defaultView?.CustomEvent ?? globalThis.CustomEvent) as typeof CustomEvent;
  target.dispatchEvent(new EventCtor(name, { detail, bubbles: true, composed: true }));
}
