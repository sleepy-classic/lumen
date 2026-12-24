import type { RepeatMode, Track } from './types';
import { clamp } from './util';

export interface QueueEntry {
  track: Track;
  /** Index in the natural track list. */
  index: number;
  /** Position in the play order. */
  orderPosition: number;
  /** True when the entry wrapped around the end of the queue. */
  wrapped: boolean;
  /** True when the entry is the track that was already playing (repeat one, one-track repeat all). */
  same: boolean;
}

export interface PlayQueueOptions {
  shuffle?: boolean;
  repeat?: RepeatMode;
  /** Natural index of the first track. Default 0. */
  startIndex?: number;
  /** Random source for shuffle. Tests pass a seeded generator. */
  rng?: () => number;
}

/** Queue with natural order, shuffle order and repeat modes. Pure state, no audio. */
export class PlayQueue {
  private tracks: Track[] = [];
  private order: number[] = [];
  private pos = 0;
  private readonly rng: () => number;
  private _shuffle: boolean;
  private _repeat: RepeatMode;

  constructor(tracks: Track[] = [], options: PlayQueueOptions = {}) {
    this.rng = options.rng ?? Math.random;
    this._shuffle = options.shuffle === true;
    this._repeat = options.repeat ?? 'off';
    this.setTracks(tracks, options.startIndex ?? 0);
  }

  get length(): number {
    return this.tracks.length;
  }

  get shuffle(): boolean {
    return this._shuffle;
  }

  get repeat(): RepeatMode {
    return this._repeat;
  }

  /** Natural index of the current track, or -1 for an empty queue. */
  get currentIndex(): number {
    return this.order[this.pos] ?? -1;
  }

  /** Position of the current track in the play order. */
  get currentOrderPosition(): number {
    return this.pos;
  }

  /** Tracks in natural order (copies of the list, not the live array). */
  get naturalTracks(): Track[] {
    return [...this.tracks];
  }

  /** Natural track indexes in play order. */
  get orderIndices(): number[] {
    return [...this.order];
  }

  /** Adds a track after the current entry (next) or at the end of the play order. */
  insert(track: Track, next = false): QueueEntry | null {
    if (this.tracks.length === 0) {
      this.setTracks([track], 0);
      return this.peekCurrent();
    }
    const index = this.tracks.length;
    this.tracks.push(track);
    const target = next ? Math.min(this.order.length, this.pos + 1) : this.order.length;
    this.order.splice(target, 0, index);
    if (target <= this.pos) this.pos += 1;
    return this.peekCurrent();
  }

  /** Removes the entry at a play-order position (never the current track). */
  removeAt(orderPosition: number): boolean {
    if (!Number.isInteger(orderPosition) || orderPosition < 0 || orderPosition >= this.order.length) return false;
    if (orderPosition === this.pos) return false;
    const removed = this.order[orderPosition];
    this.order.splice(orderPosition, 1);
    if (orderPosition < this.pos) this.pos -= 1;
    this.tracks.splice(removed, 1);
    for (let i = 0; i < this.order.length; i += 1) {
      if (this.order[i] > removed) this.order[i] -= 1;
    }
    return true;
  }

  /** Moves to a play-order position without changing the order. */
  jumpTo(orderPosition: number): QueueEntry | null {
    if (!Number.isInteger(orderPosition) || orderPosition < 0 || orderPosition >= this.order.length) return null;
    this.pos = orderPosition;
    return this.peekCurrent();
  }

  private peekCurrent(): QueueEntry | null {
    const index = this.order[this.pos];
    const track = index === undefined ? undefined : this.tracks[index];
    if (!track) return null;
    return { track, index, orderPosition: this.pos, wrapped: false, same: false };
  }

  get current(): Track | null {
    const index = this.currentIndex;
    return index >= 0 ? this.tracks[index] ?? null : null;
  }

  /** Tracks in play order. */
  get sequence(): Track[] {
    return this.order.map((index) => this.tracks[index]).filter((track): track is Track => track !== undefined);
  }

  private shuffled(list: number[]): number[] {
    const copy = [...list];
    for (let i = copy.length - 1; i > 0; i -= 1) {
      const j = Math.min(i, Math.floor(this.rng() * (i + 1)));
      const tmp = copy[i];
      copy[i] = copy[j];
      copy[j] = tmp;
    }
    return copy;
  }

  private buildOrder(start: number): number[] {
    const natural = this.tracks.map((_, index) => index);
    if (!this._shuffle || this.tracks.length === 0) return natural;
    const others = this.shuffled(natural.filter((index) => index !== start));
    return [start, ...others];
  }

  /** Replaces the track list and starts at `startIndex` (natural index). */
  setTracks(tracks: Track[], startIndex = 0): void {
    this.tracks = [...tracks];
    const start = this.tracks.length === 0 ? 0 : clamp(Math.floor(startIndex), 0, this.tracks.length - 1);
    this.order = this.buildOrder(start);
    const position = this.order.indexOf(start);
    this.pos = position >= 0 ? position : 0;
  }

  setShuffle(on: boolean): void {
    if (on === this._shuffle) return;
    const currentIndex = this.currentIndex;
    this._shuffle = on;
    if (currentIndex < 0) return;
    if (on) {
      this.order = this.buildOrder(currentIndex);
      this.pos = 0;
    } else {
      this.order = this.tracks.map((_, index) => index);
      this.pos = currentIndex;
    }
  }

  setRepeat(mode: RepeatMode): void {
    this._repeat = mode;
  }

  /** Next entry for automatic advance (track ended) or a manual next press. Does not commit. */
  peekNext(auto: boolean): QueueEntry | null {
    if (this.tracks.length === 0) return null;
    const currentIndex = this.currentIndex;
    if (auto && this._repeat === 'one') {
      return { track: this.tracks[currentIndex], index: currentIndex, orderPosition: this.pos, wrapped: false, same: true };
    }
    const nextPos = this.pos + 1;
    if (nextPos < this.order.length) {
      const index = this.order[nextPos];
      return { track: this.tracks[index], index, orderPosition: nextPos, wrapped: false, same: index === currentIndex };
    }
    if (this._repeat === 'all') {
      const index = this.order[0];
      return { track: this.tracks[index], index, orderPosition: 0, wrapped: true, same: index === currentIndex };
    }
    return null;
  }

  /** Same as `peekNext`, then moves the position. Returns null at the end of the queue. */
  advance(auto: boolean): QueueEntry | null {
    const entry = this.peekNext(auto);
    if (!entry) return null;
    if (!entry.same) this.pos = entry.orderPosition;
    return entry;
  }

  /** Moves back to the first entry of the play order without changing shuffle. */
  rewindToStart(): QueueEntry | null {
    if (this.order.length === 0) return null;
    const currentIndex = this.currentIndex;
    this.pos = 0;
    const index = this.order[0];
    return { track: this.tracks[index], index, orderPosition: 0, wrapped: true, same: index === currentIndex };
  }

  /** Moves to the previous entry. Returns null when there is none (at the start). */
  prev(): QueueEntry | null {
    if (this.tracks.length === 0) return null;
    const currentIndex = this.currentIndex;
    if (this.pos > 0) {
      this.pos -= 1;
    } else if (this._repeat === 'all' && this.order.length > 1) {
      this.pos = this.order.length - 1;
    } else {
      return null;
    }
    const index = this.order[this.pos];
    return { track: this.tracks[index], index, orderPosition: this.pos, wrapped: this.pos === this.order.length - 1 && index !== currentIndex, same: false };
  }
}
