// Browser smoke test for the IndexedDB backend and offline playback.
// Build: bun build tests/library/browser/harness.ts --outfile tests/library/browser/smoke.js --target browser --format esm
// Serve tests/library/browser/ on port 3000 and open index.html. Results appear on the page and in window.__lumenSmoke.

import {
  createIndexedDbBackend,
  deleteLibraryDatabase,
  downloadTextFile,
  openLibrary,
  openLibraryDatabase,
  pickFiles,
  type Library,
  type Track,
} from '../../../src/features/library/index.ts';

interface Step {
  name: string;
  ok: boolean;
  detail?: string;
}

interface SmokeResult {
  ok: boolean;
  steps: Step[];
  error?: string;
}

async function run(): Promise<SmokeResult> {
  const steps: Step[] = [];
  const check = (name: string, condition: boolean, detail?: string): void => {
    steps.push({ name, ok: Boolean(condition), ...(detail ? { detail } : {}) });
    if (!condition) throw new Error(`Failed step: ${name}${detail ? ` (${detail})` : ''}`);
  };

  const dbName = `lumen-library-smoke-${Date.now()}`;
  let lib: Library | null = null;
  let reopened: Library | null = null;

  try {
    const backend = createIndexedDbBackend({ name: dbName });
    check('backend kind is indexeddb', backend.kind === 'indexeddb');
    lib = await openLibrary({ backend });

    const probe = await openLibraryDatabase(undefined, dbName);
    const stores = Array.from(probe.objectStoreNames).sort().join(',');
    probe.close();
    check('object stores exist', stores === 'blobs,folders,meta,playEvents,playlists,tracks', stores);

    // Playlists, folders and generated covers.
    const folder = await lib.createFolder('Browser folder');
    const playlist = await lib.createPlaylist({ name: 'Road trip', folderId: folder.id, cover: { kind: 'generated' } });
    check('generated cover svg', (lib.getPlaylistCoverSvg(playlist.id) ?? '').includes('>RT</text>'));

    // Uploaded cover as a real File, served through a blob URL.
    const pngBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3, 4]);
    const coverFile = new File([pngBytes], 'cover.png', { type: 'image/png' });
    await lib.uploadPlaylistCover(playlist.id, coverFile);
    const coverUrl = await lib.createPlaylistCoverUrl(playlist.id);
    check('cover blob url', Boolean(coverUrl && coverUrl.startsWith('blob:')));
    const coverFetch = await fetch(coverUrl as string);
    const coverData = await coverFetch.arrayBuffer();
    check('cover bytes round trip', coverData.byteLength === pngBytes.byteLength);
    lib.releaseCoverUrl(coverUrl as string);

    // Audio import from a real File, stored in IndexedDB.
    const audioBytes = new Uint8Array(Array.from({ length: 64 }, (_, index) => index));
    const audio = new File([audioBytes], 'Browser Band - Offline Song.mp3', { type: 'audio/mpeg' });
    const imported = await lib.importAudioFiles([audio]);
    check('audio imported', imported.imported.length === 1 && imported.rejected.length === 0);
    const track: Track = imported.imported[0]!;
    check('audio metadata parsed', track.title === 'Offline Song' && track.artist === 'Browser Band');
    check('audio size recorded', track.audio?.size === 64 && track.audio?.mime === 'audio/mpeg');

    // Offline playback URL from the stored bytes.
    const playUrl = await lib.createPlaybackUrl(track.id);
    check('playback blob url', Boolean(playUrl && playUrl.startsWith('blob:')));
    const playedBytes = new Uint8Array(await (await fetch(playUrl as string)).arrayBuffer());
    check('playback bytes round trip', playedBytes.byteLength === 64 && playedBytes[0] === 0 && playedBytes[63] === 63);
    lib.releasePlaybackUrl(playUrl as string);

    // Playlist edits, likes, metadata, smart playlist, bin, history and export.
    await lib.addTracksToPlaylist(playlist.id, [track.id]);
    check('playlist track order', lib.getPlaylistTracks(playlist.id)[0]?.id === track.id);
    await lib.updateTrack(track.id, { genre: 'Rock', year: 2001 });
    await lib.setLiked(track.id, true);
    const smart = await lib.createSmartPlaylist({
      name: 'Rock picks',
      rules: { match: 'all', rules: [{ field: 'genre', op: 'is', value: 'Rock' }] },
    });
    check('smart playlist resolves', lib.getPlaylistTracks(smart.id).length === 1);

    const temp = await lib.createPlaylist({ name: 'Temp' });
    await lib.deletePlaylist(temp.id);
    check('bin lists deleted playlist', (await lib.listBin()).some((entry) => entry.id === temp.id));
    await lib.restorePlaylist(temp.id);
    check('bin restore works', lib.getPlaylist(temp.id)?.deletedAt === null);

    const recorded = await lib.recordPlay({ trackId: track.id, msPlayed: 180000, completed: true });
    check('play recorded', recorded.recorded === true);
    check('listening today', lib.getListeningTimeToday().plays === 1);
    check('badges earned', lib.getBadges().find((badge) => badge.id === 'first-play')?.earned === true);
    check('daily mixes exist', lib.getDailyMixes().length >= 1 && lib.getSongOfTheDay() !== null);

    await lib.setPrivateSession(true);
    const skipped = await lib.recordPlay({ trackId: track.id, msPlayed: 1000 });
    check('private session skips history', skipped.recorded === false && skipped.reason === 'private-session');
    await lib.setPrivateSession(false);

    const exported = JSON.parse(await lib.exportLibraryJson()) as { tracks: Array<Record<string, unknown>>; playlists: unknown[] };
    check('export has no audio binary', exported.tracks.length === 1 && !('audio' in exported.tracks[0]!) && exported.tracks[0]!.hasAudio === true);
    check('export has active playlists', exported.playlists.length === 3);

    check('browser helpers exported', typeof pickFiles === 'function' && typeof downloadTextFile === 'function');

    // Reopen on a fresh connection: everything must come back from IndexedDB.
    await lib.close();
    lib = null;
    reopened = await openLibrary({ backend: createIndexedDbBackend({ name: dbName }) });
    check('reopen keeps track', reopened.getTrack(track.id)?.title === 'Offline Song');
    check('reopen keeps active playlists', reopened.listPlaylists().length === 3);
    check('reopen keeps liked state', reopened.isLiked(track.id) === true);
    check('reopen keeps history only', reopened.listPlayEvents().length === 1);
    check('reopen keeps settings', reopened.isPrivateSession() === false);

    const blobAfter = await reopened.getAudioBlob(track.id);
    check('reopen keeps audio blob', blobAfter?.size === 64 && blobAfter.data instanceof ArrayBuffer);
    const playAgain = await reopened.createPlaybackUrl(track.id);
    const againBytes = new Uint8Array(await (await fetch(playAgain as string)).arrayBuffer());
    check('playback works after reopen', againBytes.byteLength === 64 && againBytes[10] === 10);
    reopened.releasePlaybackUrl(playAgain as string);

    const coverAgain = await reopened.createPlaylistCoverUrl(playlist.id);
    const coverAgainBytes = await (await fetch(coverAgain as string)).arrayBuffer();
    check('uploaded cover survives reopen', coverAgainBytes.byteLength === pngBytes.byteLength);
    reopened.releaseCoverUrl(coverAgain as string);

    await reopened.close();
    reopened = null;
    await deleteLibraryDatabase(undefined, dbName);
    check('database deleted', true);
    return { ok: true, steps };
  } catch (error) {
    return { ok: false, steps, error: error instanceof Error ? `${error.message}\n${error.stack ?? ''}` : String(error) };
  } finally {
    try {
      if (lib) await lib.close();
      if (reopened) await reopened.close();
    } catch {
      // Ignore close errors during cleanup.
    }
  }
}

declare global {
  interface Window {
    __lumenSmoke?: Promise<SmokeResult> | SmokeResult;
  }
}

const promise = run();
window.__lumenSmoke = promise;
promise.then((result) => {
  window.__lumenSmoke = result;
  const out = document.getElementById('out');
  if (out) out.textContent = JSON.stringify(result, null, 2);
});
