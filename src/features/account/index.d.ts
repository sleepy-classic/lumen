/* Type shims for the plain-JS account module (checked by its own tsconfig). */
export function createAccountArea(options?: Record<string, unknown>): any;
export function createAccountView(ctx: {
  area: any;
  demo?: unknown;
  summary?: () => { playlists: number; likes: number };
}): {
  mount(element: HTMLElement): void;
  destroy(): void;
  render(): void;
};
export function assertPublicKey(key: string): string;
export function filterTracks<T>(tracks: T[], mode?: string): T[];
export function isTrackAllowed(track: unknown, mode?: string): boolean;
export function trackIsExplicit(track: unknown): boolean;
export function createRealtime(options: { url: string; anonKey: string; [key: string]: unknown }): any;
export function requestNotificationPermission(): Promise<string>;
export function getNotificationPermission(): string;
export const DEFAULT_SETTINGS: Record<string, unknown>;
export const STORAGE_KEYS: Record<string, string>;
export const NOTIFICATION_TYPES: readonly string[];
