/**
 * Licence parsing and allow-list.
 * Lumen allows Creative Commons licences and public-domain dedications only.
 * Anything else returns null and the item is dropped.
 */
import type { LicenseInfo, LicenseKind } from './types.ts';

const CC_HOST = /(^|\.)creativecommons\.org$/i;

const STANDARD_KINDS: Record<string, LicenseKind> = {
  by: 'cc-by',
  'by-sa': 'cc-by-sa',
  'by-nd': 'cc-by-nd',
  'by-nc': 'cc-by-nc',
  'by-nc-sa': 'cc-by-nc-sa',
  'by-nc-nd': 'cc-by-nc-nd',
  // Legacy code order used on some old archive items: /licenses/by-nd-nc/1.0/
  'by-nd-nc': 'cc-by-nc-nd',
  'by-sa-nc': 'cc-by-nc-sa',
};

const VERSION_RE = /^\d+(\.\d+)?$/;
const JURISDICTION_RE = /^[a-z]{2,3}$/;

function ccName(kind: LicenseKind, version: string | null, jurisdiction: string): string {
  const base: Record<Exclude<LicenseKind, 'cc0' | 'pd-mark' | 'pd' | 'cc-other'>, string> = {
    'cc-by': 'CC BY',
    'cc-by-sa': 'CC BY-SA',
    'cc-by-nd': 'CC BY-ND',
    'cc-by-nc': 'CC BY-NC',
    'cc-by-nc-sa': 'CC BY-NC-SA',
    'cc-by-nc-nd': 'CC BY-NC-ND',
  };
  if (kind === 'cc0' || kind === 'pd-mark' || kind === 'pd' || kind === 'cc-other') return '';
  const parts = [base[kind]];
  if (version) parts.push(version);
  const name = parts.join(' ');
  return jurisdiction ? `${name} ${jurisdiction.toUpperCase()}` : name;
}

/**
 * Parse a licence URL from archive metadata.
 * Returns null when the URL is missing, not on creativecommons.org, or not a licence path.
 */
export function parseLicenseUrl(raw: unknown): LicenseInfo | null {
  let value: unknown = raw;
  if (Array.isArray(value)) {
    for (const entry of value) {
      const parsed = parseLicenseUrl(entry);
      if (parsed) return parsed;
    }
    return null;
  }
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (text === '' || text.length > 500) return null;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  if (!CC_HOST.test(url.hostname)) return null;

  const segments = url.pathname
    .toLowerCase()
    .split('/')
    .map((s) => s.trim())
    .filter((s) => s !== '');

  if (segments[0] === 'publicdomain') {
    const sub = segments[1] ?? '';
    if (sub === 'zero') {
      const version = segments[2] && VERSION_RE.test(segments[2]) ? segments[2] : null;
      return {
        id: version ? `cc0-${version}` : 'cc0',
        kind: 'cc0',
        name: version ? `CC0 ${version}` : 'CC0',
        url: version ? `https://creativecommons.org/publicdomain/zero/${version}/` : 'https://creativecommons.org/publicdomain/zero/1.0/',
        isPublicDomain: true,
        allowsCommercial: true,
        allowsDerivatives: true,
        requiresAttribution: false,
      };
    }
    if (sub === 'mark') {
      const version = segments[2] && VERSION_RE.test(segments[2]) ? segments[2] : null;
      return {
        id: version ? `pd-mark-${version}` : 'pd-mark',
        kind: 'pd-mark',
        name: version ? `Public Domain Mark ${version}` : 'Public Domain Mark',
        url: version ? `https://creativecommons.org/publicdomain/mark/${version}/` : 'https://creativecommons.org/publicdomain/mark/1.0/',
        isPublicDomain: true,
        allowsCommercial: true,
        allowsDerivatives: true,
        requiresAttribution: false,
      };
    }
    // Old /publicdomain/ path or /publicdomain/certification/1.0/
    if (sub === '' || sub === 'certification') {
      return {
        id: 'pd',
        kind: 'pd',
        name: 'Public Domain',
        url: 'https://creativecommons.org/licenses/publicdomain/',
        isPublicDomain: true,
        allowsCommercial: true,
        allowsDerivatives: true,
        requiresAttribution: false,
      };
    }
    return null;
  }

  if (segments[0] !== 'licenses' && segments[0] !== 'license') return null;
  const code = segments[1] ?? '';
  if (code === '') return null;

  if (code === 'publicdomain') {
    return {
      id: 'pd',
      kind: 'pd',
      name: 'Public Domain',
      url: 'https://creativecommons.org/licenses/publicdomain/',
      isPublicDomain: true,
      allowsCommercial: true,
      allowsDerivatives: true,
      requiresAttribution: false,
    };
  }

  let version: string | null = null;
  let jurisdiction = '';
  for (let i = 2; i < segments.length; i += 1) {
    const seg = segments[i];
    if (version === null && VERSION_RE.test(seg)) {
      version = seg;
    } else if (version !== null && jurisdiction === '' && JURISDICTION_RE.test(seg)) {
      jurisdiction = seg;
    }
  }

  const kind = STANDARD_KINDS[code];
  const suffix = [version, jurisdiction].filter((s) => s !== '').join('-');
  const canonical = `https://creativecommons.org/licenses/${code}/${version ? `${version}/` : ''}${jurisdiction ? `${jurisdiction}/` : ''}`;

  if (!kind) {
    // Other Creative Commons licences (for example Sampling+). Still CC, still allowed.
    const upper = code.toUpperCase();
    const nameParts = [`CC ${upper}`];
    if (version) nameParts.push(version);
    if (jurisdiction) nameParts.push(jurisdiction.toUpperCase());
    return {
      id: `cc-${code}${suffix ? `-${suffix}` : ''}`,
      kind: 'cc-other',
      name: nameParts.join(' '),
      url: canonical,
      isPublicDomain: false,
      allowsCommercial: !code.includes('nc'),
      allowsDerivatives: true,
      requiresAttribution: true,
    };
  }

  return {
    id: `${kind}${suffix ? `-${suffix}` : ''}`,
    kind,
    name: ccName(kind, version, jurisdiction),
    url: canonical,
    isPublicDomain: false,
    allowsCommercial: !kind.includes('nc'),
    allowsDerivatives: !kind.includes('nd'),
    requiresAttribution: true,
  };
}

/** True when the licence URL is an allowed CC or public-domain licence. */
export function isAllowedLicense(raw: unknown): boolean {
  return parseLicenseUrl(raw) !== null;
}

/** Short licence name for a filter (used in tests and labels). */
export function licenseKindLabel(kind: LicenseKind): string {
  switch (kind) {
    case 'cc0':
      return 'CC0';
    case 'pd-mark':
      return 'Public Domain Mark';
    case 'pd':
      return 'Public Domain';
    case 'cc-other':
      return 'Creative Commons';
    default:
      return kind.replace('cc-', 'CC ').replace(/-/g, ' ').toUpperCase();
  }
}

/** True when a licence allows reuse with attribution only (BY / BY-SA) or is public domain. */
export function isReuseFriendly(info: LicenseInfo): boolean {
  return info.isPublicDomain || info.kind === 'cc-by' || info.kind === 'cc-by-sa';
}
