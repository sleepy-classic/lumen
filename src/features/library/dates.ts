// Local-time date helpers. Day boundaries follow the device time zone.

export const DAY_MS = 86_400_000;

/** Local midnight of the day that contains the timestamp. */
export function startOfLocalDay(timestamp: number): number {
  const date = new Date(timestamp);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

/** Moves a timestamp by whole local days. Handles month ends and daylight saving. */
export function addLocalDays(timestamp: number, days: number): number {
  const date = new Date(timestamp);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days, date.getHours(), date.getMinutes(), date.getSeconds(), date.getMilliseconds()).getTime();
}

/** Moves the local day that contains the timestamp by whole days and returns local midnight. */
export function addLocalDayStart(timestamp: number, days: number): number {
  const date = new Date(timestamp);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days).getTime();
}

/** Local calendar day as YYYY-MM-DD. */
export function localDayKey(timestamp: number): string {
  const date = new Date(timestamp);
  const year = String(date.getFullYear()).padStart(4, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** Start and end (exclusive) of the local day that contains the timestamp. */
export function localDayRange(timestamp: number): { start: number; end: number } {
  const start = startOfLocalDay(timestamp);
  const date = new Date(start);
  const end = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1).getTime();
  return { start, end };
}

/** Clamps a number into the inclusive range. */
export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
