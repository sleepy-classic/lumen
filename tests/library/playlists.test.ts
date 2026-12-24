import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  COVER_MAX_BYTES,
  LibraryError,
  generatedCoverSvg,
  paletteForName,
  type CoverPalette,
} from '../../src/features/library/index.ts';
import { T0, audioFile, createKit, imageFile, makeTrack } from './helpers.ts';

async function expectCode(value: unknown, code: string): Promise<void> {
  try {
    await (typeof value === 'function' ? (value as () => unknown)() : value);
  } catch (error) {
    assert.ok(error instanceof LibraryError, `expected LibraryError, got ${String(error)}`);
    assert.equal((error as LibraryError).code, code);
    return;
  }
  assert.fail(`expected LibraryError ${code}`);
}

describe('playlists', () => {
  it('creates a playlist with defaults and persists it across reopen', async () => {
    const kit = await createKit();
    const created = await kit.lib.createPlaylist({ name: '  Road trip  ' });
    assert.equal(created.id, 'pl_1');
    assert.equal(created.name, 'Road trip');
    assert.equal(created.kind, 'manual');
    assert.deepEqual(created.trackIds, []);
    assert.deepEqual(created.cover, { kind: 'none' });
    assert.equal(created.pinnedAt, null);
    assert.equal(created.deletedAt, null);
    assert.equal(created.createdAt, T0);
    assert.equal(created.order, 0);

    const second = await kit.lib.createPlaylist({ name: 'Focus', description: ' Deep work ' });
    assert.equal(second.order, 1);
    assert.equal(second.description, 'Deep work');

    await kit.reopen();
    const list = kit.lib.listPlaylists();
    assert.deepEqual(list.map((item) => item.name), ['Road trip', 'Focus']);
    assert.equal(list[0]!.trackCount, 0);
  });

  it('rejects empty names and unknown playlists', async () => {
    const kit = await createKit();
    await expectCode(kit.lib.createPlaylist({ name: '   ' }), 'INVALID_NAME');
    await expectCode(kit.lib.createSmartPlaylist({ name: '', rules: { match: 'all', rules: [{ field: 'liked', value: true }] } }), 'INVALID_NAME');
    await expectCode(kit.lib.createFolder('  '), 'INVALID_NAME');
    assert.equal(kit.lib.getPlaylist('missing'), undefined);
    await expectCode(() => kit.lib.getPlaylistTracks('missing'), 'PLAYLIST_NOT_FOUND');
    await expectCode(kit.lib.updatePlaylist('missing', { name: 'X' }), 'PLAYLIST_NOT_FOUND');
  });

  it('edits name, description and folder, and counts playlists per folder', async () => {
    const kit = await createKit();
    const folder = await kit.lib.createFolder(' Drive ');
    assert.equal(folder.name, 'Drive');
    assert.equal(folder.id, 'fd_1');

    const playlist = await kit.lib.createPlaylist({ name: 'Old name' });
    const updated = await kit.lib.updatePlaylist(playlist.id, {
      name: 'Autobahn',
      description: '  Fast songs  ',
      folderId: folder.id,
    });
    assert.equal(updated.name, 'Autobahn');
    assert.equal(updated.description, 'Fast songs');
    assert.equal(updated.folderId, folder.id);
    assert.ok(updated.updatedAt >= playlist.updatedAt);

    const folders = kit.lib.listFolders();
    assert.equal(folders.length, 1);
    assert.equal(folders[0]!.playlistCount, 1);

    const inFolder = kit.lib.listPlaylists({ query: { folderId: folder.id } });
    assert.deepEqual(inFolder.map((item) => item.name), ['Autobahn']);
    assert.deepEqual(kit.lib.listPlaylists({ query: { folderId: null } }).map((item) => item.name), []);

    const moved = await kit.lib.movePlaylistToFolder(playlist.id, null);
    assert.equal(moved.folderId, null);
    assert.equal(kit.lib.listFolders()[0]!.playlistCount, 0);

    await expectCode(kit.lib.updatePlaylist(playlist.id, { folderId: 'missing-folder' }), 'FOLDER_NOT_FOUND');
    await expectCode(kit.lib.createPlaylist({ name: 'X', folderId: 'missing-folder' }), 'FOLDER_NOT_FOUND');
  });

  it('adds, positions, moves and removes tracks', async () => {
    const seedTracks = ['a', 'b', 'c', 'd'].map((suffix) =>
      makeTrack(`seed-trk-${suffix}`, { title: `Song ${suffix.toUpperCase()}` }),
    );
    const kit = await createKit({ tracks: seedTracks });
    const [a, b, c, d] = ['a', 'b', 'c', 'd'].map((suffix) => `seed-trk-${suffix}`);

    const playlist = await kit.lib.createPlaylist({ name: 'Mix', trackIds: [a!, b!] });
    assert.deepEqual(playlist.trackIds, [a, b]);

    let updated = await kit.lib.addTracksToPlaylist(playlist.id, [c!, a!, c!]);
    assert.deepEqual(updated.trackIds, [a, b, c]);

    updated = await kit.lib.addTracksToPlaylist(playlist.id, [d!], 1);
    assert.deepEqual(updated.trackIds, [a, d, b, c]);

    updated = await kit.lib.movePlaylistTrack(playlist.id, 3, 0);
    assert.deepEqual(updated.trackIds, [c, a, d, b]);

    const tracks = kit.lib.getPlaylistTracks(playlist.id);
    assert.deepEqual(tracks.map((track) => track.title), ['Song C', 'Song A', 'Song D', 'Song B']);

    const sorted = kit.lib.getPlaylistTracks(playlist.id, { sort: { key: 'title', direction: 'desc' } });
    assert.deepEqual(sorted.map((track) => track.title), ['Song D', 'Song C', 'Song B', 'Song A']);

    updated = await kit.lib.removeTrackFromPlaylist(playlist.id, b!);
    assert.deepEqual(updated.trackIds, [c, a, d]);

    updated = await kit.lib.setPlaylistTracks(playlist.id, [d!, c!]);
    assert.deepEqual(updated.trackIds, [d, c]);

    // Adding position clamps to the list length.
    updated = await kit.lib.addTracksToPlaylist(playlist.id, [a!], 99);
    assert.deepEqual(updated.trackIds, [d, c, a]);

    await kit.reopen();
    assert.deepEqual(kit.lib.getPlaylist(playlist.id)?.trackIds, [d, c, a]);
  });

  it('rejects invalid track lists and indexes', async () => {
    const kit = await createKit({ tracks: [makeTrack('seed-trk-a'), makeTrack('seed-trk-b')] });
    const playlist = await kit.lib.createPlaylist({ name: 'Mix', trackIds: ['seed-trk-a', 'seed-trk-b'] });

    await expectCode(kit.lib.setPlaylistTracks(playlist.id, ['seed-trk-a', 'seed-trk-a']), 'INVALID_TRACK_LIST');
    await expectCode(kit.lib.createPlaylist({ name: 'Dup', trackIds: ['seed-trk-a', 'seed-trk-a'] }), 'INVALID_TRACK_LIST');
    await expectCode(kit.lib.setPlaylistTracks(playlist.id, ['seed-trk-a', 'nope']), 'TRACK_NOT_FOUND');
    await expectCode(kit.lib.addTracksToPlaylist(playlist.id, ['nope']), 'TRACK_NOT_FOUND');
    await expectCode(kit.lib.movePlaylistTrack(playlist.id, 0, 5), 'INVALID_INDEX');
    await expectCode(kit.lib.movePlaylistTrack(playlist.id, -1, 0), 'INVALID_INDEX');
    await expectCode(kit.lib.movePlaylistTrack(playlist.id, 0.5, 1), 'INVALID_INDEX');
    await expectCode(kit.lib.addTracksToPlaylist(playlist.id, ['seed-trk-a'], 1.5), 'INVALID_INDEX');

    // Moving onto the same index is a no-op, and removing a missing track is a no-op.
    assert.deepEqual((await kit.lib.movePlaylistTrack(playlist.id, 1, 1)).trackIds, ['seed-trk-a', 'seed-trk-b']);
    assert.deepEqual((await kit.lib.removeTrackFromPlaylist(playlist.id, 'missing')).trackIds, ['seed-trk-a', 'seed-trk-b']);
  });

  it('pins playlists, shows them first and lists them by pin time', async () => {
    const kit = await createKit();
    const a = await kit.lib.createPlaylist({ name: 'Alpha' });
    const b = await kit.lib.createPlaylist({ name: 'Beta' });
    const c = await kit.lib.createPlaylist({ name: 'Gamma' });

    assert.deepEqual(kit.lib.listPlaylists().map((p) => p.name), ['Alpha', 'Beta', 'Gamma']);

    kit.advance(1000);
    let pinned = await kit.lib.setPinned(c.id, true);
    assert.equal(pinned.pinnedAt, T0 + 1000);
    kit.advance(1000);
    pinned = await kit.lib.setPinned(a.id, true);
    assert.equal(pinned.pinnedAt, T0 + 2000);

    // Pinned playlists come first in manual order; the rest follow in their own order.
    assert.deepEqual(kit.lib.listPlaylists().map((p) => p.name), ['Alpha', 'Gamma', 'Beta']);
    assert.deepEqual(kit.lib.listPinnedPlaylists().map((p) => p.name), ['Alpha', 'Gamma']);
    assert.deepEqual(kit.lib.listPlaylists({ query: { pinned: true } }).map((p) => p.name), ['Alpha', 'Gamma']);
    assert.deepEqual(kit.lib.listPlaylists({ query: { pinned: false } }).map((p) => p.name), ['Beta']);

    // Setting pinned again keeps the original pin time.
    const again = await kit.lib.setPinned(a.id, true);
    assert.equal(again.pinnedAt, T0 + 2000);

    const unpinned = await kit.lib.setPinned(c.id, false);
    assert.equal(unpinned.pinnedAt, null);
    assert.deepEqual(kit.lib.listPlaylists().map((p) => p.name), ['Alpha', 'Beta', 'Gamma']);

    assert.equal(await kit.lib.togglePinned(b.id), true);
    assert.equal(await kit.lib.togglePinned(b.id), false);
  });

  it('reorders playlists and validates the order list', async () => {
    const kit = await createKit();
    const a = await kit.lib.createPlaylist({ name: 'A' });
    const b = await kit.lib.createPlaylist({ name: 'B' });
    const c = await kit.lib.createPlaylist({ name: 'C' });

    await kit.lib.reorderPlaylists([c.id, a.id]);
    assert.deepEqual(kit.lib.listPlaylists().map((p) => p.name), ['C', 'A', 'B']);
    assert.deepEqual(kit.lib.listPlaylists().map((p) => p.order), [0, 1, 2]);

    await kit.lib.reorderPlaylists([b.id]);
    assert.deepEqual(kit.lib.listPlaylists().map((p) => p.name), ['B', 'C', 'A']);

    await expectCode(kit.lib.reorderPlaylists([a.id, a.id]), 'INVALID_PLAYLIST_ORDER');
    await expectCode(kit.lib.reorderPlaylists(['nope']), 'PLAYLIST_NOT_FOUND');
    await kit.lib.deletePlaylist(a.id);
    await expectCode(kit.lib.reorderPlaylists([a.id]), 'PLAYLIST_DELETED');

    await kit.reopen();
    assert.deepEqual(kit.lib.listPlaylists().map((p) => p.name), ['B', 'C']);
  });

  it('filters and sorts playlists', async () => {
    const kit = await createKit({ tracks: [makeTrack('seed-trk-a'), makeTrack('seed-trk-b')] });
    const folder = await kit.lib.createFolder('Folder');
    const alpha = await kit.lib.createPlaylist({ name: 'Alpha', folderId: folder.id, trackIds: ['seed-trk-a'] });
    const beta = await kit.lib.createPlaylist({ name: 'Beta', description: 'quiet evening', trackIds: ['seed-trk-a', 'seed-trk-b'] });
    kit.advance(5000);
    const gamma = await kit.lib.createSmartPlaylist({
      name: 'Gamma',
      folderId: folder.id,
      rules: { match: 'all', rules: [{ field: 'liked', value: true }] },
    });
    await kit.lib.setPinned(beta.id, true);

    assert.deepEqual(kit.lib.listPlaylists({ query: { folderId: folder.id } }).map((p) => p.name), ['Alpha', 'Gamma']);
    assert.deepEqual(kit.lib.listPlaylists({ query: { folderId: null } }).map((p) => p.name), ['Beta']);
    assert.deepEqual(kit.lib.listPlaylists({ query: { text: 'amm' } }).map((p) => p.name), ['Gamma']);
    assert.deepEqual(kit.lib.listPlaylists({ query: { text: 'QUIET' } }).map((p) => p.name), ['Beta']);
    assert.deepEqual(kit.lib.listPlaylists({ query: { kind: 'smart' } }).map((p) => p.name), ['Gamma']);
    assert.deepEqual(kit.lib.listPlaylists({ query: { kind: 'manual', pinned: false } }).map((p) => p.name), ['Alpha']);

    // Explicit sort by name ignores the pinned-first rule.
    assert.deepEqual(kit.lib.listPlaylists({ sort: { key: 'name', direction: 'asc' } }).map((p) => p.name), ['Alpha', 'Beta', 'Gamma']);
    assert.deepEqual(kit.lib.listPlaylists({ sort: { key: 'name', direction: 'desc' } }).map((p) => p.name), ['Gamma', 'Beta', 'Alpha']);
    assert.deepEqual(kit.lib.listPlaylists({ sort: { key: 'trackCount', direction: 'desc' } }).map((p) => p.name), ['Beta', 'Alpha', 'Gamma']);
    assert.deepEqual(kit.lib.listPlaylists({ sort: { key: 'createdAt', direction: 'asc' } }).map((p) => p.name), ['Alpha', 'Beta', 'Gamma']);
    assert.deepEqual(kit.lib.listPlaylists({ sort: { key: 'pinnedAt', direction: 'desc' } }).map((p) => p.name), ['Beta', 'Alpha', 'Gamma']);
    assert.equal(alpha.id.length > 0 && gamma.id.length > 0, true);
  });

  it('creates, renames and deletes folders; playlists move to the top level', async () => {
    const kit = await createKit();
    const work = await kit.lib.createFolder('Work');
    const chill = await kit.lib.createFolder('Chill');
    const inWork = await kit.lib.createPlaylist({ name: 'Planning', folderId: work.id });
    const inBin = await kit.lib.createPlaylist({ name: 'Old', folderId: work.id });
    await kit.lib.deletePlaylist(inBin.id);

    const renamed = await kit.lib.renameFolder(work.id, 'Office');
    assert.equal(renamed.name, 'Office');
    assert.deepEqual(kit.lib.listFolders().map((f) => f.name), ['Chill', 'Office']);
    assert.equal(kit.lib.listFolders().find((f) => f.id === work.id)?.playlistCount, 1);

    await kit.lib.deleteFolder(work.id);
    assert.deepEqual(kit.lib.listFolders().map((f) => f.name), ['Chill']);
    assert.equal(kit.lib.getPlaylist(inWork.id)?.folderId, null);
    assert.equal(kit.lib.getPlaylist(inBin.id)?.folderId, null);

    await expectCode(kit.lib.renameFolder('missing', 'X'), 'FOLDER_NOT_FOUND');
    await expectCode(kit.lib.deleteFolder('missing'), 'FOLDER_NOT_FOUND');
    await expectCode(kit.lib.deleteFolder(work.id), 'FOLDER_NOT_FOUND');

    // Folder search and sorting.
    await kit.lib.createFolder('Archive');
    assert.deepEqual(kit.lib.listFolders({ query: { text: 'chill' } }).map((f) => f.name), ['Chill']);
    assert.deepEqual(kit.lib.listFolders({ sort: { key: 'name', direction: 'desc' } }).map((f) => f.name), ['Chill', 'Archive']);
    assert.equal(chill.id.length > 0, true);
  });

  it('generates a cover from the playlist name and refreshes it on rename', async () => {
    const kit = await createKit();
    const playlist = await kit.lib.createPlaylist({ name: 'Road Trip', cover: { kind: 'generated' } });
    assert.equal(playlist.cover.kind, 'generated');
    const cover = playlist.cover as { kind: 'generated'; palette: CoverPalette; seed: string };
    assert.equal(cover.palette, paletteForName('Road Trip'));
    assert.equal(cover.seed, 'Road Trip');
    assert.equal(kit.lib.getPlaylistCoverSvg(playlist.id), generatedCoverSvg({ palette: cover.palette, seed: 'Road Trip' }));
    assert.equal(await kit.lib.createPlaylistCoverUrl(playlist.id), null);

    const renamed = await kit.lib.updatePlaylist(playlist.id, { name: 'Night Drive' });
    assert.equal(renamed.cover.kind, 'generated');
    const renamedCover = renamed.cover as { kind: 'generated'; palette: CoverPalette; seed: string };
    assert.equal(renamedCover.seed, 'Night Drive');
    assert.equal(kit.lib.getPlaylistCoverSvg(playlist.id), generatedCoverSvg({ palette: renamedCover.palette, seed: 'Night Drive' }));

    // A custom seed stays unchanged when the name changes.
    await kit.lib.setGeneratedCover(playlist.id, { palette: 'dusk', seed: 'fixed seed' });
    const kept = await kit.lib.updatePlaylist(playlist.id, { name: 'Another Name' });
    assert.deepEqual(kept.cover, { kind: 'generated', palette: 'dusk', seed: 'fixed seed' });

    await expectCode(
      kit.lib.setGeneratedCover(playlist.id, { palette: 'neon' as CoverPalette }),
      'INVALID_COVER',
    );
    assert.equal(kit.lib.getPlaylistCoverSvg('missing'), null);

    // Generated cover input can be passed on create.
    const custom = await kit.lib.createPlaylist({ name: 'Custom', cover: { kind: 'generated', palette: 'moss', seed: 'Custom' } });
    assert.deepEqual(custom.cover, { kind: 'generated', palette: 'moss', seed: 'Custom' });
  });

  it('uploads a cover image, creates an object URL and removes replaced blobs', async () => {
    const kit = await createKit();
    const playlist = await kit.lib.createPlaylist({ name: 'Cover test' });

    const uploaded = await kit.lib.uploadPlaylistCover(playlist.id, imageFile('cover.png', 'image/png', 512));
    assert.equal(uploaded.cover.kind, 'uploaded');
    const firstCover = uploaded.cover as { kind: 'uploaded'; blobKey: string; mime: string; size: number };
    assert.equal(firstCover.mime, 'image/png');
    assert.equal(firstCover.size, 512);
    assert.ok(firstCover.blobKey.startsWith(`cover:${playlist.id}:`));
    const firstBlob = await kit.backend.getBlob(firstCover.blobKey);
    assert.equal(firstBlob?.size, 512);

    const url = await kit.lib.createPlaylistCoverUrl(playlist.id);
    assert.ok(url && url.startsWith('blob:'));
    kit.lib.releaseCoverUrl(url as string);

    const second = await kit.lib.uploadPlaylistCover(playlist.id, imageFile('cover.webp', 'image/webp', 1024));
    const secondCover = second.cover as { kind: 'uploaded'; blobKey: string };
    assert.notEqual(secondCover.blobKey, firstCover.blobKey);
    assert.equal(await kit.backend.getBlob(firstCover.blobKey), undefined);
    assert.equal((await kit.backend.getBlob(secondCover.blobKey))?.size, 1024);

    const cleared = await kit.lib.setPlaylistCoverNone(playlist.id);
    assert.deepEqual(cleared.cover, { kind: 'none' });
    assert.equal(await kit.backend.getBlob(secondCover.blobKey), undefined);
    assert.equal(await kit.lib.createPlaylistCoverUrl(playlist.id), null);
  });

  it('rejects bad cover files and edits of deleted playlists', async () => {
    const kit = await createKit();
    const playlist = await kit.lib.createPlaylist({ name: 'Cover test' });

    await expectCode(kit.lib.uploadPlaylistCover(playlist.id, imageFile('x.svg', 'image/svg+xml', 100)), 'COVER_UNSUPPORTED_TYPE');
    await expectCode(
      kit.lib.uploadPlaylistCover(playlist.id, imageFile('big.jpg', 'image/jpeg', COVER_MAX_BYTES + 1, { unreadable: true })),
      'COVER_TOO_LARGE',
    );

    const cover = await kit.lib.uploadPlaylistCover(playlist.id, imageFile('ok.jpg', 'image/jpeg', 100));
    const blobKey = (cover.cover as { blobKey: string }).blobKey;

    await kit.lib.deletePlaylist(playlist.id);
    await expectCode(kit.lib.uploadPlaylistCover(playlist.id, imageFile('ok.png', 'image/png', 100)), 'PLAYLIST_DELETED');
    await expectCode(kit.lib.setGeneratedCover(playlist.id), 'PLAYLIST_DELETED');
    await expectCode(kit.lib.setPlaylistCoverNone(playlist.id), 'PLAYLIST_DELETED');

    // Hard delete removes the uploaded image blob.
    await kit.lib.deletePlaylistPermanently(playlist.id);
    assert.equal(await kit.backend.getBlob(blobKey), undefined);
  });

  it('returns defensive copies of playlists and track views', async () => {
    const kit = await createKit({ tracks: [makeTrack('seed-trk-a', { title: 'Song A' })] });
    const playlist = await kit.lib.createPlaylist({ name: 'Copy test', trackIds: ['seed-trk-a'] });
    playlist.trackIds.push('hacked');
    playlist.name = 'Hacked';
    assert.equal(kit.lib.getPlaylist(playlist.id)?.name, 'Copy test');
    assert.deepEqual(kit.lib.getPlaylist(playlist.id)?.trackIds, ['seed-trk-a']);

    const views = kit.lib.listTracks();
    views[0]!.title = 'Changed';
    views[0]!.audio!.size = 1;
    const again = kit.lib.getTrack('seed-trk-a');
    assert.equal(again?.title, 'Song A');
    assert.equal(again?.audio?.size, 2048);

    const fromPlaylist = kit.lib.getPlaylistTracks(playlist.id);
    fromPlaylist[0]!.stats.playedCount = 99;
    assert.equal(kit.lib.getTrackStats('seed-trk-a').playedCount, 0);
  });

  it('updates track metadata and toggles likes', async () => {
    const kit = await createKit({ tracks: [makeTrack('seed-trk-a', { title: 'Song A', artist: 'Artist A' })] });
    const updated = await kit.lib.updateTrack('seed-trk-a', {
      album: ' Album ',
      genre: ' Rock ',
      year: 1999,
      durationSec: 210.5,
      explicit: true,
    });
    assert.equal(updated.album, 'Album');
    assert.equal(updated.genre, 'Rock');
    assert.equal(updated.year, 1999);
    assert.equal(updated.durationSec, 210.5);
    assert.equal(updated.explicit, true);

    await expectCode(kit.lib.updateTrack('seed-trk-a', { title: '  ' }), 'INVALID_NAME');
    await expectCode(kit.lib.updateTrack('seed-trk-a', { year: 99 }), 'INVALID_TRACK');
    await expectCode(kit.lib.updateTrack('seed-trk-a', { durationSec: -1 }), 'INVALID_TRACK');
    await expectCode(kit.lib.updateTrack('missing', { title: 'X' }), 'TRACK_NOT_FOUND');

    kit.advance(1000);
    assert.equal(await kit.lib.toggleLike('seed-trk-a'), true);
    assert.equal(kit.lib.isLiked('seed-trk-a'), true);
    assert.equal(kit.lib.getTrack('seed-trk-a')?.likedAt, T0 + 1000);
    assert.deepEqual(kit.lib.listLiked().map((t) => t.id), ['seed-trk-a']);

    // Liking again keeps the first like time.
    await kit.lib.setLiked('seed-trk-a', true);
    assert.equal(kit.lib.getTrack('seed-trk-a')?.likedAt, T0 + 1000);

    assert.equal(await kit.lib.toggleLike('seed-trk-a'), false);
    assert.deepEqual(kit.lib.listLiked(), []);
    await expectCode(kit.lib.toggleLike('missing'), 'TRACK_NOT_FOUND');
  });

  it('imports an audio file through the library and exposes usage', async () => {
    const kit = await createKit();
    const result = await kit.lib.importAudioFiles([audioFile('The Band - Song One.mp3', { content: '1234567890' })]);
    assert.equal(result.rejected.length, 0);
    assert.equal(result.imported.length, 1);
    const track = result.imported[0]!;
    assert.equal(track.artist, 'The Band');
    assert.equal(track.title, 'Song One');
    assert.equal(track.source, 'local');
    assert.equal(track.audio?.size, 10);
    assert.equal(kit.lib.hasAudio(track.id), true);
    assert.deepEqual(kit.lib.getAudioUsage(), { count: 1, totalBytes: 10 });
  });
});
