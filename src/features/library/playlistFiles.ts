// Parsers for playlist files: M3U / M3U8 and JSON (Lumen export or simple playlist JSON).

import type { SmartRules } from './types.ts';
import { LibraryError } from './errors.ts';
import { baseName, stripExtension } from './normalize.ts';

export interface ParsedTrackMeta {
  title: string;
  artist: string;
  album: string;
  genre: string;
  year: number | null;
  durationSec: number | null;
  explicit: boolean;
}

export interface M3UEntry {
  /** Raw path or URL from the file. Never fetched by this module. */
  path: string;
  title: string;
  artist: string;
  durationSec: number | null;
}

export interface ParsedM3U {
  name: string | null;
  entries: M3UEntry[];
}

export interface ParsedLumenTrack extends ParsedTrackMeta {
  id: string | null;
}

export interface ParsedLumenPlaylist {
  name: string;
  description: string;
  kind: 'manual' | 'smart';
  trackIds: string[];
  smartRules: SmartRules | null;
  folderName: string | null;
}

export interface ParsedSimplePlaylist {
  name: string;
  description: string;
  entries: ParsedTrackMeta[];
}

export type ParsedJsonFile =
  | { type: 'lumen'; tracks: ParsedLumenTrack[]; playlists: ParsedLumenPlaylist[] }
  | { type: 'simple'; playlists: ParsedSimplePlaylist[] };

export type PlaylistFileFormat = 'json' | 'm3u';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function readYear(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1000 && value <= 9999 ? value : null;
}

function readDuration(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}

function readMeta(raw: unknown): ParsedTrackMeta | null {
  if (!isRecord(raw)) return null;
  const title = readString(raw.title);
  if (!title) return null;
  return {
    title,
    artist: readString(raw.artist),
    album: readString(raw.album),
    genre: readString(raw.genre),
    year: readYear(raw.year),
    durationSec: readDuration(raw.durationSec ?? raw.duration),
    explicit: raw.explicit === true,
  };
}

/** True for URL-looking paths such as http://, https:// or file://. */
export function isRemotePath(path: string): boolean {
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(path);
}

/**
 * Parses an M3U / M3U8 playlist.
 * Understands #EXTM3U, #PLAYLIST:name and #EXTINF:duration,Artist - Title.
 * All other lines that start with # are comments. Empty lines are ignored.
 */
export function parseM3U(text: string): ParsedM3U {
  const clean = text.replace(/^\uFEFF/, '');
  const lines = clean.split(/\r\n|\r|\n/);
  const entries: M3UEntry[] = [];
  let name: string | null = null;
  let pending: { durationSec: number | null; artist: string; title: string } | null = null;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (line.startsWith('#')) {
      const upper = line.toUpperCase();
      if (upper.startsWith('#PLAYLIST:')) {
        const value = line.slice('#PLAYLIST:'.length).trim();
        if (value) name = value;
        continue;
      }
      if (upper.startsWith('#EXTINF:')) {
        const info = line.slice('#EXTINF:'.length);
        const comma = info.indexOf(',');
        const head = comma >= 0 ? info.slice(0, comma) : info;
        const display = comma >= 0 ? info.slice(comma + 1).trim() : '';
        const firstToken = head.trim().split(/\s+/)[0] ?? '';
        const parsed = Number.parseInt(firstToken, 10);
        const durationSec = Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
        const dash = display.indexOf(' - ');
        let artist = '';
        let title = display;
        if (dash > 0) {
          artist = display.slice(0, dash).trim();
          title = display.slice(dash + 3).trim();
        }
        pending = { durationSec, artist, title };
        continue;
      }
      // Other extended attributes and comments are ignored.
      continue;
    }

    const fallbackTitle = stripExtension(baseName(line));
    if (pending) {
      entries.push({
        path: line,
        title: pending.title || fallbackTitle,
        artist: pending.artist,
        durationSec: pending.durationSec,
      });
      pending = null;
    } else {
      // Path-only line: try "Artist - Title.ext" from the file name.
      const dash = fallbackTitle.indexOf(' - ');
      if (dash > 0) {
        const artist = fallbackTitle.slice(0, dash).trim();
        const title = fallbackTitle.slice(dash + 3).trim();
        entries.push({ path: line, title: title || fallbackTitle, artist, durationSec: null });
      } else {
        entries.push({ path: line, title: fallbackTitle, artist: '', durationSec: null });
      }
    }
  }

  return { name, entries };
}

function parseLumenExport(data: Record<string, unknown>): ParsedJsonFile {
  const tracks: ParsedLumenTrack[] = [];
  if (Array.isArray(data.tracks)) {
    for (const raw of data.tracks) {
      if (!isRecord(raw)) continue;
      const meta = readMeta(raw);
      if (!meta) continue;
      tracks.push({ id: readString(raw.id) || null, ...meta });
    }
  }

  const folderNames = new Map<string, string>();
  if (Array.isArray(data.folders)) {
    for (const raw of data.folders) {
      if (!isRecord(raw)) continue;
      const id = readString(raw.id);
      const folderName = readString(raw.name);
      if (id && folderName) folderNames.set(id, folderName);
    }
  }

  const playlists: ParsedLumenPlaylist[] = [];
  if (Array.isArray(data.playlists)) {
    for (const raw of data.playlists) {
      if (!isRecord(raw)) continue;
      if (raw.deletedAt !== undefined && raw.deletedAt !== null) continue;
      const name = readString(raw.name);
      if (!name) continue;
      const kind = raw.kind === 'smart' ? 'smart' : 'manual';
      const trackIds = Array.isArray(raw.trackIds)
        ? raw.trackIds.filter((value): value is string => typeof value === 'string')
        : [];
      const folderId = readString(raw.folderId);
      const smartRules = kind === 'smart' && isRecord(raw.smartRules) ? (raw.smartRules as unknown as SmartRules) : null;
      if (kind === 'smart' && !smartRules) {
        throw new LibraryError('INVALID_FILE', `Smart playlist "${name}" has no rules.`);
      }
      playlists.push({
        name,
        description: readString(raw.description),
        kind,
        trackIds,
        smartRules,
        folderName: folderId ? folderNames.get(folderId) ?? null : null,
      });
    }
  }

  return { type: 'lumen', tracks, playlists };
}

/** Parses JSON playlist files: a Lumen export, one playlist object, an array, or { playlists: [...] }. */
export function parsePlaylistJson(text: string): ParsedJsonFile {
  let data: unknown;
  try {
    data = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    throw new LibraryError('INVALID_FILE', 'Playlist JSON could not be parsed.');
  }

  if (isRecord(data) && data.format === 'lumen.library') {
    return parseLumenExport(data);
  }

  const rawPlaylists: unknown[] = [];
  if (Array.isArray(data)) {
    rawPlaylists.push(...data);
  } else if (isRecord(data)) {
    if (Array.isArray(data.playlists)) rawPlaylists.push(...data.playlists);
    else rawPlaylists.push(data);
  }

  if (rawPlaylists.length === 0) {
    throw new LibraryError('INVALID_FILE', 'No playlist found in JSON.');
  }

  const playlists: ParsedSimplePlaylist[] = rawPlaylists.map((raw, index) => {
    if (!isRecord(raw)) {
      throw new LibraryError('INVALID_FILE', `Playlist ${index + 1} is not an object.`);
    }
    const name = readString(raw.name) || readString(raw.title);
    const list = raw.tracks ?? raw.songs ?? raw.entries;
    if (!name || !Array.isArray(list)) {
      throw new LibraryError('INVALID_FILE', `Playlist ${index + 1} needs a name and a tracks list.`);
    }
    const entries: ParsedTrackMeta[] = [];
    for (const item of list) {
      const meta = readMeta(typeof item === 'string' ? { title: item } : item);
      if (!meta) {
        throw new LibraryError('INVALID_FILE', `Playlist ${index + 1} has an entry without a title.`);
      }
      entries.push(meta);
    }
    return { name, description: readString(raw.description), entries };
  });

  return { type: 'simple', playlists };
}

/** Detects the playlist file format from the extension, then from the content. */
export function detectPlaylistFormat(fileName: string, text: string): PlaylistFileFormat {
  const lower = (fileName ?? '').toLowerCase();
  if (lower.endsWith('.m3u') || lower.endsWith('.m3u8')) return 'm3u';
  if (lower.endsWith('.json')) return 'json';
  const trimmed = (text ?? '').replace(/^\uFEFF/, '').trimStart();
  if (!trimmed) throw new LibraryError('UNSUPPORTED_FILE', 'The playlist file is empty.');
  if (trimmed.startsWith('#')) return 'm3u';
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) return 'json';
  throw new LibraryError('UNSUPPORTED_FILE', 'Only M3U and JSON playlist files are supported.');
}
