/* English and German strings for the lyrics area. Self-contained so the module
   does not need edits to src/lib/i18n.ts. */
import type { LyricsLang } from './types';

type Dict = Record<string, string>;

const en: Dict = {
  lyricsTitle: 'Lyrics',
  lyricsOpenFullscreen: 'Open fullscreen lyrics',
  lyricsFullscreenTitle: 'Lyrics fullscreen',
  lyricsClose: 'Close lyrics',
  lyricsBackToPlayer: 'Back to player',
  lyricsDragHint: 'Drag down or tap Back to close',
  lyricsLoading: 'Looking for lyrics…',
  lyricsLoadingBody: 'Asking LRCLIB for this track.',
  lyricsSyncedBadge: 'Synced',
  lyricsPlainBadge: 'Plain lyrics',
  lyricsInstrumentalBadge: 'Instrumental',
  lyricsNoLyricsBadge: 'No lyrics',
  lyricsFromLrclib: 'Lyrics from LRCLIB',
  lyricsViewOnLrclib: 'View on LRCLIB',
  lyricsEmptyTitle: 'No lyrics for this track',
  lyricsEmptyBody: 'LRCLIB has no lyrics for this recording. Many recordings from the Internet Archive are instrumental, and nobody has submitted lyrics for this one.',
  lyricsInstrumentalTitle: 'No lyrics for this track',
  lyricsInstrumentalBody: 'LRCLIB marks this recording as instrumental. There are no words to show.',
  lyricsErrorTitle: 'Lyrics did not load',
  lyricsErrorBody: 'LRCLIB could not be reached. Check your connection and try again.',
  lyricsRateLimitedBody: 'LRCLIB is busy right now and asked Lumen to slow down. Try again in a moment.',
  lyricsRetry: 'Try again',
  lyricsPlainNote: 'Plain lyrics. This track has no time stamps, so lines cannot follow the music or seek.',
  lyricsTapToSeek: 'Tap a line to jump to that part of the track.',
  lyricsLineSeek: 'Jump to {time}: {text}',
  lyricsActiveLine: 'Current line',
  lyricsKaraoke: 'Karaoke',
  lyricsKaraokeOn: 'Karaoke on',
  lyricsKaraokeOff: 'Karaoke off',
  lyricsHideNext: 'Hide next line',
  lyricsHideNextHint: 'The next line is covered so you sing from memory.',
  lyricsNextHidden: 'Next line hidden',
  lyricsStartCountIn: 'Count-in and play',
  lyricsCountInLabel: 'Count-in',
  lyricsCountInReady: 'Get ready — {beat} of {total}',
  lyricsCountInDone: 'Play',
  lyricsBacking: 'Backing volume',
  lyricsBackingValue: '{n} percent',
  lyricsKaraokeNote: 'A web app cannot remove the lead vocal from one mixed track. Instead, karaoke mode lowers the whole track to a softer backing volume while you sing.',
  lyricsKaraokeNeedsSync: 'Karaoke needs synced lyrics. This track has none.',
  lyricsKaraokeNeedsLyrics: 'Karaoke is not available without lyrics.',
  lyricsTranslate: 'Translate',
  lyricsTranslateLabel: 'Second language',
  lyricsTranslateOff: 'Off',
  lyricsTranslateNote: 'Machine translation by MyMemory. Not checked by a person.',
  lyricsTranslating: 'Translating…',
  lyricsTranslateError: 'Translation did not load. The original lyrics stay visible.',
  lyricsTranslateQuota: 'The free MyMemory limit is reached for now. The original lyrics stay visible.',
  lyricsTranslatePartial: 'Some lines are not translated: the free limit allows {n} lines per track.',
  lyricsSourceLabel: 'Original',
  lyricsTranslatedLabel: 'Translated',
  lyricsNothingToTranslate: 'Nothing to translate yet.',
  lyricsPausedNote: 'Paused',
  lyricsUntitled: 'Unknown track',
  lyricsPanelAria: 'Lyrics panel for {title} by {artist}',
};

const de: Dict = {
  lyricsTitle: 'Songtext',
  lyricsOpenFullscreen: 'Songtext im Vollbild öffnen',
  lyricsFullscreenTitle: 'Songtext im Vollbild',
  lyricsClose: 'Songtext schließen',
  lyricsBackToPlayer: 'Zurück zum Player',
  lyricsDragHint: 'Nach unten ziehen oder auf Zurück tippen zum Schließen',
  lyricsLoading: 'Songtext wird gesucht…',
  lyricsLoadingBody: 'LRCLIB wird für diesen Titel gefragt.',
  lyricsSyncedBadge: 'Synchron',
  lyricsPlainBadge: 'Text ohne Zeitmarken',
  lyricsInstrumentalBadge: 'Instrumental',
  lyricsNoLyricsBadge: 'Kein Text',
  lyricsFromLrclib: 'Songtext von LRCLIB',
  lyricsViewOnLrclib: 'Auf LRCLIB ansehen',
  lyricsEmptyTitle: 'Kein Songtext für diesen Titel',
  lyricsEmptyBody: 'LRCLIB hat für diese Aufnahme keinen Songtext. Viele Aufnahmen aus dem Internet Archive sind instrumental, und für diese hat niemand einen Text eingereicht.',
  lyricsInstrumentalTitle: 'Kein Songtext für diesen Titel',
  lyricsInstrumentalBody: 'LRCLIB führt diese Aufnahme als instrumental. Es gibt keine Wörter zum Anzeigen.',
  lyricsErrorTitle: 'Songtext wurde nicht geladen',
  lyricsErrorBody: 'LRCLIB war nicht erreichbar. Prüfe deine Verbindung und versuche es erneut.',
  lyricsRateLimitedBody: 'LRCLIB ist gerade ausgelastet und bittet Lumen, langsamer zu fragen. Versuche es gleich noch einmal.',
  lyricsRetry: 'Erneut versuchen',
  lyricsPlainNote: 'Text ohne Zeitmarken. Dieser Titel hat keine Zeitstempel, also können die Zeilen nicht mitlaufen und nicht springen.',
  lyricsTapToSeek: 'Tippe eine Zeile an, um an diese Stelle zu springen.',
  lyricsLineSeek: 'Zu {time} springen: {text}',
  lyricsActiveLine: 'Aktuelle Zeile',
  lyricsKaraoke: 'Karaoke',
  lyricsKaraokeOn: 'Karaoke an',
  lyricsKaraokeOff: 'Karaoke aus',
  lyricsHideNext: 'Nächste Zeile verdecken',
  lyricsHideNextHint: 'Die nächste Zeile ist verdeckt, damit du aus dem Kopf singst.',
  lyricsNextHidden: 'Nächste Zeile verdeckt',
  lyricsStartCountIn: 'Einzählen und abspielen',
  lyricsCountInLabel: 'Einzählen',
  lyricsCountInReady: 'Fertig machen — {beat} von {total}',
  lyricsCountInDone: 'Los',
  lyricsBacking: 'Lautstärke der Begleitung',
  lyricsBackingValue: '{n} Prozent',
  lyricsKaraokeNote: 'Eine Web-App kann die Gesangsstimme nicht aus einer gemischten Spur entfernen. Stattdessen senkt der Karaoke-Modus den ganzen Titel auf eine leisere Begleitung, während du singst.',
  lyricsKaraokeNeedsSync: 'Karaoke braucht synchronisierte Zeilen. Dieser Titel hat keine.',
  lyricsKaraokeNeedsLyrics: 'Karaoke ist ohne Songtext nicht verfügbar.',
  lyricsTranslate: 'Übersetzen',
  lyricsTranslateLabel: 'Zweite Sprache',
  lyricsTranslateOff: 'Aus',
  lyricsTranslateNote: 'Maschinelle Übersetzung von MyMemory. Nicht von einem Menschen geprüft.',
  lyricsTranslating: 'Wird übersetzt…',
  lyricsTranslateError: 'Übersetzung wurde nicht geladen. Der Originaltext bleibt sichtbar.',
  lyricsTranslateQuota: 'Das kostenlose MyMemory-Limit ist gerade erreicht. Der Originaltext bleibt sichtbar.',
  lyricsTranslatePartial: 'Einige Zeilen sind nicht übersetzt: Das kostenlose Limit erlaubt {n} Zeilen pro Titel.',
  lyricsSourceLabel: 'Original',
  lyricsTranslatedLabel: 'Übersetzt',
  lyricsNothingToTranslate: 'Noch nichts zu übersetzen.',
  lyricsPausedNote: 'Pausiert',
  lyricsUntitled: 'Unbekannter Titel',
  lyricsPanelAria: 'Songtext-Bereich für {title} von {artist}',
};

const DICTS: Record<LyricsLang, Dict> = { en, de };

export function lyricsT(lang: LyricsLang, key: string, vars?: Record<string, string | number>): string {
  const dict = DICTS[lang] || en;
  let s = dict[key] ?? en[key] ?? key;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
  }
  return s;
}

export type LyricsT = (key: string, vars?: Record<string, string | number>) => string;

export function makeLyricsT(lang: LyricsLang): LyricsT {
  return (key, vars) => lyricsT(lang, key, vars);
}
