// Explicit content filter. Metadata only: no guessing from titles.

/**
 * A track counts as explicit when its metadata says so.
 * Accepted shapes: { explicit: true } or { contentRating: 'explicit' }.
 * Unknown or missing metadata is treated as not explicit.
 * @param {any} track
 * @returns {boolean}
 */
export function trackIsExplicit(track) {
  if (!track || typeof track !== 'object') return false;
  if (track.explicit === true) return true;
  if (typeof track.contentRating === 'string' && track.contentRating.toLowerCase() === 'explicit') return true;
  return false;
}

/**
 * @param {any} track
 * @param {'all' | 'clean'} mode
 * @returns {boolean}
 */
export function isTrackAllowed(track, mode) {
  if (mode !== 'clean') return true;
  return !trackIsExplicit(track);
}

/**
 * Filter a track list for the "clean" mode. Keeps track order and never mutates.
 * @template T
 * @param {T[]} tracks
 * @param {'all' | 'clean'} mode
 * @returns {T[]}
 */
export function filterTracks(tracks, mode) {
  if (!Array.isArray(tracks)) return [];
  if (mode !== 'clean') return [...tracks];
  return tracks.filter((track) => isTrackAllowed(track, mode));
}
