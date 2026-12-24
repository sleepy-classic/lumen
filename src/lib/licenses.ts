import type { License } from './types';

/* Licence parsing for Internet Archive items. Only Creative Commons and public
   domain licences are accepted. Anything else returns null and is never played. */
const RULES: Array<[RegExp, (v: string) => [string, string]]> = [
  [/licenses\/by-nc-nd\/(\d\.\d)/, (v) => [`CC BY-NC-ND ${v}`, `Creative Commons Attribution-NonCommercial-NoDerivatives ${v}`]],
  [/licenses\/by-nc-sa\/(\d\.\d)/, (v) => [`CC BY-NC-SA ${v}`, `Creative Commons Attribution-NonCommercial-ShareAlike ${v}`]],
  [/licenses\/by-nc\/(\d\.\d)/, (v) => [`CC BY-NC ${v}`, `Creative Commons Attribution-NonCommercial ${v}`]],
  [/licenses\/by-nd\/(\d\.\d)/, (v) => [`CC BY-ND ${v}`, `Creative Commons Attribution-NoDerivatives ${v}`]],
  [/licenses\/by-sa\/(\d\.\d)/, (v) => [`CC BY-SA ${v}`, `Creative Commons Attribution-ShareAlike ${v}`]],
  [/licenses\/by\/(\d\.\d)/, (v) => [`CC BY ${v}`, `Creative Commons Attribution ${v}`]],
  [/publicdomain\/zero\/1\.0/, () => ['CC0 1.0', 'Creative Commons Zero 1.0 (public domain dedication)']],
  [/publicdomain\/mark\/1\.0/, () => ['Public Domain Mark 1.0', 'Public Domain Mark 1.0']],
];

export function parseLicense(url: string | undefined | null): License | null {
  if (!url) return null;
  let clean = String(url).trim().replace(/^http:\/\//, 'https://');
  if (!/^https:\/\/(www\.)?creativecommons\.org\//.test(clean)) return null;
  clean = clean.replace('https://www.creativecommons.org/', 'https://creativecommons.org/');
  for (const [re, make] of RULES) {
    const m = clean.match(re);
    if (m) {
      const [code, name] = make(m[1]);
      const url2 = clean.split('?')[0];
      return { code, name, url: url2.endsWith('/') ? url2 : url2 + '/' };
    }
  }
  return null;
}

/** True for licences that allow free sharing and remixing without NC/ND limits. */
export function isOpenLicense(code: string): boolean {
  return code.startsWith('CC0') || code.startsWith('Public Domain') || /^CC BY( \d|$)/.test(code) || code.startsWith('CC BY-SA');
}
