import * as store from './store';
import { player } from './player';
import { toggleLike } from './library';
import { showToast } from './ui';
import { translate } from './i18n';
import { offlineSupported, pinTrack, unpinTrack } from './offline';
import type { Track } from './types';

function say(key: string, vars?: Record<string, string | number>): void {
  showToast(translate(store.getState().settings.lang, key, vars));
}

export async function togglePin(track: Track): Promise<boolean> {
  const pinned = store.getState().pinned.includes(track.id);
  if (pinned) {
    await unpinTrack(track);
    store.removePinned(track.id);
    say('toastUnpinned');
    return false;
  }
  if (!offlineSupported()) {
    say('toastPinFailed');
    return false;
  }
  try {
    await pinTrack(track);
    store.addPinned(track);
    say('toastPinned');
    return true;
  } catch {
    say('toastPinFailed');
    return false;
  }
}

export async function toggleLikeWithToast(track: Track): Promise<boolean> {
  try {
    const liked = await toggleLike(track);
    say(liked ? 'toastLiked' : 'toastUnliked');
    return liked;
  } catch {
    say('toastGenericError');
    return false;
  }
}

export function playNext(track: Track): void {
  player.addToQueue(track, true);
  say('toastPlayNext');
}

export function queueLast(track: Track): void {
  player.addToQueue(track, false);
  say('toastAddedQueue');
}

export async function clearOffline(): Promise<void> {
  const cacheMod = await import('./offline');
  await cacheMod.clearTrackCache();
  store.clearPinned();
  say('toastOfflineCleared');
}
