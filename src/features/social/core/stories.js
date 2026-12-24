// Share to stories (feature 72).
// Builds a 1080x1920 story card (SVG, then PNG) with artist and licence, and
// hands it to the iOS share sheet when the browser supports file sharing.
// No image leaves the device unless the user picks a share target.

/** @param {string} text */
export function escapeXml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * @param {string} text
 * @param {number} maxChars
 * @param {number} maxLines
 * @returns {string[]}
 */
export function wrapText(text, maxChars, maxLines) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean);
  /** @type {string[]} */
  const lines = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxChars) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word.length > maxChars ? `${word.slice(0, maxChars - 1)}…` : word;
      if (lines.length === maxLines) break;
    }
  }
  if (current && lines.length < maxLines) lines.push(current);
  if (lines.length === maxLines && words.length > 0) {
    const consumed = lines.join(' ').length;
    if (consumed < String(text).trim().length && !lines[maxLines - 1].endsWith('…')) {
      const last = lines[maxLines - 1];
      lines[maxLines - 1] = `${last.slice(0, Math.max(0, maxChars - 1))}…`;
    }
  }
  return lines;
}

/**
 * Build a story card as an SVG string. Uses the system font stack only.
 * @param {{ track: { title: string, artist: string, licence: string }, displayName?: string }} input
 * @returns {string}
 */
export function buildStorySvg(input) {
  const track = input.track || { title: '', artist: '', licence: '' };
  const titleLines = wrapText(track.title || 'Untitled', 16, 3);
  const artistLines = wrapText(track.artist || 'Unknown artist', 22, 2);
  const licence = String(track.licence || '').trim();
  const font = "-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
  const titleSpans = titleLines
    .map((line, index) => `<text x="96" y="${760 + index * 118}" font-family="${font}" font-size="104" font-weight="700" fill="#f7f8fc">${escapeXml(line)}</text>`)
    .join('');
  const artistSpans = artistLines
    .map((line, index) => `<text x="96" y="${760 + titleLines.length * 118 + 40 + index * 64}" font-family="${font}" font-size="52" font-weight="500" fill="#d9ddf0">${escapeXml(line)}</text>`)
    .join('');
  const licenceY = 1620;
  const licenceText = licence ? `Licence: ${licence}` : 'Licence: see track page';
  const sharedBy = input.displayName ? `Shared by ${input.displayName}` : '';

  return [
    '<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920" viewBox="0 0 1080 1920">',
    '<defs>',
    '<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">',
    '<stop offset="0" stop-color="#171a2b"/>',
    '<stop offset="0.5" stop-color="#1d2140"/>',
    '<stop offset="1" stop-color="#0d1020"/>',
    '</linearGradient>',
    '<radialGradient id="glow" cx="0.8" cy="0.15" r="0.7">',
    '<stop offset="0" stop-color="#6f7bff" stop-opacity="0.55"/>',
    '<stop offset="1" stop-color="#6f7bff" stop-opacity="0"/>',
    '</radialGradient>',
    '</defs>',
    '<rect width="1080" height="1920" fill="url(#bg)"/>',
    '<rect width="1080" height="1920" fill="url(#glow)"/>',
    `<circle cx="860" cy="360" r="210" fill="none" stroke="#ffffff" stroke-opacity="0.14" stroke-width="4"/>`,
    `<circle cx="860" cy="360" r="130" fill="none" stroke="#ffffff" stroke-opacity="0.22" stroke-width="4"/>`,
    `<circle cx="860" cy="360" r="52" fill="#ffffff" fill-opacity="0.16"/>`,
    `<text x="96" y="150" font-family="${font}" font-size="44" font-weight="700" letter-spacing="10" fill="#f7f8fc">LUMEN</text>`,
    `<text x="96" y="560" font-family="${font}" font-size="36" font-weight="600" letter-spacing="6" fill="#9aa3c7">NOW PLAYING</text>`,
    titleSpans,
    artistSpans,
    `<rect x="96" y="${licenceY - 76}" width="888" height="196" rx="44" fill="#ffffff" fill-opacity="0.08" stroke="#ffffff" stroke-opacity="0.18" stroke-width="2"/>`,
    `<text x="144" y="${licenceY - 8}" font-family="${font}" font-size="40" font-weight="600" fill="#f7f8fc">${escapeXml(licenceText)}</text>`,
    `<text x="144" y="${licenceY + 62}" font-family="${font}" font-size="34" fill="#c3c9e4">Free music. No ads. No trackers.</text>`,
    sharedBy
      ? `<text x="96" y="1780" font-family="${font}" font-size="34" fill="#c3c9e4">${escapeXml(sharedBy)}</text>`
      : '',
    `<text x="984" y="1780" text-anchor="end" font-family="${font}" font-size="34" fill="#c3c9e4">Listen free on Lumen</text>`,
    '</svg>',
  ].join('');
}

/**
 * Default link for a story. The shell can route "#/story/track/<id>" to the
 * player.
 * @param {string} trackId
 * @param {string} [origin] e.g. "https://lumen.example/"
 */
export function storyLink(trackId, origin = '') {
  return `${origin}#/story/track/${encodeURIComponent(trackId)}`;
}

/**
 * @param {string} svg
 * @param {{ width?: number, height?: number, canvasFactory?: () => any }} [options]
 * @returns {Promise<Blob | null>} null when canvas or image loading is not available.
 */
export async function renderStoryPng(svg, options = {}) {
  const width = options.width || 1080;
  const height = options.height || 1920;
  if (typeof Blob !== 'function' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return null;
  /** @type {any} */
  let canvas;
  if (options.canvasFactory) {
    canvas = options.canvasFactory();
  } else if (typeof document !== 'undefined') {
    canvas = document.createElement('canvas');
  } else {
    return null;
  }
  const ImageCtor = /** @type {any} */ (globalThis).Image;
  if (typeof ImageCtor !== 'function') return null;
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const image = new ImageCtor();
    image.decoding = 'sync';
    await new Promise((resolve, reject) => {
      image.onload = () => resolve(undefined);
      image.onerror = () => reject(new Error('image-failed'));
      image.src = url;
    });
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(image, 0, 0, width, height);
    /** @type {Blob | null} */
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    return blob;
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Share the story card. Fallback chain:
 * 1. share sheet with the PNG file (iPhone: "Save Image", Messages, ...)
 * 2. share sheet with text and link
 * 3. copy text and link to the clipboard
 * @param {{ svg?: string, title: string, text: string, url: string, nav?: any, canvasFactory?: () => any }} input
 * @returns {Promise<{ method: 'files' | 'share' | 'copy' | 'cancelled' | 'none' }>}
 */
export async function shareStory(input) {
  const nav = input.nav || /** @type {any} */ (globalThis.navigator);
  const payload = { title: input.title, text: input.text, url: input.url };
  if (nav && typeof nav.share === 'function') {
    try {
      if (input.svg && typeof nav.canShare === 'function' && typeof File === 'function') {
        const png = await renderStoryPng(input.svg, { canvasFactory: input.canvasFactory });
        if (png) {
          const file = new File([png], 'lumen-story.png', { type: 'image/png' });
          if (nav.canShare({ files: [file] })) {
            await nav.share({ files: [file], title: payload.title, text: payload.text });
            return { method: 'files' };
          }
        }
      }
      await nav.share(payload);
      return { method: 'share' };
    } catch (error) {
      const err = /** @type {any} */ (error);
      if (err && (err.name === 'AbortError' || /cancel/i.test(String(err.message)))) {
        return { method: 'cancelled' };
      }
      // Fall through to the clipboard when the share sheet fails.
    }
  }
  if (nav && nav.clipboard && typeof nav.clipboard.writeText === 'function') {
    try {
      await nav.clipboard.writeText(`${input.text} ${input.url}`.trim());
      return { method: 'copy' };
    } catch {
      return { method: 'none' };
    }
  }
  return { method: 'none' };
}
