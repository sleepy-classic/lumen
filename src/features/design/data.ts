/**
 * Demo catalogue for the standalone page and tests. All names, numbers and
 * lyrics are invented for this demo. They carry no real-world claims.
 */

import type { MessageKey } from './i18n.ts';
import type { CoverSpec } from './covers.ts';
import type { HomeSectionId } from './home-order.ts';

export interface Track {
  id: string;
  title: string;
  artist: string;
  album: string;
  /** Seconds. */
  duration: number;
  cover: CoverSpec;
  lyric?: string[];
}

export interface Album {
  id: string;
  trackId: string;
  title: string;
  artist: string;
  typeKey: MessageKey;
  addedDaysAgo: number;
  cover: CoverSpec;
  releaseTag?: 'out' | 'new';
}

export interface Mix {
  id: string;
  nameKey: MessageKey;
  descKey: MessageKey;
  /** Optional real title/subtitle from the host shell, overriding the demo keys. */
  name?: string;
  desc?: string;
  count: number;
  covers: CoverSpec[];
}

export interface Playlist {
  id: string;
  nameKey: MessageKey;
  /** Optional real playlist name from the host shell, overriding the demo key. */
  name?: string;
  count: number;
  /** Total length in minutes. */
  minutes: number;
  pinned: boolean;
  covers: CoverSpec[];
}

export interface ContinueItem {
  id: string;
  titleKey?: MessageKey;
  trackId?: string;
  title?: string;
  artist?: string;
  /** 0..1 */
  progress: number;
  remainingMin: number;
  cover: CoverSpec;
}

export interface DailyMix {
  number: number;
  artists: string;
  descKey: MessageKey;
  covers: CoverSpec[];
}

export interface TrendItem {
  trackId: string;
  /** Places moved up (positive) or down (negative). */
  change: number;
  isNew: boolean;
}

export interface MoodDef {
  id: 'focus' | 'move' | 'unwind' | 'spark';
  labelKey: MessageKey;
  icon: 'target' | 'move' | 'unwind' | 'spark';
}

export interface ListeningData {
  totalMinutes: number;
  goalMinutes: number;
  /** 12 buckets of two hours each, starting at 00:00. */
  buckets: number[];
}

export interface WeeklyRecap {
  totalMinutes: number;
  topArtist: string;
  topTrack: string;
  topGenreKey: MessageKey;
  /** Optional real genre label from the host shell. */
  topGenre?: string;
  streakDays: number;
  /** Minutes per day, Monday first. */
  days: number[];
}

export interface DemoData {
  profile: { name: string; libraryCount: number };
  tracks: Record<string, Track>;
  albums: Album[];
  mixes: Mix[];
  playlists: Playlist[];
  continueItems: ContinueItem[];
  trending: TrendItem[];
  dailyMix: DailyMix;
  favouritePlaylistId: string;
  songOfDayId: string;
  topArtist: { name: string; plays: number; genreKey: MessageKey; cover: CoverSpec };
  listening: ListeningData;
  recap: WeeklyRecap;
  nowPlaying: { trackId: string; progress: number; liked: boolean };
  recentlyPlayedIds: string[];
  newReleaseAlbumIds: string[];
  moods: MoodDef[];
  sectionSubtitles?: Partial<Record<HomeSectionId, MessageKey>>;
}

const trackList: Track[] = [
  {
    id: 'velvet-static',
    title: 'Velvet Static',
    artist: 'Nia Okafor',
    album: 'Soft Machines',
    duration: 214,
    cover: { motif: 'rings', colors: ['#ff7e5f', '#2a1442', '#ffd27a'] },
  },
  {
    id: 'paper-lanterns',
    title: 'Paper Lanterns',
    artist: 'Iva Solberg',
    album: 'Slow Tides',
    duration: 198,
    cover: { motif: 'horizon', colors: ['#f4a261', '#1f3a4d', '#ffe2a8'] },
    lyric: [
      'We hung our shadows on the wall',
      'and let the evening hold them up.',
      'Every lantern keeps a little noon',
      'so we do not lose the light.',
    ],
  },
  {
    id: 'tidal-glass',
    title: 'Tidal Glass',
    artist: 'Marlow Fen',
    album: 'Open Water',
    duration: 241,
    cover: { motif: 'tide', colors: ['#2a9d8f', '#082032', '#8ecae6'] },
  },
  {
    id: 'kerosene-sunday',
    title: 'Kerosene Sunday',
    artist: 'The Alba Set',
    album: 'Small Hours',
    duration: 187,
    cover: { motif: 'eclipse', colors: ['#e76f51', '#171426', '#f4d58d'] },
  },
  {
    id: 'little-comets',
    title: 'Little Comets',
    artist: 'Jun Park',
    album: 'Paper Sky',
    duration: 226,
    cover: { motif: 'bars', colors: ['#9b5de5', '#14122e', '#ffd166'] },
  },
  {
    id: 'amber-hours',
    title: 'Amber Hours',
    artist: 'Lune Verte',
    album: 'Honeycomb',
    duration: 203,
    cover: { motif: 'bloom', colors: ['#fb8500', '#2d1b5e', '#ffd166'] },
  },
  {
    id: 'static-bloom',
    title: 'Static Bloom',
    artist: 'Halcyon State',
    album: 'Night Garden',
    duration: 248,
    cover: { motif: 'orb', colors: ['#38bdf8', '#1e1b4b', '#f0abfc'] },
  },
  {
    id: 'glasshouse',
    title: 'Glasshouse',
    artist: 'June Atlas',
    album: 'Glasshouse',
    duration: 232,
    cover: { motif: 'prism', colors: ['#7ae7c7', '#0b2239', '#ffd6a5'] },
  },
  {
    id: 'low-orbit',
    title: 'Low Orbit',
    artist: 'Sena Vale',
    album: 'Low Orbit',
    duration: 205,
    cover: { motif: 'rings', colors: ['#9b5de5', '#0d1024', '#72efdd'] },
  },
  {
    id: 'golden-hour-radio',
    title: 'Golden Hour Radio',
    artist: 'The Bramble',
    album: 'Golden Hour Radio',
    duration: 191,
    cover: { motif: 'horizon', colors: ['#ffb703', '#5b1a1a', '#ffe8a3'] },
  },
];

const tracks: Record<string, Track> = Object.fromEntries(trackList.map((track) => [track.id, track]));
const coverOf = (id: string): CoverSpec => tracks[id].cover;

export const DEMO_DATA: DemoData = {
  profile: { name: 'Mara', libraryCount: 248 },
  tracks,
  albums: [
    {
      id: 'glasshouse-album',
      trackId: 'glasshouse',
      title: 'Glasshouse',
      artist: 'June Atlas',
      typeKey: 'type.album',
      addedDaysAgo: 0,
      cover: coverOf('glasshouse'),
      releaseTag: 'out',
    },
    {
      id: 'low-orbit-ep',
      trackId: 'low-orbit',
      title: 'Low Orbit',
      artist: 'Sena Vale',
      typeKey: 'type.ep',
      addedDaysAgo: 1,
      cover: coverOf('low-orbit'),
      releaseTag: 'new',
    },
    {
      id: 'golden-hour-single',
      trackId: 'golden-hour-radio',
      title: 'Golden Hour Radio',
      artist: 'The Bramble',
      typeKey: 'type.single',
      addedDaysAgo: 3,
      cover: coverOf('golden-hour-radio'),
      releaseTag: 'new',
    },
    {
      id: 'night-garden-album',
      trackId: 'static-bloom',
      title: 'Night Garden',
      artist: 'Halcyon State',
      typeKey: 'type.album',
      addedDaysAgo: 6,
      cover: coverOf('static-bloom'),
    },
  ],
  mixes: [
    {
      id: 'morning',
      nameKey: 'made.morning',
      descKey: 'made.morning.desc',
      count: 24,
      covers: [coverOf('paper-lanterns'), coverOf('amber-hours'), coverOf('golden-hour-radio'), coverOf('velvet-static')],
    },
    {
      id: 'focus',
      nameKey: 'made.focus',
      descKey: 'made.focus.desc',
      count: 32,
      covers: [coverOf('glasshouse'), coverOf('tidal-glass'), coverOf('low-orbit'), coverOf('static-bloom')],
    },
    {
      id: 'kitchen',
      nameKey: 'made.kitchen',
      descKey: 'made.kitchen.desc',
      count: 28,
      covers: [coverOf('velvet-static'), coverOf('little-comets'), coverOf('amber-hours'), coverOf('kerosene-sunday')],
    },
    {
      id: 'sunday',
      nameKey: 'made.sunday',
      descKey: 'made.sunday.desc',
      count: 20,
      covers: [coverOf('paper-lanterns'), coverOf('tidal-glass'), coverOf('golden-hour-radio'), coverOf('amber-hours')],
    },
  ],
  playlists: [
    {
      id: 'late-night-kitchen',
      nameKey: 'playlist.lateNightKitchen',
      count: 28,
      minutes: 112,
      pinned: true,
      covers: [coverOf('velvet-static'), coverOf('kerosene-sunday'), coverOf('amber-hours')],
    },
    {
      id: 'sunday-pancakes',
      nameKey: 'playlist.sundayPancakes',
      count: 18,
      minutes: 64,
      pinned: true,
      covers: [coverOf('paper-lanterns'), coverOf('golden-hour-radio'), coverOf('amber-hours')],
    },
    {
      id: 'rainy-window',
      nameKey: 'playlist.rainyWindow',
      count: 34,
      minutes: 128,
      pinned: true,
      covers: [coverOf('tidal-glass'), coverOf('glasshouse'), coverOf('static-bloom')],
    },
    {
      id: 'long-drive-home',
      nameKey: 'playlist.longDriveHome',
      count: 22,
      minutes: 86,
      pinned: true,
      covers: [coverOf('little-comets'), coverOf('low-orbit'), coverOf('kerosene-sunday')],
    },
  ],
  continueItems: [
    {
      id: 'cont-soft-machines',
      trackId: 'velvet-static',
      title: 'Soft Machines',
      artist: 'Nia Okafor',
      progress: 0.58,
      remainingMin: 7,
      cover: coverOf('velvet-static'),
    },
    {
      id: 'cont-slow-tides',
      trackId: 'paper-lanterns',
      title: 'Slow Tides',
      artist: 'Iva Solberg',
      progress: 0.3,
      remainingMin: 14,
      cover: coverOf('paper-lanterns'),
    },
    {
      id: 'cont-morning-mix',
      titleKey: 'made.morning',
      progress: 0.72,
      remainingMin: 9,
      cover: coverOf('amber-hours'),
    },
    {
      id: 'cont-small-hours',
      trackId: 'kerosene-sunday',
      title: 'Small Hours',
      artist: 'The Alba Set',
      progress: 0.2,
      remainingMin: 15,
      cover: coverOf('kerosene-sunday'),
    },
  ],
  trending: [
    { trackId: 'amber-hours', change: 4, isNew: false },
    { trackId: 'velvet-static', change: 2, isNew: false },
    { trackId: 'little-comets', change: -1, isNew: false },
    { trackId: 'low-orbit', change: 0, isNew: true },
    { trackId: 'paper-lanterns', change: 5, isNew: false },
  ],
  dailyMix: {
    number: 1,
    artists: 'Nia Okafor, Halcyon State, Jun Park',
    descKey: 'made.focus.desc',
    covers: [coverOf('velvet-static'), coverOf('static-bloom'), coverOf('little-comets'), coverOf('kerosene-sunday')],
  },
  favouritePlaylistId: 'late-night-kitchen',
  songOfDayId: 'paper-lanterns',
  topArtist: {
    name: 'Halcyon State',
    plays: 34,
    genreKey: 'genre.dreamPop',
    cover: coverOf('static-bloom'),
  },
  listening: {
    totalMinutes: 42,
    goalMinutes: 60,
    buckets: [0, 0, 1, 3, 5, 4, 6, 2, 8, 9, 3, 1],
  },
  recap: {
    totalMinutes: 384,
    topArtist: 'Halcyon State',
    topTrack: 'Velvet Static',
    topGenreKey: 'genre.dreamPop',
    streakDays: 12,
    days: [52, 48, 61, 40, 66, 74, 43],
  },
  nowPlaying: { trackId: 'velvet-static', progress: 0.38, liked: false },
  recentlyPlayedIds: ['tidal-glass', 'kerosene-sunday', 'little-comets', 'static-bloom'],
  newReleaseAlbumIds: ['glasshouse-album', 'low-orbit-ep', 'golden-hour-single'],
  moods: [
    { id: 'focus', labelKey: 'mood.focus', icon: 'target' },
    { id: 'move', labelKey: 'mood.move', icon: 'move' },
    { id: 'unwind', labelKey: 'mood.unwind', icon: 'unwind' },
    { id: 'spark', labelKey: 'mood.spark', icon: 'spark' },
  ],
};

export function albumById(data: DemoData, id: string): Album | undefined {
  return data.albums.find((album) => album.id === id);
}

export function playlistById(data: DemoData, id: string): Playlist | undefined {
  return data.playlists.find((playlist) => playlist.id === id);
}

/** Bucket index (0..11) with the most minutes; ties keep the earliest. */
export function peakBucket(buckets: readonly number[]): { index: number; minutes: number; hour: number } {
  let index = 0;
  let minutes = -1;
  buckets.forEach((value, i) => {
    if (value > minutes) {
      minutes = value;
      index = i;
    }
  });
  return { index, minutes: Math.max(0, minutes), hour: index * 2 };
}
