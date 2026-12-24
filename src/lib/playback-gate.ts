import type { Track } from './types';

/* The account/social modules are lazy chunks. The player calls through this
   tiny gate so first load stays small and playback never waits for them. */

export interface PlaybackBridgeLike {
  onTrackStart(track: unknown): Promise<unknown>;
  isAllowed(track: unknown): boolean;
}

let bridge: PlaybackBridgeLike | null = null;
let loader: (() => Promise<PlaybackBridgeLike>) | null = null;
let pendingStart: Track | null = null;

export function registerPlaybackBridgeLoader(load: () => Promise<PlaybackBridgeLike>): void {
  loader = load;
  if (pendingStart) {
    const track = pendingStart;
    pendingStart = null;
    notifyTrackStart(track);
  }
}

/** The lazy community runtime hands its bridge to the gate once it is ready. */
export function registerPlaybackBridge(next: PlaybackBridgeLike | null): void {
  bridge = next;
  if (!next || !pendingStart) return;
  const track = pendingStart;
  pendingStart = null;
  void Promise.resolve(next.onTrackStart(track)).catch(() => {});
}

export async function getPlaybackBridge(): Promise<PlaybackBridgeLike | null> {
  if (bridge) return bridge;
  if (!loader) return null;
  try {
    bridge = await loader();
  } catch {
    bridge = null;
  }
  return bridge;
}

/** Explicit-content filter for playback; defaults to allowed until loaded. */
export function isTrackAllowedByBridge(track: Track | null | undefined): boolean {
  if (!track || !bridge) return true;
  try {
    return bridge.isAllowed(track) !== false;
  } catch {
    return true;
  }
}

/** Fire-and-forget: shares and taste tracking never block or break playback. */
export function notifyTrackStart(track: Track | null | undefined): void {
  if (!track) return;
  if (!loader && !bridge) {
    pendingStart = track;
    return;
  }
  void getPlaybackBridge()
    .then((b) => (b ? b.onTrackStart(track) : undefined))
    .catch(() => {
      /* social hooks are optional */
    });
}

/** Test hook: forget the loaded bridge and loader. */
export function resetPlaybackGateForTests(): void {
  bridge = null;
  loader = null;
  pendingStart = null;
}
