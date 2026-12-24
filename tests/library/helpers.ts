// Shared test helpers for the library area tests.

import {
  MemoryBackend,
  openLibrary,
  type AudioFileInput,
  type ImageFileInput,
  type Library,
  type LibrarySettings,
  type OpenLibraryOptions,
  type PlayEvent,
  type Playlist,
  type PlaylistFolder,
  type Track,
} from '../../src/features/library/index.ts';

/** Local noon on Monday, 15 June 2026. Tests build times with the local Date constructor. */
export const T0 = new Date(2026, 5, 15, 12, 0, 0).getTime();
export const DAY = 86_400_000;

export interface Seed {
  tracks?: Track[];
  playlists?: Playlist[];
  folders?: PlaylistFolder[];
  events?: PlayEvent[];
  settings?: Partial<LibrarySettings>;
}

export interface TestKit {
  lib: Library;
  backend: MemoryBackend;
  now(): number;
  setNow(ts: number): void;
  advance(ms: number): void;
  reopen(extra?: Partial<OpenLibraryOptions>): Promise<Library>;
  nextSeq(): number;
}

export function makeTrack(id: string, overrides: Partial<Track> = {}): Track {
  const base: Track = {
    id,
    title: `Title ${id}`,
    artist: 'Artist',
    album: '',
    genre: '',
    year: null,
    durationSec: 180,
    explicit: false,
    addedAt: T0,
    likedAt: null,
    source: 'local',
    audio: { key: `audio:${id}`, fileName: `${id}.mp3`, mime: 'audio/mpeg', size: 2048 },
  };
  const merged: Track = { ...base, ...overrides };
  if (!Object.prototype.hasOwnProperty.call(overrides, 'audio')) merged.audio = base.audio;
  return merged;
}

export function makeEvent(
  id: string,
  trackId: string,
  startedAt: number,
  msPlayed: number,
  completed = false,
): PlayEvent {
  return { id, trackId, startedAt, msPlayed, completed };
}

export function makePlaylist(id: string, overrides: Partial<Playlist> = {}): Playlist {
  return {
    id,
    name: `Playlist ${id}`,
    description: '',
    kind: 'manual',
    trackIds: [],
    smartRules: null,
    folderId: null,
    cover: { kind: 'none' },
    pinnedAt: null,
    order: 0,
    createdAt: T0,
    updatedAt: T0,
    deletedAt: null,
    ...overrides,
  };
}

export function makeFolder(id: string, name: string): PlaylistFolder {
  return { id, name, createdAt: T0, updatedAt: T0 };
}

/** Opens a library on a fresh MemoryBackend with a controllable clock and readable ids. */
export async function createKit(seed: Seed = {}, options: Partial<OpenLibraryOptions> = {}): Promise<TestKit> {
  const backend = new MemoryBackend();
  for (const track of seed.tracks ?? []) await backend.put('tracks', track);
  for (const playlist of seed.playlists ?? []) await backend.put('playlists', playlist);
  for (const folder of seed.folders ?? []) await backend.put('folders', folder);
  for (const event of seed.events ?? []) await backend.put('playEvents', event);
  if (seed.settings) await backend.setMeta('settings', seed.settings);

  let current = options.now ? options.now() : T0;
  let seq = 0;
  let lib: Library | null = null;

  const kit: TestKit = {
    get lib(): Library {
      if (!lib) throw new Error('Library is not open.');
      return lib;
    },
    backend,
    now: () => current,
    setNow: (ts: number) => {
      current = ts;
    },
    advance: (ms: number) => {
      current += ms;
    },
    nextSeq: () => ++seq,
    reopen: async (extra: Partial<OpenLibraryOptions> = {}): Promise<Library> => {
      lib = await openLibrary({
        locale: 'en',
        autoPurgeBin: false,
        ...options,
        ...extra,
        backend,
        now: () => current,
        newId: (prefix: string) => `${prefix}_${++seq}`,
      });
      return lib;
    },
  };

  await kit.reopen();
  return kit;
}

export interface FakeAudioOptions {
  size?: number;
  type?: string;
  content?: string;
  unreadable?: boolean;
}

export function audioFile(name: string, options: FakeAudioOptions = {}): AudioFileInput {
  const content = options.content ?? 'fake-audio-bytes';
  const bytes = new TextEncoder().encode(content);
  const size = options.size ?? bytes.byteLength;
  return {
    name,
    type: options.type ?? 'audio/mpeg',
    size,
    arrayBuffer: async (): Promise<ArrayBuffer> => {
      if (options.unreadable) throw new Error('File must not be read.');
      return bytes.buffer.slice(0) as ArrayBuffer;
    },
  };
}

export function imageFile(name: string, type: string, size: number, options: { unreadable?: boolean } = {}): ImageFileInput {
  const content = new TextEncoder().encode('fake-image-bytes');
  return {
    name,
    type,
    size,
    arrayBuffer: async (): Promise<ArrayBuffer> => {
      if (options.unreadable) throw new Error('Image must not be read.');
      return content.buffer.slice(0) as ArrayBuffer;
    },
  };
}

/** Local time on a day relative to T0's calendar date. */
export function localTime(dayOffset: number, hours = 12, minutes = 0): number {
  return new Date(2026, 5, 15 + dayOffset, hours, minutes, 0, 0).getTime();
}
