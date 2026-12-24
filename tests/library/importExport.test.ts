import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  LibraryError,
  MemoryBackend,
  detectPlaylistFormat,
  isRemotePath,
  openLibrary,
  parseM3U,
  parsePlaylistJson,
  type LibraryExport,
  type StoredBlob,
} from '../../src/features/library/index.ts';
import { T0, audioFile, createKit, makeTrack } from './helpers.ts';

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

class QuotaBackend extends MemoryBackend {
  failBlobOnce = true;

  async putBlob(blob: StoredBlob): Promise<void> {
    if (this.failBlobOnce) {
      this.failBlobOnce = false;
      const error = new Error('Storage is full');
      error.name = 'QuotaExceededError';
      throw error;
    }
    return super.putBlob(blob);
  }
}

describe('audio import and playback', () => {
  it('imports audio files, parses Artist - Title names and stores blobs offline', async () => {
    const kit = await createKit();
    const result = await kit.lib.importAudioFiles([
      audioFile('The Band - Song One.mp3', { type: '', content: 'abcde' }),
      audioFile('untitled.flac', { type: '', content: '1234567' }),
      audioFile('clip.ogg', { type: 'audio/ogg', content: 'zz' }),
    ]);
    assert.deepEqual(result.rejected, []);
    assert.equal(result.imported.length, 3);
    const [one, two, three] = result.imported;

    assert.equal(one!.title, 'Song One');
    assert.equal(one!.artist, 'The Band');
    assert.equal(one!.source, 'local');
    assert.equal(one!.addedAt, T0);
    assert.equal(one!.likedAt, null);
    assert.equal(one!.explicit, false);
    assert.deepEqual(one!.audio, {
      key: `audio:${one!.id}`,
      fileName: 'The Band - Song One.mp3',
      mime: 'audio/mpeg',
      size: 5,
    });

    assert.equal(two!.title, 'untitled');
    assert.equal(two!.artist, '');
    assert.equal(two!.audio?.mime, 'audio/flac');

    assert.equal(three!.title, 'clip');
    assert.equal(three!.audio?.mime, 'audio/ogg');

    const blob = await kit.lib.getAudioBlob(one!.id);
    assert.equal(blob?.mime, 'audio/mpeg');
    assert.equal(blob?.size, 5);
    assert.ok(blob?.data instanceof ArrayBuffer);
    assert.equal((blob!.data as ArrayBuffer).byteLength, 5);
    assert.deepEqual(kit.lib.getAudioUsage(), { count: 3, totalBytes: 14 });

    const withDefaults = await kit.lib.importAudioFiles(
      [audioFile('mystery.wav', { type: '', content: 'wav' })],
      { artist: 'Known Artist', album: ' Live ', genre: 'Jazz', year: 1999, explicit: true },
    );
    const fourth = withDefaults.imported[0]!;
    assert.equal(fourth.title, 'mystery');
    assert.equal(fourth.artist, 'Known Artist');
    assert.equal(fourth.album, 'Live');
    assert.equal(fourth.genre, 'Jazz');
    assert.equal(fourth.year, 1999);
    assert.equal(fourth.explicit, true);
    assert.equal(fourth.audio?.mime, 'audio/wav');

    // Files and tracks survive a reload (IndexedDB does the same with structured clones).
    await kit.reopen();
    assert.equal(kit.lib.listTracks().length, 4);
    assert.equal((await kit.lib.getAudioBlob(one!.id))?.size, 5);
  });

  it('rejects files by size, type, empty content and library limit, then imports the rest', async () => {
    const kit = await createKit({}, { maxAudioFileBytes: 10, maxLibraryAudioBytes: 25 });
    const result = await kit.lib.importAudioFiles([
      audioFile('big.mp3', { size: 11, unreadable: true }),
      audioFile('notes.txt', { type: 'text/plain', size: 5 }),
      audioFile('empty.mp3', { size: 0, unreadable: true }),
      audioFile('zero.mp3', { size: 5, content: '' }),
      audioFile('broken.mp3', { size: 4, unreadable: true }),
      audioFile('one.mp3', { content: '12345678' }),
      audioFile('two.mp3', { content: '1234567890' }),
      audioFile('three.mp3', { content: '12345678' }),
    ]);

    assert.deepEqual(result.rejected, [
      { fileName: 'big.mp3', reason: 'too-large', limitBytes: 10 },
      { fileName: 'notes.txt', reason: 'unsupported-type' },
      { fileName: 'empty.mp3', reason: 'empty-file' },
      { fileName: 'zero.mp3', reason: 'empty-file' },
      { fileName: 'broken.mp3', reason: 'read-failed' },
      { fileName: 'three.mp3', reason: 'library-limit', limitBytes: 7 },
    ]);
    assert.deepEqual(result.imported.map((track) => track.audio?.fileName), ['one.mp3', 'two.mp3']);
    assert.deepEqual(kit.lib.getAudioUsage(), { count: 2, totalBytes: 18 });
    assert.equal(kit.lib.listTracks().length, 2);
  });

  it('uses the storage estimate and turns quota errors into rejections', async () => {
    const kit = await createKit({}, { getStorageEstimate: async () => ({ usage: 95, quota: 100 }) });
    let result = await kit.lib.importAudioFiles([audioFile('six.mp3', { content: '123456' })]);
    assert.deepEqual(result.rejected, [{ fileName: 'six.mp3', reason: 'library-limit', limitBytes: 5 }]);
    assert.equal(result.imported.length, 0);

    result = await kit.lib.importAudioFiles([audioFile('four.mp3', { content: '1234' })]);
    assert.equal(result.rejected.length, 0);
    assert.equal(result.imported.length, 1);

    // A failing estimate does not block the import.
    const tolerant = await createKit(
      {},
      {
        getStorageEstimate: async () => {
          throw new Error('not supported');
        },
      },
    );
    const tolerated = await tolerant.lib.importAudioFiles([audioFile('ok.mp3', { content: '1234' })]);
    assert.equal(tolerated.imported.length, 1);

    // QuotaExceededError from the storage layer rejects only that one file.
    const backend = new QuotaBackend();
    let seq = 0;
    const lib = await openLibrary({
      backend,
      now: () => T0,
      autoPurgeBin: false,
      newId: (prefix: string) => `${prefix}_${++seq}`,
    });
    const quotaResult = await lib.importAudioFiles([
      audioFile('a.mp3', { content: 'aaaa' }),
      audioFile('b.mp3', { content: 'bbbb' }),
    ]);
    assert.deepEqual(quotaResult.rejected.map((item) => ({ fileName: item.fileName, reason: item.reason })), [
      { fileName: 'a.mp3', reason: 'library-limit' },
    ]);
    assert.equal(quotaResult.imported.length, 1);
    assert.equal(await backend.getBlob('audio:trk_1'), undefined);
    assert.equal((await backend.getBlob('audio:trk_2'))?.size, 4);
    assert.equal(lib.listTracks().length, 1);
  });

  it('creates offline playback URLs and reports missing audio', async () => {
    const kit = await createKit({
      tracks: [makeTrack('seed-placeholder', { audio: null, source: 'placeholder', title: 'No audio' })],
    });
    const result = await kit.lib.importAudioFiles([audioFile('A - B.mp3', { content: '123456' })]);
    const id = result.imported[0]!.id;

    assert.equal(kit.lib.hasAudio(id), true);
    const url = await kit.lib.createPlaybackUrl(id);
    assert.ok(url && url.startsWith('blob:'));
    kit.lib.releasePlaybackUrl(url as string);

    assert.equal(kit.lib.hasAudio('seed-placeholder'), false);
    assert.equal(await kit.lib.createPlaybackUrl('seed-placeholder'), null);
    assert.equal(await kit.lib.getAudioBlob('seed-placeholder'), null);
    await expectCode(kit.lib.createPlaybackUrl('missing'), 'TRACK_NOT_FOUND');

    await expectCode(kit.lib.importAudioFiles([], { year: 12 }), 'INVALID_TRACK');
  });
});

describe('playlist file parsing', () => {
  it('parses M3U with EXTINF, PLAYLIST, comments, CRLF and path-only lines', () => {
    const text = [
      '\uFEFF#EXTM3U',
      '#PLAYLIST:Weekend',
      '#EXTINF:210,The Band - Song One',
      '/music/song1.mp3',
      '#EXTINF:-1,No Artist Song',
      'C:\\Music\\No Artist Song.mp3',
      '# just a comment',
      'https://example.com/live.mp3',
      '#EXTINF:200,Artist - Title - Live',
      '/music/live.flac',
      '#EXTINF:99,Dangling - Entry',
    ].join('\r\n');
    const parsed = parseM3U(text);
    assert.equal(parsed.name, 'Weekend');
    assert.deepEqual(parsed.entries, [
      { path: '/music/song1.mp3', title: 'Song One', artist: 'The Band', durationSec: 210 },
      { path: 'C:\\Music\\No Artist Song.mp3', title: 'No Artist Song', artist: '', durationSec: null },
      { path: 'https://example.com/live.mp3', title: 'live', artist: '', durationSec: null },
      { path: '/music/live.flac', title: 'Title - Live', artist: 'Artist', durationSec: 200 },
    ]);

    const plain = parseM3U('#EXTM3U\n/music/Alpha - Beta.mp3\n');
    assert.equal(plain.name, null);
    assert.deepEqual(plain.entries, [
      { path: '/music/Alpha - Beta.mp3', title: 'Beta', artist: 'Alpha', durationSec: null },
    ]);

    assert.equal(isRemotePath('https://example.com/live.mp3'), true);
    assert.equal(isRemotePath('/music/song.mp3'), false);
    assert.equal(isRemotePath('C:\\Music\\song.mp3'), false);
  });

  it('detects playlist formats from extension and content', async () => {
    assert.equal(detectPlaylistFormat('list.m3u', ''), 'm3u');
    assert.equal(detectPlaylistFormat('list.M3U8', ''), 'm3u');
    assert.equal(detectPlaylistFormat('list.json', ''), 'json');
    assert.equal(detectPlaylistFormat('list.txt', '#EXTM3U\n'), 'm3u');
    assert.equal(detectPlaylistFormat('list.txt', '\uFEFF  [ { } ]'), 'json');
    await expectCode(() => detectPlaylistFormat('list.txt', 'hello'), 'UNSUPPORTED_FILE');
    await expectCode(() => detectPlaylistFormat('list.txt', '   '), 'UNSUPPORTED_FILE');
    await expectCode(() => parsePlaylistJson('{ broken'), 'INVALID_FILE');
  });
});

describe('playlist file import', () => {
  it('imports an M3U playlist, matches local tracks and creates placeholders for the rest', async () => {
    const kit = await createKit({
      tracks: [makeTrack('seed-trk-local', { title: 'Song One', artist: 'The Band', durationSec: 210 })],
    });
    const m3u = [
      '#EXTM3U',
      '#PLAYLIST:Weekend',
      '#EXTINF:210,The Band - Song One',
      '/music/song1.mp3',
      '#EXTINF:180,Brand New - Fresh Tune',
      '/music/fresh.mp3',
      '#EXTINF:0,Radio - Stream',
      'https://example.com/live.mp3',
      '#EXTINF:210,The Band - Song One',
      '/music/again.mp3',
    ].join('\n');

    const result = await kit.lib.importPlaylistFile({ name: 'weekend.m3u', text: m3u });
    assert.equal(result.format, 'm3u');
    assert.equal(result.playlists.length, 1);
    assert.equal(result.matchedCount, 2);
    assert.equal(result.unmatchedCount, 2);
    assert.equal(result.tracksCreated.length, 2);

    const playlist = result.playlists[0]!;
    assert.equal(playlist.name, 'Weekend');
    assert.equal(playlist.kind, 'manual');
    assert.equal(playlist.trackIds.length, 3);
    assert.equal(playlist.trackIds[0], 'seed-trk-local');

    const tracks = kit.lib.getPlaylistTracks(playlist.id);
    assert.deepEqual(tracks.map((track) => track.title), ['Song One', 'Fresh Tune', 'Stream']);
    const fresh = tracks[1]!;
    assert.equal(fresh.source, 'placeholder');
    assert.equal(fresh.audio, null);
    assert.equal(fresh.artist, 'Brand New');
    assert.equal(fresh.durationSec, 180);
    assert.equal(fresh.origin, '/music/fresh.mp3');
    const stream = tracks[2]!;
    assert.equal(stream.origin, 'https://example.com/live.mp3');
    assert.equal(stream.durationSec, 0);
    assert.equal(await kit.lib.createPlaybackUrl(fresh.id), null);

    // Path-only M3U: playlist name comes from the file name, file names are split into artist and title.
    const second = await kit.lib.importPlaylistFile({
      name: 'roadtrip.m3u',
      text: '/music/The Band - Song One.mp3\n/music/Unknown Act - Newest Hit.ogg\n',
    });
    assert.equal(second.playlists[0]!.name, 'roadtrip');
    assert.equal(second.matchedCount, 1);
    assert.equal(second.unmatchedCount, 1);
    assert.deepEqual(
      kit.lib.getPlaylistTracks(second.playlists[0]!.id).map((track) => track.title),
      ['Song One', 'Newest Hit'],
    );

    // An empty M3U creates an empty playlist named after the file.
    const empty = await kit.lib.importPlaylistFile({ name: 'empty.m3u', text: '' });
    assert.equal(empty.playlists[0]!.name, 'empty');
    assert.deepEqual(empty.playlists[0]!.trackIds, []);
  });

  it('imports simple JSON playlists in all supported shapes', async () => {
    const kit = await createKit({
      tracks: [makeTrack('seed-trk-local', { title: 'Song One', artist: 'The Band' })],
    });

    const single = JSON.stringify({
      name: 'Chill',
      description: ' Slow ',
      tracks: [
        { title: 'Song One', artist: 'the band' },
        { title: 'Other Song', artist: 'Someone', durationSec: 200, year: 2010 },
      ],
    });
    const first = await kit.lib.importPlaylistFile({ name: 'chill.json', text: single });
    assert.equal(first.format, 'json');
    assert.equal(first.matchedCount, 1);
    assert.equal(first.unmatchedCount, 1);
    assert.equal(first.tracksCreated.length, 1);
    assert.equal(first.playlists[0]!.name, 'Chill');
    assert.equal(first.playlists[0]!.description, 'Slow');
    assert.deepEqual(first.playlists[0]!.trackIds, ['seed-trk-local', first.tracksCreated[0]!.id]);
    const placeholder = first.tracksCreated[0]!;
    assert.equal(placeholder.title, 'Other Song');
    assert.equal(placeholder.artist, 'Someone');
    assert.equal(placeholder.durationSec, 200);
    assert.equal(placeholder.year, 2010);
    assert.equal(placeholder.source, 'placeholder');
    assert.equal(placeholder.audio, null);

    const arrayForm = JSON.stringify([{ name: 'A', tracks: ['String Song', { title: 'Second', artist: 'X' }] }]);
    const second = await kit.lib.importPlaylistFile({ name: 'a.json', text: arrayForm });
    assert.equal(second.playlists[0]!.name, 'A');
    assert.equal(second.unmatchedCount, 2);
    assert.deepEqual(second.tracksCreated.map((track) => track.title), ['String Song', 'Second']);

    const wrapped = JSON.stringify({ playlists: [{ name: 'B', tracks: [{ title: 'Song One', artist: 'The Band' }] }] });
    const third = await kit.lib.importPlaylistFile({ name: 'b.json', text: wrapped });
    assert.equal(third.matchedCount, 1);
    assert.equal(third.unmatchedCount, 0);
    assert.equal(third.tracksCreated.length, 0);
    assert.deepEqual(third.playlists[0]!.trackIds, ['seed-trk-local']);

    await expectCode(kit.lib.importPlaylistFile({ name: 'bad.json', text: '{}' }), 'INVALID_FILE');
    await expectCode(kit.lib.importPlaylistFile({ name: 'bad.json', text: JSON.stringify({ name: 'X' }) }), 'INVALID_FILE');
    await expectCode(
      kit.lib.importPlaylistFile({ name: 'bad.json', text: JSON.stringify({ name: 'X', tracks: [{}] }) }),
      'INVALID_FILE',
    );
    await expectCode(kit.lib.importPlaylistFile({ name: 'zero.json', text: JSON.stringify({ playlists: [] }) }), 'INVALID_FILE');
    await expectCode(kit.lib.importPlaylistFile({ name: 'notes.txt', text: 'hello' }), 'UNSUPPORTED_FILE');
  });
});

describe('library export and full import', () => {
  it('exports the whole library as JSON without audio, covers or bin entries', async () => {
    const source = await createKit({}, { locale: 'de' });
    const folder = await source.lib.createFolder('Drive');
    const imported = await source.lib.importAudioFiles([
      audioFile('The Band - Rock Anthem.mp3', { content: 'aaaa' }),
      audioFile('Miles - Blue Hour.mp3', { content: 'bbbb' }),
    ]);
    const [rock, blue] = imported.imported;
    await source.lib.updateTrack(rock!.id, { genre: 'Rock', year: 1999 });
    await source.lib.updateTrack(blue!.id, { genre: 'Jazz', year: 1959 });
    await source.lib.setLiked(blue!.id, true);
    await source.lib.createPlaylist({ name: 'Drive list', folderId: folder.id, trackIds: [rock!.id, blue!.id] });
    await source.lib.createSmartPlaylist({
      name: 'Rock picks',
      folderId: folder.id,
      rules: { match: 'all', rules: [{ field: 'genre', op: 'is', value: 'Rock' }] },
    });
    const binned = await source.lib.createPlaylist({ name: 'Old list', trackIds: [rock!.id] });
    await source.lib.deletePlaylist(binned.id);
    await source.lib.setPrivateSession(true);
    const skipped = await source.lib.recordPlay({ trackId: rock!.id, startedAt: T0 - 2000, msPlayed: 1000 });
    assert.equal(skipped.recorded, false);
    await source.lib.setPrivateSession(false);
    await source.lib.recordPlay({ trackId: blue!.id, startedAt: T0 - 1000, msPlayed: 5000 });

    const text = await source.lib.exportLibraryJson();
    const parsed = JSON.parse(text) as LibraryExport & { tracks: Array<Record<string, unknown>> };
    assert.equal(parsed.format, 'lumen.library');
    assert.equal(parsed.version, 1);
    assert.equal(parsed.app, 'Lumen');
    assert.equal(parsed.exportedAt, T0);
    assert.deepEqual(parsed.tracks.map((track) => track.title), ['Rock Anthem', 'Blue Hour']);
    assert.ok(parsed.tracks.every((track) => !('audio' in track) && track.hasAudio === true));
    assert.equal(parsed.tracks[0]!.genre, 'Rock');
    assert.equal(parsed.playlists.length, 2);
    assert.deepEqual(parsed.playlists.map((playlist) => playlist.name).sort(), ['Drive list', 'Rock picks']);
    assert.equal(parsed.folders.length, 1);
    assert.equal(parsed.folders[0]!.name, 'Drive');
    assert.deepEqual(parsed.settings, { privateSession: false, explicitFilter: false, locale: 'de' });
    assert.equal(parsed.history, undefined);
    assert.ok(text.includes('\n'));

    const fullText = await source.lib.exportLibraryJson({ includeHistory: true, pretty: false });
    const full = JSON.parse(fullText) as LibraryExport;
    assert.equal(full.playlists.length, 2);
    assert.equal(full.history?.length, 1);
    assert.equal(full.history?.[0]!.msPlayed, 5000);
    assert.equal(full.history?.[0]!.trackId, blue!.id);
    assert.equal(fullText.includes('\n'), false);
  });

  it('imports a Lumen export into a fresh library, keeping folders and smart playlists', async () => {
    const source = await createKit({}, { locale: 'de' });
    const folder = await source.lib.createFolder('Drive');
    const imported = await source.lib.importAudioFiles([
      audioFile('The Band - Rock Anthem.mp3', { content: 'aaaa' }),
      audioFile('Miles - Blue Hour.mp3', { content: 'bbbb' }),
    ]);
    const [rock, blue] = imported.imported;
    await source.lib.updateTrack(rock!.id, { genre: 'Rock', year: 1999 });
    await source.lib.updateTrack(blue!.id, { genre: 'Jazz', year: 1959 });
    await source.lib.setLiked(blue!.id, true);
    const manual = await source.lib.createPlaylist({ name: 'Drive list', folderId: folder.id, trackIds: [rock!.id, blue!.id] });
    await source.lib.createSmartPlaylist({
      name: 'Rock picks',
      folderId: folder.id,
      rules: { match: 'all', rules: [{ field: 'genre', op: 'is', value: 'Rock' }] },
    });
    const text = await source.lib.exportLibraryJson();

    // Fresh device: no local audio, so the songs become placeholders without audio.
    const target = await createKit();
    const result = await target.lib.importPlaylistFile({ name: 'backup.json', text });
    assert.equal(result.format, 'json');
    assert.equal(result.playlists.length, 2);
    assert.equal(result.tracksCreated.length, 2);
    assert.equal(result.unmatchedCount, 2);
    assert.equal(result.matchedCount, 0);

    const folders = target.lib.listFolders();
    assert.deepEqual(folders.map((item) => item.name), ['Drive']);
    const targetManual = result.playlists.find((playlist) => playlist.name === 'Drive list')!;
    const targetSmart = result.playlists.find((playlist) => playlist.name === 'Rock picks')!;
    assert.equal(targetManual.folderId, folders[0]!.id);
    assert.equal(targetSmart.folderId, folders[0]!.id);
    assert.equal(targetSmart.kind, 'smart');
    assert.deepEqual(targetSmart.smartRules, {
      match: 'all',
      rules: [{ field: 'genre', op: 'is', value: 'Rock' }],
      limit: null,
    });
    assert.equal(targetManual.folderId, folders[0]!.id);

    const manualTracks = target.lib.getPlaylistTracks(targetManual.id);
    assert.deepEqual(manualTracks.map((track) => track.title), ['Rock Anthem', 'Blue Hour']);
    assert.equal(manualTracks[0]!.source, 'placeholder');
    assert.equal(manualTracks[0]!.audio, null);
    assert.equal(manualTracks[0]!.likedAt, null);
    assert.deepEqual(target.lib.getPlaylistTracks(targetSmart.id).map((track) => track.title), ['Rock Anthem']);

    // Same device: local tracks are matched by title and artist and the folder is reused.
    const back = await source.lib.importPlaylistFile({ name: 'backup.json', text });
    assert.equal(back.matchedCount, 2);
    assert.equal(back.unmatchedCount, 0);
    assert.equal(back.tracksCreated.length, 0);
    assert.equal(source.lib.listFolders().length, 1);
    const backManual = back.playlists.find((playlist) => playlist.name === 'Drive list')!;
    assert.notEqual(backManual.id, manual.id);
    assert.deepEqual(source.lib.getPlaylistTracks(backManual.id).map((track) => track.id), [rock!.id, blue!.id]);
    assert.equal(source.lib.getAudioUsage().count, 2);

    // Re-importing does not create duplicate placeholder tracks.
    const again = await target.lib.importPlaylistFile({ name: 'backup.json', text });
    assert.equal(again.tracksCreated.length, 0);
    assert.equal(again.matchedCount, 2);
    assert.equal(target.lib.listTracks().length, 2);
  });

  it('rejects a Lumen export with invalid smart rules', async () => {
    const kit = await createKit();
    const badExport = JSON.stringify({
      format: 'lumen.library',
      version: 1,
      tracks: [],
      folders: [],
      playlists: [{ name: 'Broken', kind: 'smart', trackIds: [], smartRules: { match: 'all', rules: [] } }],
    });
    const error = await expectCode(kit.lib.importPlaylistFile({ name: 'bad.json', text: badExport }), 'INVALID_FILE');
    assert.ok(Array.isArray(error.details?.errors));
    assert.equal(kit.lib.listPlaylists().length, 0);
  });
});
