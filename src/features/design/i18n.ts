/**
 * English and German strings. Every visible word in the design area comes
 * from this file. No emoji. Typographic quotes and ellipses only.
 *
 * Placeholders use {name}. Plural strings carry `_one` and `_other` suffixes;
 * pass the `_other` key to tPlural() and it picks the right form.
 */

import type { Language } from './types.ts';

export type { Language } from './types.ts';

export const en = {
  // Global
  'skip.link': 'Skip to content',
  'tab.home': 'Home',
  'tab.widgets': 'Widgets',
  'tab.theme': 'Theme',
  'tab.share': 'Share',
  'tabs.label': 'Sections',
  'lang.group': 'Language',
  'lang.en': 'English',
  'lang.de': 'Deutsch',
  'demo.note': 'Demo catalogue. Nothing leaves this device.',
  'demo.preview': 'Preview image',
  'doc.title': 'Lumen — Design, widgets and share cards',
  'noscript': 'Lumen needs JavaScript to draw the live light, the glass widgets and the share cards.',
  'widgets.sub': 'Twelve glass cards for your home screen.',

  // Home
  'home.greeting.morning': 'Good morning',
  'home.greeting.afternoon': 'Good afternoon',
  'home.greeting.evening': 'Good evening',
  'home.greeting.night': 'Good night',
  'home.greeting.line': '{greeting}, {name}.',
  'home.subtitle': '{minutes} min listened today',
  'home.mixesReady_one': '{count} mix ready for you',
  'home.mixesReady_other': '{count} mixes ready for you',
  'home.reorderHint': 'Drag the handle to reorder. Your order stays on this device.',
  'home.resetOrder': 'Reset order',
  'home.orderReset': 'Section order reset.',
  'home.seeAll': 'See all',
  'home.seeAllLabel': 'See all: {section}',
  'home.reorderHandle': 'Reorder {section}',
  'home.reorderHandleHint': 'Drag, or press the up and down arrow keys.',
  'home.moved': '{section} moved to position {position} of {total}.',
  'home.sectionLabel': 'Section {section}',
  'section.continue': 'Continue listening',
  'section.made': 'Made for you',
  'section.trending': 'Trending songs',
  'section.recent': 'Recently added',
  'section.pinned': 'Pinned playlists',
  'home.resume': 'Resume {title}',
  'home.minLeft': '{n} min left',
  'home.mixMeta': 'Made for you',
  'home.rank': 'Rank {n}',
  'home.trendUp_one': 'Up 1 place',
  'home.trendUp_other': 'Up {n} places',
  'home.trendDown_one': 'Down 1 place',
  'home.trendDown_other': 'Down {n} places',
  'home.trendNew': 'New entry',
  'home.trendSteady': 'No change',
  'home.playTrack': 'Play {title} by {artist}',
  'home.duration': 'Duration {time}',
  'home.new': 'New',
  'home.addedToday': 'Added today',
  'home.addedYesterday': 'Added yesterday',
  'home.addedDaysAgo_one': 'Added 1 day ago',
  'home.addedDaysAgo_other': 'Added {n} days ago',
  'home.pinnedTag': 'Pinned',
  'home.playPlaylist': 'Play playlist {name}',
  'home.playMix': 'Play mix {name}',
  'home.playAlbum': 'Play {title} by {artist}',
  'home.empty': 'Nothing here yet. Play something to fill this shelf.',

  // Counts
  'count.songs_one': '{count} song',
  'count.songs_other': '{count} songs',
  'count.mixes_one': '{count} mix',
  'count.mixes_other': '{count} mixes',
  'count.plays_one': '{count} play this week',
  'count.plays_other': '{count} plays this week',

  // Mixes
  'made.morning': 'Morning Light',
  'made.morning.desc': 'Soft folk and warm piano for the first hour',
  'made.focus': 'Deep Focus',
  'made.focus.desc': 'Steady beats for long stretches of work',
  'made.kitchen': 'Kitchen Dancing',
  'made.kitchen.desc': 'Disco, funk and bright synths for cooking',
  'made.sunday': 'Slow Sunday',
  'made.sunday.desc': 'Quiet jazz and slow strings for doing nothing',
  'made.dailyName': 'Daily Mix {n}',

  // Playlists
  'playlist.lateNightKitchen': 'Late night kitchen',
  'playlist.sundayPancakes': 'Sunday pancakes',
  'playlist.rainyWindow': 'Rainy window',
  'playlist.longDriveHome': 'Long drive home',

  // Types and genres
  'type.album': 'Album',
  'type.ep': 'EP',
  'type.single': 'Single',
  'genre.dreamPop': 'Dream pop',

  // Widgets
  'w.nowPlaying': 'Now playing',
  'w.recentlyPlayed': 'Recently played',
  'w.favourite': 'Favourite playlist',
  'w.dailyMix': 'Daily mix',
  'w.songOfDay': 'Song of the day',
  'w.listening': 'Listening time today',
  'w.listeningGoal': 'of {goal} min goal',
  'w.listeningReached': 'Goal reached',
  'w.listeningOf': '{total} of {goal} min',
  'w.chartLabel': 'Listening time by time of day. Longest listen: {n} minutes around {time}.',
  'w.hourShort': '{h} h',
  'unit.min': 'min',
  'w.topArtist': 'Top artist of the week',
  'w.newReleases': 'New releases',
  'w.outNow': 'Out now',
  'w.mood': 'Mood',
  'w.moodIdle': 'Pick a mood for your next songs.',
  'w.moodActive': 'Mood: {mood}',
  'mood.focus': 'Focus',
  'mood.move': 'Move',
  'mood.unwind': 'Unwind',
  'mood.spark': 'Spark',
  'w.sleepTimer': 'Sleep timer',
  'w.sleepLength': 'Timer length',
  'w.sleepMinutes': '{n} min',
  'w.sleepStart': 'Start timer',
  'w.sleepStop': 'Stop timer',
  'w.sleepRunning': 'Fading out in {time}',
  'w.sleepFinished': 'Sleep timer finished.',
  'w.sleepStopped': 'Sleep timer stopped.',
  'w.sleepStarted': 'Sleep timer set for {n} minutes.',
  'w.sleepIdle': 'Fade the music out slowly.',
  'w.shuffle': 'Shuffle',
  'w.shuffleAll': 'Shuffle all',
  'w.shuffleOn': 'Shuffling {count} songs',
  'w.shuffleOff': 'Shuffle is off',
  'w.libraryMeta': '{count} songs in your library',
  'w.lockScreen': 'Lock screen',
  'w.play': 'Play',
  'w.pause': 'Pause',
  'w.playNamed': 'Play {title}',
  'w.pauseNamed': 'Pause {title}',
  'w.previous': 'Previous track',
  'w.next': 'Next track',
  'w.like': 'Like {title}',
  'w.unlike': 'Remove like from {title}',
  'w.liked': 'Added {title} to your liked songs.',
  'w.unliked': 'Removed {title} from your liked songs.',
  'w.progressOf': 'Playback position: {title}',
  'w.percentPlayed': '{percent}% played',
  'w.playbackStatus': '{title} by {artist}',
  'w.albumLine': '{artist}, {album}',

  // Theme panel
  'panel.title': 'Design',
  'panel.sub': 'Colours, text size, motion and feedback for this device.',
  'panel.appearance': 'Appearance',
  'panel.modeGroup': 'Colour mode',
  'panel.mode.dark': 'Dark',
  'panel.mode.light': 'Light',
  'panel.themeGroup': 'Theme',
  'panel.swatchLabel': '{theme} theme preview, {mode} mode',
  'panel.passBadge': 'AA {ratio}',
  'panel.failBadge': 'Fails {ratio}',
  'panel.failLabel': 'Fails contrast: body text reaches {ratio}, below 4.5 to 1',
  'panel.passLabel': 'Passes contrast: body text reaches {ratio}',
  'panel.selected': 'Selected',
  'panel.customAccent': 'Custom accent',
  'panel.accentPick': 'Pick an accent colour',
  'panel.accentHex': 'Accent colour hex value',
  'panel.accentHint': 'Six digits, for example #E0457A.',
  'panel.accentInvalid': 'Enter a hex colour like #E0457A.',
  'panel.accentApply': 'Apply',
  'panel.accentReset': 'Use theme accent',
  'panel.accentUsing': 'Custom accent {hex}',
  'panel.accentUsingTheme': 'Using the {theme} accent',
  'panel.textSize': 'Text size',
  'panel.textSizeOption': 'Text size {percent}%',
  'panel.motionGroup': 'Motion and feedback',
  'panel.smooth': 'Smooth animation',
  'panel.smoothDesc': 'Glass edges, light and cards move gently.',
  'panel.haptics': 'Vibration',
  'panel.hapticsDesc': 'A short pulse when a change takes effect.',
  'panel.hapticsUnsupported': 'This device does not offer vibration.',
  'panel.reducedMotionNote': 'Your device asks for less motion, so movement stays off.',
  'panel.language': 'Language',
  'panel.contrast': 'Contrast check',
  'panel.contrastPass': 'Passes WCAG AA. Body text reaches {ratio}.',
  'panel.contrastFail': 'Fails WCAG AA. Body text reaches only {ratio}; 4.5 to 1 is required.',
  'panel.refused': '{theme} was not applied: body text contrast is too low.',
  'panel.themeChanged': 'Theme: {theme}, {mode} mode.',
  'panel.langChanged': 'Language set to English.',
  'panel.modeChanged': 'Mode: {mode}.',
  'panel.accentChanged': 'Accent colour set to {hex}.',
  'panel.accentResetDone': 'Accent colour reset to the theme colour.',
  'panel.saved': 'Saved on this device.',
  'panel.pass': 'Pass',
  'panel.fail': 'Fail',
  'panel.on': 'On',
  'panel.off': 'Off',

  // Contrast pair labels
  'contrast.text-bg': 'Text on background',
  'contrast.text-surface': 'Text on glass',
  'contrast.text-surface-strong': 'Text on raised glass',
  'contrast.muted-bg': 'Secondary text on background',
  'contrast.muted-surface': 'Secondary text on glass',
  'contrast.muted-surface-strong': 'Secondary text on raised glass',
  'contrast.accent-text-bg': 'Accent text on background',
  'contrast.accent-text-surface': 'Accent text on glass',
  'contrast.on-accent-accent': 'Label on accent button',

  // Theme names
  'theme.solar': 'Solar',
  'theme.tide': 'Tide',
  'theme.bloom': 'Bloom',
  'theme.grove': 'Grove',
  'theme.iris': 'Iris',

  // Share studio
  'share.title': 'Share cards',
  'share.sub': 'Lyric and recap cards, drawn on a canvas in your theme.',
  'share.kindGroup': 'Card type',
  'share.kind.lyric': 'Lyric card',
  'share.kind.recap': 'Recap card',
  'share.formatGroup': 'Image format',
  'share.format.story': 'Story 1080 × 1350',
  'share.format.wide': 'Wide 1200 × 630',
  'share.previewLabel': 'Preview: {kind}, {format}, in the {theme} theme.',
  'share.download': 'Download PNG',
  'share.saved': 'Saved {file}.',
  'share.saveFailed': 'Could not save the image. Try the download button again.',
  'share.hint': 'The PNG is drawn on this device. No upload, no account.',
  'share.canvasTitle': '{kind} for {title}',

  // Text drawn on the share cards
  'card.lyricTag': 'Song of the day',
  'card.recapTag': 'Your week in sound',
  'card.minutes': 'minutes listened',
  'card.topArtist': 'Top artist',
  'card.topTrack': 'Top track',
  'card.topGenre': 'Top genre',
  'card.streak': 'Day streak',
  'card.streakUnit': 'days',
  'card.week': 'This week',
  'card.days': 'M,T,W,T,F,S,S',
  'card.listenMark': 'Lumen',
  'card.listenNote': 'lumen.fm',
} as const;

export type MessageKey = keyof typeof en;

export const de: Record<MessageKey, string> = {
  'skip.link': 'Zum Inhalt springen',
  'tab.home': 'Start',
  'tab.widgets': 'Widgets',
  'tab.theme': 'Design',
  'tab.share': 'Teilen',
  'tabs.label': 'Bereiche',
  'lang.group': 'Sprache',
  'lang.en': 'English',
  'lang.de': 'Deutsch',
  'demo.note': 'Demo-Katalog. Nichts verlässt dieses Gerät.',
  'demo.preview': 'Vorschaubild',
  'doc.title': 'Lumen — Design, Widgets und Teilen-Karten',
  'noscript': 'Lumen braucht JavaScript, um das lebendige Licht, die Glas-Widgets und die Teilen-Karten zu zeichnen.',
  'widgets.sub': 'Zwölf Glaskarten für deinen Startbildschirm.',

  'home.greeting.morning': 'Guten Morgen',
  'home.greeting.afternoon': 'Guten Tag',
  'home.greeting.evening': 'Guten Abend',
  'home.greeting.night': 'Gute Nacht',
  'home.greeting.line': '{greeting}, {name}.',
  'home.subtitle': 'Heute {minutes} Min. gehört',
  'home.mixesReady_one': '{count} Mix wartet auf dich',
  'home.mixesReady_other': '{count} Mixe warten auf dich',
  'home.reorderHint': 'Ziehe am Griff, um Bereiche zu sortieren. Deine Reihenfolge bleibt auf diesem Gerät.',
  'home.resetOrder': 'Reihenfolge zurücksetzen',
  'home.orderReset': 'Reihenfolge zurückgesetzt.',
  'home.seeAll': 'Alle anzeigen',
  'home.seeAllLabel': 'Alle anzeigen: {section}',
  'home.reorderHandle': '{section} verschieben',
  'home.reorderHandleHint': 'Ziehen oder mit den Pfeiltasten nach oben und unten verschieben.',
  'home.moved': '{section} ist jetzt an Position {position} von {total}.',
  'home.sectionLabel': 'Bereich {section}',
  'section.continue': 'Weiterhören',
  'section.made': 'Für dich gemacht',
  'section.trending': 'Im Trend',
  'section.recent': 'Zuletzt hinzugefügt',
  'section.pinned': 'Angepinnte Playlists',
  'home.resume': '{title} weiterhören',
  'home.minLeft': 'Noch {n} Min.',
  'home.mixMeta': 'Für dich gemacht',
  'home.rank': 'Platz {n}',
  'home.trendUp_one': '1 Platz nach oben',
  'home.trendUp_other': '{n} Plätze nach oben',
  'home.trendDown_one': '1 Platz nach unten',
  'home.trendDown_other': '{n} Plätze nach unten',
  'home.trendNew': 'Neu eingestiegen',
  'home.trendSteady': 'Unverändert',
  'home.playTrack': '{title} von {artist} abspielen',
  'home.duration': 'Dauer {time}',
  'home.new': 'Neu',
  'home.addedToday': 'Heute hinzugefügt',
  'home.addedYesterday': 'Gestern hinzugefügt',
  'home.addedDaysAgo_one': 'Vor 1 Tag hinzugefügt',
  'home.addedDaysAgo_other': 'Vor {n} Tagen hinzugefügt',
  'home.pinnedTag': 'Angepinnt',
  'home.playPlaylist': 'Playlist {name} abspielen',
  'home.playMix': 'Mix {name} abspielen',
  'home.playAlbum': '{title} von {artist} abspielen',
  'home.empty': 'Hier ist noch nichts. Spiele etwas, um dieses Regal zu füllen.',

  'count.songs_one': '{count} Song',
  'count.songs_other': '{count} Songs',
  'count.mixes_one': '{count} Mix',
  'count.mixes_other': '{count} Mixe',
  'count.plays_one': '{count} Wiedergabe diese Woche',
  'count.plays_other': '{count} Wiedergaben diese Woche',

  'made.morning': 'Morgenlicht',
  'made.morning.desc': 'Sanfter Folk und warmes Klavier für die erste Stunde',
  'made.focus': 'Tiefer Fokus',
  'made.focus.desc': 'Gleichmäßige Beats für lange Arbeitsphasen',
  'made.kitchen': 'Küchentanz',
  'made.kitchen.desc': 'Disco, Funk und helle Synths fürs Kochen',
  'made.sunday': 'Langsamer Sonntag',
  'made.sunday.desc': 'Ruhiger Jazz und langsame Streicher fürs Nichtstun',
  'made.dailyName': 'Tagesmix {n}',

  'playlist.lateNightKitchen': 'Späte Küche',
  'playlist.sundayPancakes': 'Sonntagspfannkuchen',
  'playlist.rainyWindow': 'Regenfenster',
  'playlist.longDriveHome': 'Lange Heimfahrt',

  'type.album': 'Album',
  'type.ep': 'EP',
  'type.single': 'Single',
  'genre.dreamPop': 'Dream Pop',

  'w.nowPlaying': 'Läuft gerade',
  'w.recentlyPlayed': 'Zuletzt gehört',
  'w.favourite': 'Lieblingsplaylist',
  'w.dailyMix': 'Tagesmix',
  'w.songOfDay': 'Song des Tages',
  'w.listening': 'Hörzeit heute',
  'w.listeningGoal': 'von {goal} Min. Ziel',
  'w.listeningReached': 'Ziel erreicht',
  'w.listeningOf': '{total} von {goal} Min.',
  'w.chartLabel': 'Hörzeit nach Tageszeit. Längste Hörzeit: {n} Minuten gegen {time}.',
  'w.hourShort': '{h} h',
  'unit.min': 'Min.',
  'w.topArtist': 'Top-Act der Woche',
  'w.newReleases': 'Neue Veröffentlichungen',
  'w.outNow': 'Jetzt draußen',
  'w.mood': 'Stimmung',
  'w.moodIdle': 'Wähle eine Stimmung für die nächsten Songs.',
  'w.moodActive': 'Stimmung: {mood}',
  'mood.focus': 'Fokus',
  'mood.move': 'Bewegung',
  'mood.unwind': 'Runterkommen',
  'mood.spark': 'Aufladen',
  'w.sleepTimer': 'Einschlaftimer',
  'w.sleepLength': 'Timerdauer',
  'w.sleepMinutes': '{n} Min.',
  'w.sleepStart': 'Timer starten',
  'w.sleepStop': 'Timer stoppen',
  'w.sleepRunning': 'Ausblenden in {time}',
  'w.sleepFinished': 'Einschlaftimer beendet.',
  'w.sleepStopped': 'Einschlaftimer gestoppt.',
  'w.sleepStarted': 'Einschlaftimer auf {n} Minuten gestellt.',
  'w.sleepIdle': 'Blende die Musik langsam aus.',
  'w.shuffle': 'Zufallswiedergabe',
  'w.shuffleAll': 'Alles mischen',
  'w.shuffleOn': '{count} Songs werden gemischt',
  'w.shuffleOff': 'Zufallswiedergabe ist aus',
  'w.libraryMeta': '{count} Songs in deiner Bibliothek',
  'w.lockScreen': 'Sperrbildschirm',
  'w.play': 'Abspielen',
  'w.pause': 'Pause',
  'w.playNamed': '{title} abspielen',
  'w.pauseNamed': '{title} pausieren',
  'w.previous': 'Vorheriger Titel',
  'w.next': 'Nächster Titel',
  'w.like': '{title} gefällt mir',
  'w.unlike': 'Gefällt mir für {title} entfernen',
  'w.liked': '{title} zu deinen Lieblingssongs hinzugefügt.',
  'w.unliked': '{title} aus deinen Lieblingssongs entfernt.',
  'w.progressOf': 'Wiedergabeposition: {title}',
  'w.percentPlayed': '{percent} % gespielt',
  'w.playbackStatus': '{title} von {artist}',
  'w.albumLine': '{artist}, {album}',

  'panel.title': 'Design',
  'panel.sub': 'Farben, Textgröße, Bewegung und Feedback für dieses Gerät.',
  'panel.appearance': 'Erscheinungsbild',
  'panel.modeGroup': 'Farbmodus',
  'panel.mode.dark': 'Dunkel',
  'panel.mode.light': 'Hell',
  'panel.themeGroup': 'Farbthema',
  'panel.swatchLabel': 'Vorschau {theme}, Modus {mode}',
  'panel.passBadge': 'AA {ratio}',
  'panel.failBadge': 'Fällt durch: {ratio}',
  'panel.failLabel': 'Kontrast zu niedrig: Fließtext erreicht {ratio}, unter 4,5 zu 1',
  'panel.passLabel': 'Kontrast bestanden: Fließtext erreicht {ratio}',
  'panel.selected': 'Ausgewählt',
  'panel.customAccent': 'Eigene Akzentfarbe',
  'panel.accentPick': 'Akzentfarbe wählen',
  'panel.accentHex': 'Hex-Wert der Akzentfarbe',
  'panel.accentHint': 'Sechs Zeichen, zum Beispiel #E0457A.',
  'panel.accentInvalid': 'Gib eine Hex-Farbe wie #E0457A ein.',
  'panel.accentApply': 'Übernehmen',
  'panel.accentReset': 'Themenfarbe nutzen',
  'panel.accentUsing': 'Eigene Akzentfarbe {hex}',
  'panel.accentUsingTheme': 'Nutzt die Akzentfarbe von {theme}',
  'panel.textSize': 'Textgröße',
  'panel.textSizeOption': 'Textgröße {percent} %',
  'panel.motionGroup': 'Bewegung und Feedback',
  'panel.smooth': 'Sanfte Animationen',
  'panel.smoothDesc': 'Glaskanten, Licht und Karten bewegen sich sanft.',
  'panel.haptics': 'Vibration',
  'panel.hapticsDesc': 'Ein kurzer Impuls, wenn eine Änderung greift.',
  'panel.hapticsUnsupported': 'Dieses Gerät bietet keine Vibration.',
  'panel.reducedMotionNote': 'Dein Gerät wünscht weniger Bewegung, daher bleibt die Bewegung aus.',
  'panel.language': 'Sprache',
  'panel.contrast': 'Kontrastprüfung',
  'panel.contrastPass': 'Erfüllt WCAG AA. Der Fließtext erreicht {ratio}.',
  'panel.contrastFail': 'Erfüllt WCAG AA nicht. Der Fließtext erreicht nur {ratio}; nötig sind 4,5 zu 1.',
  'panel.refused': '{theme} wurde nicht angewendet: Der Kontrast des Fließtexts ist zu niedrig.',
  'panel.themeChanged': 'Theme: {theme}, Modus {mode}.',
  'panel.langChanged': 'Sprache auf Deutsch gestellt.',
  'panel.modeChanged': 'Modus: {mode}.',
  'panel.accentChanged': 'Akzentfarbe auf {hex} gestellt.',
  'panel.accentResetDone': 'Akzentfarbe auf die Themenfarbe zurückgesetzt.',
  'panel.saved': 'Auf diesem Gerät gespeichert.',
  'panel.pass': 'Bestanden',
  'panel.fail': 'Nicht bestanden',
  'panel.on': 'An',
  'panel.off': 'Aus',

  'contrast.text-bg': 'Text auf Hintergrund',
  'contrast.text-surface': 'Text auf Glas',
  'contrast.text-surface-strong': 'Text auf erhöhtem Glas',
  'contrast.muted-bg': 'Nebentext auf Hintergrund',
  'contrast.muted-surface': 'Nebentext auf Glas',
  'contrast.muted-surface-strong': 'Nebentext auf erhöhtem Glas',
  'contrast.accent-text-bg': 'Akzenttext auf Hintergrund',
  'contrast.accent-text-surface': 'Akzenttext auf Glas',
  'contrast.on-accent-accent': 'Beschriftung auf Akzentfläche',

  'theme.solar': 'Solar',
  'theme.tide': 'Tide',
  'theme.bloom': 'Blüte',
  'theme.grove': 'Hain',
  'theme.iris': 'Iris',

  'share.title': 'Teilen-Karten',
  'share.sub': 'Text- und Rückblick-Karten, auf einem Canvas in deinem Theme gezeichnet.',
  'share.kindGroup': 'Kartentyp',
  'share.kind.lyric': 'Textkarte',
  'share.kind.recap': 'Rückblick-Karte',
  'share.formatGroup': 'Bildformat',
  'share.format.story': 'Story 1080 × 1350',
  'share.format.wide': 'Breit 1200 × 630',
  'share.previewLabel': 'Vorschau: {kind}, {format}, im Theme {theme}.',
  'share.download': 'PNG herunterladen',
  'share.saved': '{file} gespeichert.',
  'share.saveFailed': 'Bild konnte nicht gespeichert werden. Versuche es erneut.',
  'share.hint': 'Das PNG wird auf diesem Gerät gezeichnet. Kein Upload, kein Konto.',
  'share.canvasTitle': '{kind} für {title}',

  'card.lyricTag': 'Song des Tages',
  'card.recapTag': 'Deine Woche in Klang',
  'card.minutes': 'Minuten gehört',
  'card.topArtist': 'Top-Act',
  'card.topTrack': 'Top-Titel',
  'card.topGenre': 'Top-Genre',
  'card.streak': 'Tage in Folge',
  'card.streakUnit': 'Tage',
  'card.week': 'Diese Woche',
  'card.days': 'M,D,M,D,F,S,S',
  'card.listenMark': 'Lumen',
  'card.listenNote': 'lumen.local',
};

export const DICTIONARIES: Record<Language, Record<MessageKey, string>> = { en, de };
export const MESSAGE_KEYS = Object.keys(en) as MessageKey[];

export function isLanguage(value: unknown): value is Language {
  return value === 'en' || value === 'de';
}

/** Picks German for `de*` browser languages, English for everything else. */
export function detectLanguage(
  nav?: { language?: string; languages?: readonly string[] } | null,
): Language {
  if (!nav) return 'en';
  const first = nav.languages && nav.languages.length > 0 ? nav.languages[0] : nav.language;
  return typeof first === 'string' && first.toLowerCase().startsWith('de') ? 'de' : 'en';
}

export function localeOf(language: Language): string {
  return language === 'de' ? 'de-DE' : 'en-GB';
}

/** Replaces `{name}` placeholders. Unknown placeholders stay visible. */
export function interpolate(template: string, vars?: Record<string, string | number>): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, key: string) =>
    Object.prototype.hasOwnProperty.call(vars, key) ? String(vars[key]) : match,
  );
}

export function translate(
  language: Language,
  key: MessageKey,
  vars?: Record<string, string | number>,
): string {
  const table = DICTIONARIES[language] ?? en;
  const template = table[key] ?? en[key] ?? key;
  return interpolate(template, vars);
}

/**
 * Plural lookup. Pass the `_other` key; `_one` is used when the language's
 * plural rules select "one" for `count`.
 */
export function translatePlural(
  language: Language,
  otherKey: MessageKey,
  count: number,
  vars?: Record<string, string | number>,
): string {
  let category = 'other';
  try {
    category = new Intl.PluralRules(localeOf(language)).select(count);
  } catch {
    category = count === 1 ? 'one' : 'other';
  }
  const oneKey = otherKey.replace(/_other$/, '_one') as MessageKey;
  const table = DICTIONARIES[language] ?? en;
  const key = category === 'one' && oneKey in table ? oneKey : otherKey;
  // Strings use either {count} or {n}; bind both so every plural key works.
  return translate(language, key, { n: count, count, ...vars });
}

export type Translator = {
  (key: MessageKey, vars?: Record<string, string | number>): string;
  plural: (otherKey: MessageKey, count: number, vars?: Record<string, string | number>) => string;
  language: Language;
};

export function createTranslator(language: Language): Translator {
  const t = ((key: MessageKey, vars?: Record<string, string | number>) =>
    translate(language, key, vars)) as Translator;
  t.plural = (otherKey, count, vars) => translatePlural(language, otherKey, count, vars);
  t.language = language;
  return t;
}

export function formatNumber(value: number, language: Language): string {
  return new Intl.NumberFormat(localeOf(language)).format(value);
}

export function formatPercent(value: number, language: Language): string {
  return new Intl.NumberFormat(localeOf(language)).format(value);
}

/** "24 December" / "24. Dezember" */
export function formatDayMonth(date: Date, language: Language): string {
  return new Intl.DateTimeFormat(localeOf(language), { day: 'numeric', month: 'long' }).format(date);
}

/** "Wednesday, 24 December" / "Mittwoch, 24. Dezember" */
export function formatWeekdayDate(date: Date, language: Language): string {
  return new Intl.DateTimeFormat(localeOf(language), {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(date);
}

/** "21:48" in both languages (24-hour clock). */
export function formatClock(date: Date, language: Language): string {
  return new Intl.DateTimeFormat(localeOf(language), {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(date);
}

/** "3:42" from seconds. */
export function formatDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.round(totalSeconds));
  const minutes = Math.floor(safe / 60);
  const seconds = safe % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

/** "1 h 52 min" / "1 Std. 52 Min." from minutes. */
export function formatHoursMinutes(totalMinutes: number, language: Language): string {
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (language === 'de') {
    if (hours === 0) return `${minutes} Min.`;
    return minutes === 0 ? `${hours} Std.` : `${hours} Std. ${minutes} Min.`;
  }
  if (hours === 0) return `${minutes} min`;
  return minutes === 0 ? `${hours} h` : `${hours} h ${minutes} min`;
}
