/* Optional dev helper for minimal containers without root.
   Downloads the Ubuntu 24.04 libraries and fonts that Playwright's Chromium
   needs, extracts them into ~/.local/pwlibs (no root, nothing touches /usr),
   and prints the environment needed to run the browser. */
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';

const HOME = os.homedir();
const ROOT = path.join(HOME, '.local', 'pwlibs');
const EXTRACT = path.join(ROOT, 'root');
const DEBS = path.join(ROOT, 'debs');
const LISTS = path.join(ROOT, 'lists');

if (existsSync(path.join(ROOT, 'ready')) && !process.argv.includes('--force')) {
  console.log('pwlibs already installed at', EXTRACT);
  process.exit(0);
}

const SEEDS = [
  'libx11-6', 'libxcomposite1', 'libxdamage1', 'libxext6', 'libxfixes3', 'libxrandr2', 'libxcb1',
  'libasound2t64', 'libatk1.0-0t64', 'libatk-bridge2.0-0t64', 'libatspi2.0-0t64', 'libdbus-1-3',
  'libgbm1', 'libglib2.0-0t64', 'libnspr4', 'libnss3', 'libxkbcommon0', 'libcairo2', 'libpango-1.0-0',
  'libcups2t64', 'libdrm2', 'libxshmfence1', 'libegl1', 'libgl1', 'libfontconfig1', 'libfreetype6',
  'fontconfig', 'fonts-dejavu-core', 'fonts-liberation', 'fonts-unifont', 'fonts-inter',
];

/* Packages whose libraries already exist in the base image. */
const SKIP = new Set([
  'libc6', 'libgcc-s1', 'libstdc++6', 'zlib1g', 'libexpat1', 'liblzma5', 'libbz2-1.0', 'libffi8',
  'libpcre2-8-0', 'libselinux1', 'libsystemd0', 'libgcrypt20', 'libzstd1', 'libbrotli1', 'libcap2',
  'libmount1', 'libblkid1', 'libssl3t64', 'libxml2', 'libuuid1', 'libudev1', 'libmd0', 'libbsd0',
  'libgmp10', 'libgnutls30t64', 'libnettle8t64', 'libtasn1-6', 'libp11-kit0', 'libkrb5-3',
  'libk5crypto3', 'libkrb5support0', 'libkeyutils1', 'libcom-err2', 'libldap2', 'libsasl2-2',
  'libcrypt1', 'libgssapi-krb5-2', 'libidn2-0', 'libunistring5', 'libhogweed6t64', 'libgnutls30',
  'libbrotli-dev', 'debconf', 'dpkg', 'libc-bin', 'base-files', 'base-passwd', 'mime-support',
  'tzdata', 'sensible-utils', 'ucf', 'adduser', 'passwd', 'login', 'libpam0g', 'libpam-modules',
  'libselinux1-dev', 'libsemanage2', 'libsepol2', 'libaudit1', 'libcap-ng0', 'libacl1', 'libattr1',
  'libpam-modules-bin', 'libcryptsetup12', 'libdbus-1-3', 'libapparmor1', 'libkmod2', 'libudev1',
  'libacl1', 'libattr1', 'libbz2-1.0', 'libdevmapper1.02.1', 'liblz4-1', 'libzstd1', 'libgcrypt20',
  'libgpg-error0', 'libcap2-bin', 'libpcre2-8-0', 'liblzma5', 'libgcc-s1', 'libstdc++6', 'libc6',
  'libmount1', 'libblkid1', 'libsmartcols1', 'libfdisk1', 'libuuid1', 'libsystemd-shared',
].map((x) => x.replace('libhogweed6t64', 'libhogweed6t64')));

const MIRRORS = ['https://archive.ubuntu.com/ubuntu', 'https://security.ubuntu.com/ubuntu'];

async function fetchBuf(url) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url);
      if (res.ok) return Buffer.from(await res.arrayBuffer());
      if (res.status === 404) return null;
    } catch {
      /* retry */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  return null;
}

function parsePackages(text) {
  const map = new Map();
  for (const stanza of text.split(/\n\n+/)) {
    if (!stanza.includes('Package:')) continue;
    const get = (name) => {
      const m = new RegExp(`^${name}: (.*)$`, 'm').exec(stanza);
      return m ? m[1].trim() : '';
    };
    const name = get('Package');
    if (!name) continue;
    map.set(name, {
      name,
      filename: get('Filename'),
      depends: [get('Pre-Depends'), get('Depends')].filter(Boolean).join(', '),
    });
  }
  return map;
}

await mkdir(LISTS, { recursive: true });
await mkdir(DEBS, { recursive: true });
await mkdir(EXTRACT, { recursive: true });

const packages = new Map();
async function loadList(component, suite, require = false) {
  const url = `${MIRRORS[0]}/dists/${suite}/${component}/binary-amd64/Packages.xz`;
  const buf = await fetchBuf(url);
  if (!buf) return 0;
  const file = path.join(LISTS, `${suite}-${component}.xz`);
  await writeFile(file, buf);
  const text = execFileSync('xz', ['-dc', file], { maxBuffer: 256 * 1024 * 1024 }).toString('utf8');
  const parsed = parsePackages(text);
  for (const [k, v] of parsed) packages.set(k, v);
  return parsed.size;
}

let loaded = 0;
for (const component of ['main', 'universe']) {
  for (const suite of ['noble', 'noble-updates']) {
    const n = await loadList(component, suite);
    loaded += n;
    if (component === 'main' && suite === 'noble' && n === 0) throw new Error('could not download Ubuntu package list');
    if (component === 'universe' && suite === 'noble' && n === 0) break;
  }
  if (SEEDS.every((s) => packages.has(s))) break;
}
console.log(`package index: ${packages.size} packages (${loaded} rows loaded)`);

function depNames(depends) {
  const out = [];
  for (const group of depends.split(',')) {
    const alts = group.split('|').map((a) => a.trim().replace(/\(.*?\)/g, '').replace(/:any$|:native$/, '').trim()).filter(Boolean);
    if (!alts.length) continue;
    const pick = alts.find((a) => packages.has(a) && !SKIP.has(a));
    if (pick) out.push(pick);
  }
  return out;
}

const wanted = new Set();
const queue = [];
for (const s of SEEDS) {
  if (packages.has(s)) queue.push(s);
  else console.log('missing seed in index:', s);
}
while (queue.length) {
  const name = queue.shift();
  if (wanted.has(name)) continue;
  wanted.add(name);
  const pkg = packages.get(name);
  for (const dep of depNames(pkg.depends)) if (!wanted.has(dep)) queue.push(dep);
}
console.log(`resolved ${wanted.size} packages`);

let fetched = 0;
let bytes = 0;
for (const name of [...wanted].sort()) {
  const pkg = packages.get(name);
  const debName = path.basename(pkg.filename);
  const debPath = path.join(DEBS, debName);
  if (!existsSync(debPath)) {
    let buf = null;
    for (const mirror of MIRRORS) {
      buf = await fetchBuf(`${mirror}/${pkg.filename}`);
      if (buf) break;
    }
    if (!buf) {
      console.log('  ! download failed:', name, pkg.filename);
      continue;
    }
    await writeFile(debPath, buf);
    fetched++;
    bytes += buf.length;
  }
  try {
    execFileSync('dpkg-deb', ['-x', debPath, EXTRACT], { stdio: 'ignore' });
  } catch (e) {
    console.log('  ! extract failed:', name, String(e.message || e).slice(0, 120));
  }
}
console.log(`downloaded ${fetched} debs (${(bytes / 1024 / 1024).toFixed(1)} MB), extracted to ${EXTRACT}`);

const libDir = path.join(EXTRACT, 'usr', 'lib', 'x86_64-linux-gnu');
const fontDir = path.join(EXTRACT, 'usr', 'share', 'fonts');
const fontsConf = path.join(ROOT, 'fonts.conf');
await writeFile(
  fontsConf,
  `<?xml version="1.0"?>
<!DOCTYPE fontconfig SYSTEM "urn:fontconfig:fonts.dtd">
<fontconfig>
  <dir>${fontDir}</dir>
  <cachedir>/tmp/pw-fontcache</cachedir>
  <alias binding="same"><family>sans-serif</family><prefer><family>Inter</family></prefer></alias>
  <alias binding="same"><family>system-ui</family><prefer><family>Inter</family></prefer></alias>
</fontconfig>
`,
);
await writeFile(
  path.join(ROOT, 'env.sh'),
  `export LD_LIBRARY_PATH="${libDir}${process.env.LD_LIBRARY_PATH ? ':' + process.env.LD_LIBRARY_PATH : ''}"\nexport FONTCONFIG_FILE="${fontsConf}"\n`,
);
await writeFile(path.join(ROOT, 'ready'), createHash('sha1').update(String(Date.now())).digest('hex'));
console.log('done. env file:', path.join(ROOT, 'env.sh'));
