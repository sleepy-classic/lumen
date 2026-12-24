/* Type shims for the plain-JS social module (checked by the account tsconfig). */
export function createSocialArea(options: { accountArea: any; [key: string]: unknown }): any;
export function createPlaybackBridge(services: { activity: any; taste: any; account: any }): {
  onTrackStart(track: unknown): Promise<{ shared: boolean; taste: boolean; reason?: string }>;
  isAllowed(track: unknown): boolean;
};
export function createFriendsView(ctx: Record<string, unknown>): {
  mount(element: HTMLElement): void;
  destroy(): void;
  render(): void;
};
export function createTogetherView(ctx: Record<string, unknown>): {
  mount(element: HTMLElement): void;
  destroy(): void;
  render(): void;
};
export function createSilentPlayer(now?: () => number): any;
export function createBroadcastChannelTransport(topic: string): any;
export function createSupabaseRealtimeTransport(realtime: any, topic: string, options?: Record<string, unknown>): any;
export function createMemoryBus(): any;
export function createLiveSession(options: Record<string, unknown>): any;
export function summarizeTaste(taste: any, limit?: number): any;
export function computeTasteMatch(mine: any, theirs: any): any;
