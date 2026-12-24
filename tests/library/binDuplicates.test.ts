import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  LibraryError,
  compareKeepCandidates,
  duplicateArtistKey,
  duplicateKey,
  duplicateTitleKey,
  findDuplicateGroups,
  statsLookupFromMap,
  computeTrackStats,
  type Track,
} from '../../src/features/library/index.ts';
import { DAY, T0, createKit, imageFile, makePlaylist, makeTrack } from './helpers.ts';

async function expectCode(value: unknown, code: string): Promise<LibraryError> {
  try {
    await (typeof value === 'function' ? (value as () => unknown)() : value);
  } catch (error) {
    assert.ok(error instanceof LibraryError, `expected LibraryError, got ${String(error)}`);
    assert.equal((error as LibraryError).code, code);
    return error as LibraryError;
  }
  assert.fail(`expected LibraryError ${code}`);
  throw new Error('unreachable');
}

describe('bin with soft delete and 30-day restore', () => {
  it('soft deletes a playlist into the bin and hides it from active views', async () => {
    const kit = await createKit({ tracks: [makeTrack('seed-trk-a')] });
    const playlist = await kit.lib.createPlaylist({ name: 'Road trip', trackIds: ['seed-trk-a'] });
    await kit.lib.setPinned(playlist.id, true);

    const deleted = await kit.lib.deletePlaylist(playlist.id);
    assert.equal(deleted.deletedAt, T0);
    assert.deepEqual(kit.lib.listPlaylists(), []);
    assert.deepEqual(kit.lib.listPinnedPlaylists(), []);
    assert.equal(kit.lib.listPlaylists({ includeDeleted: true }).length, 1);
    assert.equal(kit.lib.getPlaylist(playlist.id)?.name, 'Road trip');

    await expectCode(() => kit.lib.getPlaylistTracks(playlist.id), 'PLAYLIST_DELETED');
    await expectCode(kit.lib.updatePlaylist(playlist.id, { name: 'Renamed' }), 'PLAYLIST_DELETED');
    await expectCode(kit.lib.deletePlaylist(playlist.id), 'PLAYLIST_DELETED');
    await expectCode(kit.lib.addTracksToPlaylist(playlist.id, []), 'PLAYLIST_DELETED');
    await expectCode(kit.lib.setPinned(playlist.id, false), 'PLAYLIST_DELETED');
    await expectCode(kit.lib.deletePlaylist('missing'), 'PLAYLIST_NOT_FOUND');
  });

  it('lists bin entries with expiry, days left, search and sorting', async () => {
    const kit = await createKit({ tracks: [makeTrack('seed-trk-a')] });
    const alpha = await kit.lib.createPlaylist({ name: 'Alpha', trackIds: ['seed-trk-a'] });
    const beta = await kit.lib.createPlaylist({ name: 'Beta' });

    kit.advance(DAY);
    await kit.lib.deletePlaylist(alpha.id);
    kit.advance(DAY);
    await kit.lib.deletePlaylist(beta.id);
    kit.advance(5 * DAY);

    const bin = await kit.lib.listBin();
    assert.deepEqual(bin.map((entry) => entry.name), ['Beta', 'Alpha']);
    assert.equal(bin[0]!.deletedAt, T0 + 2 * DAY);
    assert.equal(bin[0]!.expiresAt, T0 + 32 * DAY);
    assert.equal(bin[0]!.daysLeft, 25);
    assert.equal(bin[1]!.deletedAt, T0 + DAY);
    assert.equal(bin[1]!.expiresAt, T0 + 31 * DAY);
    assert.equal(bin[1]!.daysLeft, 24);
    assert.equal(bin[1]!.trackCount, 1);

    assert.deepEqual((await kit.lib.listBin({ query: { text: 'alp' } })).map((entry) => entry.name), ['Alpha']);
    assert.deepEqual((await kit.lib.listBin({ sort: { key: 'name', direction: 'asc' } })).map((entry) => entry.name), ['Alpha', 'Beta']);
  });

  it('restores a playlist from the bin with all its settings', async () => {
    const kit = await createKit({ tracks: [makeTrack('seed-trk-a')] });
    const folder = await kit.lib.createFolder('Folder');
    const playlist = await kit.lib.createPlaylist({ name: 'Mix', folderId: folder.id, trackIds: ['seed-trk-a'] });
    await kit.lib.setPinned(playlist.id, true);
    await kit.lib.setGeneratedCover(playlist.id, { palette: 'moss' });
    await kit.lib.deletePlaylist(playlist.id);

    const restored = await kit.lib.restorePlaylist(playlist.id);
    assert.equal(restored.deletedAt, null);
    assert.equal(restored.name, 'Mix');
    assert.equal(restored.folderId, folder.id);
    assert.equal(restored.pinnedAt, T0);
    assert.deepEqual(restored.trackIds, ['seed-trk-a']);
    assert.deepEqual(restored.cover, { kind: 'generated', palette: 'moss', seed: 'Mix' });
    assert.equal(restored.trackCount, 1);
    assert.deepEqual(await kit.lib.listBin(), []);
    assert.deepEqual(kit.lib.listPlaylists().map((item) => item.name), ['Mix']);

    await expectCode(kit.lib.restorePlaylist(playlist.id), 'PLAYLIST_NOT_DELETED');
    await expectCode(kit.lib.restorePlaylist('missing'), 'PLAYLIST_NOT_FOUND');

    // Restoring works across a reload.
    await kit.lib.deletePlaylist(playlist.id);
    await kit.reopen();
    assert.equal((await kit.lib.listBin()).length, 1);
    await kit.lib.restorePlaylist(playlist.id);
    assert.equal(kit.lib.listPlaylists().length, 1);
  });

  it('purges bin entries after 30 days and removes their cover images', async () => {
    const kit = await createKit();
    const playlist = await kit.lib.createPlaylist({ name: 'Old', cover: { kind: 'generated' } });
    await kit.lib.setPinned(playlist.id, true);
    const binned = await kit.lib.deletePlaylist(playlist.id);
    const cover = await kit.lib.createPlaylistCoverUrl(playlist.id);
    // Generated covers have no blob, so upload one on a second playlist to check cleanup.
    const second = await kit.lib.createPlaylist({ name: 'With image' });
    const uploaded = await kit.lib.uploadPlaylistCover(second.id, imageFile('c.png', 'image/png', 100));
    const coverKey = (uploaded.cover as { blobKey: string }).blobKey;
    await kit.lib.deletePlaylist(second.id);

    // One millisecond before expiry the playlist can still be restored.
    kit.setNow(T0 + 30 * DAY - 1);
    assert.equal(await kit.lib.purgeExpiredBin(), 0);
    assert.equal((await kit.lib.listBin()).find((entry) => entry.id === playlist.id)?.daysLeft, 1);

    kit.setNow(T0 + 30 * DAY);
    assert.equal(await kit.lib.purgeExpiredBin(), 2);
    assert.deepEqual(await kit.lib.listBin(), []);
    assert.equal(kit.lib.getPlaylist(playlist.id), undefined);
    assert.equal(kit.lib.getPlaylist(second.id), undefined);
    assert.equal(await kit.backend.getBlob(coverKey), undefined);
    assert.equal((await kit.backend.getAll('playlists')).length, 0);
    assert.equal(cover, null);
    assert.equal(binned.deletedAt, T0);

    // An expired entry reports BIN_EXPIRED on restore and is removed.
    const third = await kit.lib.createPlaylist({ name: 'Late' });
    await kit.lib.deletePlaylist(third.id);
    kit.advance(31 * DAY);
    await expectCode(kit.lib.restorePlaylist(third.id), 'BIN_EXPIRED');
    assert.equal(kit.lib.getPlaylist(third.id), undefined);
  });

  it('purges expired bin entries automatically when the library opens', async () => {
    const kit = await createKit(
      {
        playlists: [
          makePlaylist('seed-pl-expired', { name: 'Expired', deletedAt: T0 - 31 * DAY }),
          makePlaylist('seed-pl-fresh', { name: 'Fresh', deletedAt: T0 - 2 * DAY }),
        ],
      },
      { autoPurgeBin: false },
    );
    assert.equal(kit.lib.listPlaylists({ includeDeleted: true }).length, 2);

    await kit.reopen({ autoPurgeBin: true });
    const remaining = await kit.lib.listBin();
    assert.deepEqual(remaining.map((entry) => entry.name), ['Fresh']);
    assert.equal(kit.lib.getPlaylist('seed-pl-expired'), undefined);
  });

  it('empties the bin and deletes playlists permanently', async () => {
    const kit = await createKit();
    const a = await kit.lib.createPlaylist({ name: 'A' });
    const b = await kit.lib.createPlaylist({ name: 'B' });
    const c = await kit.lib.createPlaylist({ name: 'C' });

    await kit.lib.deletePlaylist(a.id);
    await kit.lib.deletePlaylist(b.id);
    assert.equal(await kit.lib.emptyBin(), 2);
    assert.deepEqual(await kit.lib.listBin(), []);
    assert.deepEqual(kit.lib.listPlaylists().map((item) => item.name), ['C']);

    await kit.lib.deletePlaylistPermanently(c.id);
    assert.equal(kit.lib.getPlaylist(c.id), undefined);
    assert.deepEqual(kit.lib.listPlaylists(), []);
    await expectCode(kit.lib.deletePlaylistPermanently(c.id), 'PLAYLIST_NOT_FOUND');
    assert.equal(await kit.lib.emptyBin(), 0);
  });
});

function duplicateSeed(): Track[] {
  return [
    makeTrack('seed-d1', { title: 'Song One', artist: 'The Band', audio: { key: 'audio:seed-d1', fileName: 'd1.mp3', mime: 'audio/mpeg', size: 5000 }, addedAt: T0 - 10 * DAY }),
    makeTrack('seed-d2', { title: 'song one (Remastered 2011)', artist: 'The Band', audio: { key: 'audio:seed-d2', fileName: 'd2.mp3', mime: 'audio/mpeg', size: 3000 }, addedAt: T0 - 5 * DAY }),
    makeTrack('seed-d3', { title: 'Song One', artist: 'the band feat. Guest', audio: null, source: 'placeholder' }),
    makeTrack('seed-d4', { title: 'Other', artist: 'Artist', audio: { key: 'audio:seed-d4', fileName: 'd4.mp3', mime: 'audio/mpeg', size: 1000 } }),
    makeTrack('seed-d5', { title: 'Café', artist: 'Mötley Crüe', audio: { key: 'audio:seed-d5', fileName: 'd5.mp3', mime: 'audio/mpeg', size: 1000 } }),
    makeTrack('seed-d6', { title: 'Cafe', artist: 'Motley Crue', audio: { key: 'audio:seed-d6', fileName: 'd6.mp3', mime: 'audio/mpeg', size: 2000 } }),
    makeTrack('seed-d7', { title: 'Café (Live)', artist: 'Mötley Crüe', audio: { key: 'audio:seed-d7', fileName: 'd7.mp3', mime: 'audio/mpeg', size: 500 } }),
    makeTrack('seed-d8', { title: 'Song One', artist: 'Different Artist', audio: { key: 'audio:seed-d8', fileName: 'd8.mp3', mime: 'audio/mpeg', size: 900 } }),
    makeTrack('seed-d9', { title: 'Tune (feat. X)', artist: 'A & B', audio: { key: 'audio:seed-d9', fileName: 'd9.mp3', mime: 'audio/mpeg', size: 100 } }),
    makeTrack('seed-d10', { title: 'Tune', artist: 'A and B', audio: { key: 'audio:seed-d10', fileName: 'd10.mp3', mime: 'audio/mpeg', size: 100 } }),
  ];
}

describe('duplicates', () => {
  it('normalizes titles and artists for duplicate keys', () => {
    assert.equal(duplicateTitleKey('Song One (Remastered 2011)'), 'song one');
    assert.equal(duplicateTitleKey('Song One [Live]'), 'song one');
    assert.equal(duplicateTitleKey('Song One feat. Guest'), 'song one');
    assert.equal(duplicateTitleKey('Café'), 'cafe');
    assert.equal(duplicateTitleKey('!!!'), '');
    assert.equal(duplicateArtistKey('The Band feat. Guest'), 'band');
    assert.equal(duplicateArtistKey('A & B'), 'a and b');
    assert.equal(duplicateArtistKey('Mötley Crüe'), 'motley crue');
    assert.equal(
      duplicateKey({ title: 'Café (Live)', artist: 'Mötley Crüe' }),
      duplicateKey({ title: 'Cafe', artist: 'Motley Crue' }),
    );
    assert.notEqual(
      duplicateKey({ title: 'Song One', artist: 'The Band' }),
      duplicateKey({ title: 'Song One', artist: 'Different Artist' }),
    );
  });

  it('orders keep candidates by audio presence, file size, duration, added date and id', () => {
    const base = makeTrack('seed-x', { title: 'T', artist: 'A' });
    const noAudio = makeTrack('seed-0', { title: 'T', artist: 'A', audio: null });
    const small = makeTrack('seed-1', { title: 'T', artist: 'A', audio: { key: 'k1', fileName: 'a.mp3', mime: 'audio/mpeg', size: 100 } });
    const big = makeTrack('seed-2', { title: 'T', artist: 'A', audio: { key: 'k2', fileName: 'b.mp3', mime: 'audio/mpeg', size: 500 } });
    assert.ok(compareKeepCandidates(small, noAudio) < 0);
    assert.ok(compareKeepCandidates(big, small) < 0);

    const longer = makeTrack('seed-2', { title: 'T', artist: 'A', durationSec: 300, audio: { key: 'k2', fileName: 'b.mp3', mime: 'audio/mpeg', size: 500 } });
    assert.ok(compareKeepCandidates(longer, big) < 0);

    const earlier = makeTrack('seed-2', { title: 'T', artist: 'A', durationSec: 300, addedAt: T0 - DAY, audio: { key: 'k2', fileName: 'b.mp3', mime: 'audio/mpeg', size: 500 } });
    assert.ok(compareKeepCandidates(earlier, longer) < 0);

    const sameButLowerId = makeTrack('seed-1', { title: 'T', artist: 'A', durationSec: 300, addedAt: T0 - DAY, audio: { key: 'k2', fileName: 'b.mp3', mime: 'audio/mpeg', size: 500 } });
    assert.ok(compareKeepCandidates(sameButLowerId, earlier) < 0);
    assert.equal(compareKeepCandidates(base, base), 0);
  });

  it('finds duplicate groups by title and artist and suggests the best copy to keep', async () => {
    const kit = await createKit({ tracks: duplicateSeed() });
    const groups = kit.lib.listDuplicates();
    assert.equal(groups.length, 3);

    // Each group is titled after its suggested keep copy.
    assert.deepEqual(groups.map((group) => group.title), ['Cafe', 'Song One', 'Tune (feat. X)']);

    const cafe = groups[0]!;
    assert.deepEqual(cafe.tracks.map((track) => track.id), ['seed-d6', 'seed-d5', 'seed-d7']);
    assert.equal(cafe.suggestedKeepId, 'seed-d6');
    assert.deepEqual(cafe.duplicateIds, ['seed-d5', 'seed-d7']);
    assert.equal(cafe.key, duplicateKey({ title: 'Café', artist: 'Mötley Crüe' }));

    const song = groups[1]!;
    assert.equal(song.title, 'Song One');
    assert.equal(song.tracks.length, 3);
    assert.equal(song.suggestedKeepId, 'seed-d1');
    assert.deepEqual(song.duplicateIds, ['seed-d2', 'seed-d3']);
    assert.ok(song.tracks.every((track) => typeof track.stats.playedCount === 'number'));

    const tune = groups[2]!;
    assert.equal(tune.suggestedKeepId, 'seed-d9');
    assert.deepEqual(tune.duplicateIds, ['seed-d10']);

    const allIds = groups.flatMap((group) => group.tracks.map((track) => track.id));
    assert.equal(allIds.includes('seed-d4'), false);
    assert.equal(allIds.includes('seed-d8'), false);
  });

  it('filters duplicates by query and explicit filter', async () => {
    const tracks = duplicateSeed().map((track) => (track.id === 'seed-d2' ? { ...track, explicit: true } : track));
    const kit = await createKit({ tracks });

    assert.deepEqual(kit.lib.listDuplicates({ query: { text: 'cafe' } }).map((group) => group.title), ['Cafe']);
    assert.deepEqual(kit.lib.listDuplicates({ query: { artist: 'The Band' } }).map((group) => group.title), ['Song One']);
    assert.equal(kit.lib.listDuplicates({ query: { text: 'nothing here' } }).length, 0);

    await kit.lib.setExplicitFilter(true);
    const filtered = kit.lib.listDuplicates().find((group) => group.title === 'Song One')!;
    assert.deepEqual(filtered.tracks.map((track) => track.id), ['seed-d1', 'seed-d3']);
    assert.deepEqual(
      kit.lib.listDuplicates({ query: { text: 'song', explicit: 'include' } }).find((group) => group.title === 'Song One')!.tracks.length,
      3,
    );
  });

  it('removes a duplicate from tracks, playlists and audio storage', async () => {
    const kit = await createKit({ tracks: duplicateSeed() });
    await kit.backend.putBlob({ key: 'audio:seed-d2', data: new Uint8Array([1, 2, 3]), mime: 'audio/mpeg', size: 3 });
    const p1 = await kit.lib.createPlaylist({ name: 'P1', trackIds: ['seed-d1', 'seed-d2', 'seed-d3'] });
    const p2 = await kit.lib.createPlaylist({ name: 'P2', trackIds: ['seed-d2'] });
    const p3 = await kit.lib.createPlaylist({ name: 'P3', trackIds: ['seed-d4'] });

    const result = await kit.lib.removeDuplicate('seed-d2', 'seed-d1');
    assert.deepEqual(result, {
      removedTrackId: 'seed-d2',
      keepTrackId: 'seed-d1',
      affectedPlaylistIds: [p1.id, p2.id],
    });
    assert.equal(kit.lib.getTrack('seed-d2'), undefined);
    assert.deepEqual(kit.lib.getPlaylist(p1.id)?.trackIds, ['seed-d1', 'seed-d3']);
    assert.deepEqual(kit.lib.getPlaylist(p2.id)?.trackIds, []);
    assert.deepEqual(kit.lib.getPlaylist(p3.id)?.trackIds, ['seed-d4']);
    assert.equal(await kit.backend.getBlob('audio:seed-d2'), undefined);
    assert.equal(kit.lib.listDuplicates().find((group) => group.title === 'Song One')?.tracks.length, 2);

    await expectCode(kit.lib.removeDuplicate('seed-d2', 'seed-d1'), 'TRACK_NOT_FOUND');
    await expectCode(kit.lib.removeDuplicate('seed-d4', 'seed-d8'), 'NOT_DUPLICATE');
    await expectCode(kit.lib.removeDuplicate('seed-d1', 'seed-d1'), 'NOT_DUPLICATE');
    await expectCode(kit.lib.removeDuplicate('seed-d1', 'missing'), 'TRACK_NOT_FOUND');

    // Works across a reload.
    await kit.reopen();
    assert.equal(kit.lib.getTrack('seed-d2'), undefined);
    assert.deepEqual(kit.lib.getPlaylist(p1.id)?.trackIds, ['seed-d1', 'seed-d3']);
  });

  it('ignores tracks with different artists and works on the pure helper', () => {
    const tracks = [
      makeTrack('seed-a', { title: 'Same', artist: 'One' }),
      makeTrack('seed-b', { title: 'Same', artist: 'Two' }),
      makeTrack('seed-c', { title: 'Same', artist: 'One' }),
    ];
    const groups = findDuplicateGroups(tracks, statsLookupFromMap(computeTrackStats([])));
    assert.equal(groups.length, 1);
    assert.equal(groups[0]!.duplicateIds.length, 1);
    assert.ok(groups[0]!.tracks.some((track) => track.id === 'seed-c'));
  });
});
