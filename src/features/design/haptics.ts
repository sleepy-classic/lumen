/**
 * Haptic feedback through navigator.vibrate where the device supports it.
 * Every call is safe: missing API, blocked calls and disabled settings simply
 * return false.
 */

export interface HapticNavigator {
  vibrate?: (pattern: number | number[]) => boolean;
}

export const HAPTIC_PATTERNS = {
  /** Small confirmation: chip selected, timer option chosen. */
  tap: 8,
  /** Play, pause, shuffle, theme change. */
  press: 12,
  /** Section dropped into a new slot. */
  snap: [8, 22, 12],
  /** Timer finished, goal reached. */
  done: [12, 34, 12, 34, 24],
} as const;

export type HapticName = keyof typeof HAPTIC_PATTERNS;

export function supportsHaptics(nav?: HapticNavigator | null): boolean {
  const target = nav ?? (globalThis as { navigator?: HapticNavigator }).navigator;
  return Boolean(target && typeof target.vibrate === 'function');
}

/**
 * Fires a vibration pattern when enabled and supported.
 * Returns true only when the device accepted the vibration.
 */
export function haptic(
  pattern: number | readonly number[],
  enabled: boolean,
  nav?: HapticNavigator | null,
): boolean {
  if (!enabled) return false;
  const target = nav ?? (globalThis as { navigator?: HapticNavigator }).navigator;
  if (!target || typeof target.vibrate !== 'function') return false;
  try {
    const payload = typeof pattern === 'number' ? pattern : [...pattern];
    return target.vibrate(payload) !== false;
  } catch {
    return false;
  }
}

export function hapticNamed(
  name: HapticName,
  enabled: boolean,
  nav?: HapticNavigator | null,
): boolean {
  return haptic(HAPTIC_PATTERNS[name], enabled, nav);
}
