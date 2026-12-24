/**
 * Lumen design area — public entry point.
 *
 *   import { createDesignArea, mountHomeScreen, mountWidgetBoard } from './features/design/index.ts';
 *
 * See docs/design.md for the full integration contract (tokens, events,
 * mounts and the steps the core shell must call).
 */

export { createDesignArea, isValidAccent } from './controller.ts';
export type { DesignArea, DesignAreaOptions, DesignChange } from './controller.ts';

export { mountHomeScreen, greetingKeyForHour, SECTION_KEYS } from './home.ts';
export type { GreetingKey, HomeView } from './home.ts';

export { mountWidgetBoard, WIDGET_IDS, WIDGET_TITLES } from './widgets.ts';
export type { PlayerState, WidgetBoard, WidgetBoardOptions, WidgetId } from './widgets.ts';

export { mountThemePanel } from './theme-panel.ts';
export type { ThemePanelView } from './theme-panel.ts';

export { mountShareStudio, triggerDownload } from './share-studio.ts';
export type { ShareStudioView } from './share-studio.ts';

export {
  SHARE_FORMATS,
  SHARE_FONTS,
  buildShareCardContent,
  drawShareCard,
  exportSharePng,
  fitText,
  renderShareToCanvas,
  shareFileName,
  wrapText,
} from './share.ts';
export type {
  DrawnCard,
  LyricCardContent,
  RecapCardContent,
  ShareCardContent,
  ShareCardRequest,
  ShareFormatId,
  ShareKind,
} from './share.ts';

export {
  DEFAULT_SETTINGS,
  FONT_SCALES,
  MODES,
  THEMES,
  getTheme,
  listThemeIds,
  resolveTheme,
  swatchColors,
  themeContrast,
  tokensFromTheme,
} from './themes.ts';

export {
  MIN_BODY_CONTRAST,
  contrastRatio,
  ensureContrast,
  evaluateResolvedTheme,
  formatRatio,
  normalizeHex,
  pickInk,
} from './contrast.ts';

export { LUMEN_EVENTS } from './events.ts';
export type {
  LumenEventMap,
  LumenEventName,
  LumenNavigateDetail,
  LumenOrderDetail,
  LumenPlayerDetail,
  LumenPlayDetail,
  LumenShareDetail,
  LumenShuffleDetail,
  LumenSleepDetail,
  LumenMoodDetail,
} from './events.ts';

export {
  HOME_SECTIONS,
  HOME_ORDER_KEY,
  defaultHomeOrder,
  isDefaultHomeOrder,
  moveHomeSection,
  normalizeHomeOrder,
  reorderWithKey,
} from './home-order.ts';
export type { HomeSectionId } from './home-order.ts';

export {
  DICTIONARIES,
  MESSAGE_KEYS,
  createTranslator,
  detectLanguage,
  formatClock,
  formatDayMonth,
  formatDuration,
  formatHoursMinutes,
  formatWeekdayDate,
  localeOf,
  translate,
  translatePlural,
} from './i18n.ts';
export type { Language, MessageKey, Translator } from './i18n.ts';

export {
  STORAGE_KEYS,
  createMemoryStorage,
  loadHomeOrder,
  loadSettings,
  sanitizeSettings,
  saveHomeOrder,
  saveSettings,
} from './store.ts';

export { HAPTIC_PATTERNS, haptic, hapticNamed, supportsHaptics } from './haptics.ts';
export type { HapticName, HapticNavigator } from './haptics.ts';
export type { HapticNavigator as HapticNavigatorLike } from './haptics.ts';

export { createLiveBackground, drawLiveFrame, lerpPalette } from './live-background.ts';
export type { LiveBackground, LivePalette } from './live-background.ts';

export { DEMO_DATA } from './data.ts';
export type { DemoData, Track, Album, Mix, Playlist, MoodDef } from './data.ts';
export type { CoverSpec, CoverMotif } from './covers.ts';

export type {
  ContrastCheck,
  ContrastPairId,
  ContrastReport,
  DesignSettings,
  Mode,
  ModePalette,
  ResolvedTheme,
  StorageLike,
  ThemeDef,
  ThemeListener,
} from './types.ts';
