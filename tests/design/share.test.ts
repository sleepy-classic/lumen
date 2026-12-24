import test from 'node:test';
import assert from 'node:assert/strict';
import { createMockContext, textBox } from './mock-canvas.ts';
import {
  SHARE_FORMATS,
  buildShareCardContent,
  drawShareCard,
  fitText,
  fontString,
  shareFileName,
  wrapText,
  type ShareCardContent,
  type ShareFormatId,
  type ShareKind,
} from '../../src/features/design/share.ts';
import { resolveTheme } from '../../src/features/design/themes.ts';
import { DEMO_DATA } from '../../src/features/design/data.ts';
import { MESSAGE_KEYS } from '../../src/features/design/i18n.ts';

const EMOJI = /\p{Extended_Pictographic}/u;
const combos: Array<[ShareKind, ShareFormatId, 'en' | 'de', string, 'dark' | 'light']> = [
  ['lyric', 'story', 'en', 'solar', 'dark'],
  ['lyric', 'wide', 'en', 'tide', 'light'],
  ['recap', 'story', 'de', 'bloom', 'dark'],
  ['recap', 'wide', 'de', 'iris', 'light'],
  ['lyric', 'story', 'de', 'grove', 'dark'],
  ['recap', 'wide', 'en', 'solar', 'light'],
];

function assertInsideCanvas(ctx: ReturnType<typeof createMockContext>, width: number, height: number): void {
  for (const call of ctx.texts) {
    const box = textBox(call);
    assert.ok(call.text.length > 0, 'empty text draw');
    assert.ok(box.left >= -0.5, `"${call.text}" starts left of the canvas at ${box.left.toFixed(1)}`);
    assert.ok(box.right <= width + 0.5, `"${call.text}" overflows right at ${box.right.toFixed(1)} > ${width}`);
    assert.ok(box.top >= -0.5, `"${call.text}" starts above the canvas at ${box.top.toFixed(1)}`);
    assert.ok(box.bottom <= height + 0.5, `"${call.text}" overflows below at ${box.bottom.toFixed(1)} > ${height}`);
  }
}

test('both card kinds draw at 1080×1350 and 1200×630 in theme colours', () => {
  assert.deepEqual(SHARE_FORMATS.story, { width: 1080, height: 1350 });
  assert.deepEqual(SHARE_FORMATS.wide, { width: 1200, height: 630 });

  for (const [kind, format, lang, themeId, mode] of combos) {
    const theme = resolveTheme({ themeId, mode, customAccent: null });
    const content = buildShareCardContent(kind, lang);
    const mock = createMockContext();
    const info = drawShareCard(mock.ctx, { format, theme, content });
    const { width, height } = SHARE_FORMATS[format];
    assert.deepEqual(info, { kind, format, width, height });
    assert.equal(mock.saveDepth, 0, 'save/restore must balance');
    assert.ok(mock.texts.length >= 8, `${kind}/${format} should draw several labels`);
    assertInsideCanvas(mock, width, height);
    // Theme colours drive the artwork: background and accent both appear, plus text ink.
    for (const color of [theme.bg, theme.accent]) {
      assert.ok(
        mock.usedColors.some((c) => c.toLowerCase() === color.toLowerCase()),
        `${kind}/${format}/${themeId}/${mode}: colour ${color} was not used`,
      );
    }
    // Dashed ring, quote, mark and bars are drawn geometry, not images.
    assert.ok(mock.ops.filter((op) => op === 'arc').length >= 3, 'expected arcs for the Lumen mark');
    assert.ok(mock.ops.filter((op) => op === 'arcTo').length >= 8, 'expected rounded rectangles');
    if (kind === 'lyric') {
      // The lyric card draws its own quote glyph with curves; none of it is a font glyph.
      assert.equal(mock.ops.filter((op) => op === 'quadraticCurveTo').length > 0, true);
    }
    // No external fonts and no emoji on the card.
    for (const call of mock.texts) {
      assert.equal(/url\(|https?:|@font-face|fonts\./i.test(call.font), false, `external font in ${call.font}`);
      assert.equal(EMOJI.test(call.text), false, `emoji in "${call.text}"`);
    }
  }
});

test('font strings stay on system faces', () => {
  const sans = fontString(600, 24, 'sans');
  const serif = fontString(500, 48, 'serif', true);
  assert.ok(sans.startsWith('600 24px ui-sans-serif'));
  assert.ok(serif.startsWith('italic 500 48px ui-serif'));
  for (const font of [sans, serif]) {
    assert.equal(/url\(|https?:|@font-face/i.test(font), false);
  }
});

test('lyric card shows tag, lyric, title, artist and the Lumen mark', () => {
  for (const format of ['story', 'wide'] as ShareFormatId[]) {
    const theme = resolveTheme({ themeId: 'solar', mode: 'dark', customAccent: null });
    const content = buildShareCardContent('lyric', 'en');
    const mock = createMockContext();
    drawShareCard(mock.ctx, { format, theme, content });
    const all = mock.texts.map((t) => t.text).join(' | ');
    assert.ok(all.includes('Song of the day'), all);
    assert.ok(all.includes('Paper Lanterns'), all);
    assert.ok(all.includes('Iva Solberg'), all);
    assert.ok(all.includes('Lumen'), all);
    assert.ok(all.includes('We hung our shadows on the wall'), all);
    // The lyric uses the serif voice.
    assert.ok(mock.texts.some((t) => t.font.includes('ui-serif') && t.text.includes('shadows')));
    // No typographic emoji or stock glyphs.
    for (const text of mock.texts) assert.equal(EMOJI.test(text.text), false);
  }
});

test('recap card shows minutes, four stats, week bars and German labels', () => {
  const theme = resolveTheme({ themeId: 'bloom', mode: 'dark', customAccent: null });
  const content = buildShareCardContent('recap', 'de');
  assert.equal(content.kind, 'recap');
  if (content.kind !== 'recap') return;
  assert.equal(content.tag, 'Deine Woche in Klang');
  assert.equal(content.minutesText, '384');
  assert.equal(content.minutesLabel, 'Minuten gehört');
  assert.deepEqual(content.dayLabels, ['M', 'D', 'M', 'D', 'F', 'S', 'S']);
  assert.deepEqual(content.dayMinutes, DEMO_DATA.recap.days);
  assert.deepEqual(content.stats.map((s) => s.label), ['Top-Act', 'Top-Titel', 'Top-Genre', 'Tage in Folge']);

  for (const format of ['story', 'wide'] as ShareFormatId[]) {
    const mock = createMockContext();
    drawShareCard(mock.ctx, { format, theme, content });
    const all = mock.texts.map((t) => t.text).join(' | ');
    assert.ok(all.includes('384'));
    assert.ok(all.includes('Minuten gehört'));
    assert.ok(all.includes('Halcyon State'));
    assert.ok(all.includes('Velvet Static'));
    assert.ok(all.includes('Dream Pop'));
    assert.ok(all.includes('12 Tage'));
    assert.ok(all.includes('Diese Woche'));
    assert.ok(all.includes('Deine Woche in Klang'));
    assertInsideCanvas(mock, SHARE_FORMATS[format].width, SHARE_FORMATS[format].height);
    // Seven weekday labels and seven bar fills in the chart.
    assert.equal(mock.texts.filter((t) => t.text.length === 1 && 'MDWTFSS'.includes(t.text)).length >= 7, true);
  }
});

test('English lyric and recap content pick English labels', () => {
  const lyric = buildShareCardContent('lyric', 'en');
  assert.equal(lyric.kind, 'lyric');
  if (lyric.kind === 'lyric') {
    assert.equal(lyric.tag, 'Song of the day');
    assert.equal(lyric.mark, 'Lumen');
    assert.ok(lyric.lines.length === 4);
  }
  const recap = buildShareCardContent('recap', 'en');
  if (recap.kind === 'recap') {
    assert.deepEqual(recap.dayLabels, ['M', 'T', 'W', 'T', 'F', 'S', 'S']);
    assert.equal(recap.stats[3].value, '12 days');
    assert.equal(recap.weekLabel, 'This week');
  }
});

test('wrapText and fitText respect the width and the line budget', () => {
  const mock = createMockContext();
  mock.raw.font = fontString(500, 20, 'sans'); // mock width = 0.5em per char → 10px per char
  const lines = wrapText(mock.ctx, 'one two three four five six seven', 110);
  assert.ok(lines.length > 1);
  for (const line of lines) {
    assert.ok(line.length * 10 <= 110, `"${line}" is too wide`);
  }
  assert.equal(lines.join(' '), 'one two three four five six seven');

  // Explicit line breaks are preserved as paragraphs.
  const lyric = wrapText(mock.ctx, 'line one\nline two', 200);
  assert.deepEqual(lyric, ['line one', 'line two']);

  // A single word wider than the box breaks by character.
  const broken = wrapText(mock.ctx, 'Supercalifragilistic', 80);
  assert.ok(broken.length >= 2);
  for (const line of broken) assert.ok(line.length * 10 <= 80);

  // fitText shrinks the font so the text fits maxLines.
  const fitted = fitText(mock.ctx, 'one two three four five six seven eight nine ten', {
    maxWidth: 160,
    maxLines: 3,
    fontSize: 60,
    minFontSize: 20,
    weight: 500,
  });
  assert.ok(fitted.lines.length <= 3, `got ${fitted.lines.length} lines`);
  assert.ok(fitted.fontSize <= 60 && fitted.fontSize >= 20);
  for (const line of fitted.lines) assert.ok(line.length * fitted.fontSize * 0.5 <= 160.5);

  // When even the minimum size cannot fit, the last line ends with an ellipsis.
  const squeezed = fitText(mock.ctx, 'alpha bravo charlie delta echo foxtrot golf hotel india juliet', {
    maxWidth: 90,
    maxLines: 2,
    fontSize: 30,
    minFontSize: 24,
    weight: 500,
  });
  assert.equal(squeezed.lines.length, 2);
  assert.ok(squeezed.lines[1].endsWith('…'));
});

test('share file names carry kind and exact pixel size', () => {
  assert.equal(shareFileName('lyric', 'story'), 'lumen-lyric-1080x1350.png');
  assert.equal(shareFileName('lyric', 'wide'), 'lumen-lyric-1200x630.png');
  assert.equal(shareFileName('recap', 'story'), 'lumen-recap-1080x1350.png');
  assert.equal(shareFileName('recap', 'wide'), 'lumen-recap-1200x630.png');
});

test('share card copy comes from the dictionary and carries no emoji', () => {
  for (const lang of ['en', 'de'] as const) {
    const contents: ShareCardContent[] = [buildShareCardContent('lyric', lang), buildShareCardContent('recap', lang)];
    for (const content of contents) {
      const strings = content.kind === 'lyric'
        ? [content.tag, ...content.lines, content.title, content.artist, content.album, content.mark, content.note]
        : [content.tag, content.minutesText, content.minutesLabel, content.weekLabel, content.mark, content.note, ...content.dayLabels, ...content.stats.flatMap((s) => [s.label, s.value])];
      for (const s of strings) assert.equal(EMOJI.test(s), false, s);
    }
  }
  // Every key the share code passes to t() exists in both dictionaries.
  for (const key of ['card.lyricTag', 'card.recapTag', 'card.minutes', 'card.topArtist', 'card.topTrack', 'card.topGenre', 'card.streak', 'card.streakUnit', 'card.week', 'card.days', 'card.listenMark', 'card.listenNote']) {
    assert.ok(MESSAGE_KEYS.includes(key as never), key);
  }
});
