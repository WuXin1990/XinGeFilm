/**
 * 心哥成片台 folder-version auto-update: the pure rules (no Electron, no fs), shared by the
 * in-app checker (xinge-update.mjs), the standalone updater (xinge-update-apply.mjs, copied
 * outside the app folder to run) and the tests.
 *
 * Trust boundary: only formal (non-draft, non-prerelease) Releases of WuXin1990/XinGeFilm,
 * a strict vX.Y.Z tag newer than the running version, and exactly the two assets named for
 * that version, downloaded from that release's own github.com download URL, SHA-256 checked
 * before anything is unpacked. Never the upstream OpenFilm feed, never electron-updater.
 */

export const XINGE_REPO = 'WuXin1990/XinGeFilm';
export const XINGE_RELEASES_API = `https://api.github.com/repos/${XINGE_REPO}/releases?per_page=30`;
export const XINGE_EXE = '心哥成片台.exe';
/** Top-level folder beside the exe that holds everything of the person's: never touched. */
export const XINGE_DATA_DIR = 'data';

const VERSION = /^\d+\.\d+\.\d+$/;

/** A strict X.Y.Z version as [x, y, z], or null. Prerelease/build suffixes are not versions here. */
export function parseVersion(value) {
  if (typeof value !== 'string' || !VERSION.test(value)) return null;
  return value.split('.').map(Number);
}

/** -1 / 0 / 1, or null when either side is not a strict X.Y.Z. */
export function compareVersions(a, b) {
  const left = parseVersion(a);
  const right = parseVersion(b);
  if (!left || !right) return null;
  for (let i = 0; i < 3; i += 1) {
    if (left[i] !== right[i]) return left[i] < right[i] ? -1 : 1;
  }
  return 0;
}

export const isNewerVersion = (candidate, current) => compareVersions(candidate, current) === 1;

/**
 * The release asset names for a version: the folder-version zip and its checksum.
 * ASCII on purpose: GitHub strips non-ASCII characters from Release asset names
 * on upload, so a Chinese zip name would never match the client.
 */
export function assetNames(version) {
  const zip = `XinGeFilm-windows-v${version}.zip`;
  return { zip, sha256: `${zip}.sha256` };
}

/** The one download URL an asset of this release may have. */
export function expectedDownloadUrl(version, name) {
  return `https://github.com/${XINGE_REPO}/releases/download/v${version}/${name}`;
}

function isExpectedDownloadUrl(url, version, name) {
  if (typeof url !== 'string') return false;
  let parsed;
  try { parsed = new URL(url); } catch { return false; }
  if (parsed.protocol !== 'https:' || parsed.hostname !== 'github.com' || parsed.search || parsed.hash) return false;
  let pathname;
  try { pathname = decodeURIComponent(parsed.pathname); } catch { return false; }
  return pathname === `/${XINGE_REPO}/releases/download/v${version}/${name}`;
}

export function expectedReleaseUrl(version) {
  return `https://github.com/${XINGE_REPO}/releases/tag/v${version}`;
}

/**
 * One GitHub Release object (API shape) as an update candidate for `currentVersion`, or null:
 * formal release only, strict vX.Y.Z tag, strictly newer, both assets present under their exact
 * names with this release's own download URLs and a plausible size.
 */
export function releaseCandidate(release, currentVersion) {
  if (!release || typeof release !== 'object') return null;
  if (release.draft || release.prerelease) return null;
  const tag = typeof release.tag_name === 'string' ? release.tag_name : '';
  const version = tag.startsWith('v') ? tag.slice(1) : '';
  if (!parseVersion(version) || tag !== `v${version}`) return null;
  if (!isNewerVersion(version, currentVersion)) return null;
  if (!Array.isArray(release.assets)) return null;
  const names = assetNames(version);
  const find = (name) => release.assets.find((asset) => asset?.name === name) ?? null;
  const zip = find(names.zip);
  const sha256 = find(names.sha256);
  if (!zip || !sha256) return null;
  if (!isExpectedDownloadUrl(zip.browser_download_url, version, names.zip)) return null;
  if (!isExpectedDownloadUrl(sha256.browser_download_url, version, names.sha256)) return null;
  const size = Number(zip.size);
  if (!Number.isSafeInteger(size) || size <= 0) return null;
  return {
    version,
    tag,
    notes: typeof release.body === 'string' ? release.body : '',
    publishedAt: typeof release.published_at === 'string' ? release.published_at : null,
    releaseUrl: expectedReleaseUrl(version),
    zip: { name: names.zip, url: zip.browser_download_url, size },
    sha256: { name: names.sha256, url: sha256.browser_download_url, size: Number(sha256.size) || null },
  };
}

/** The newest valid candidate in a releases list, or null when there is nothing to update to. */
export function selectRelease(releases, currentVersion) {
  if (!Array.isArray(releases)) return null;
  let best = null;
  for (const release of releases) {
    const candidate = releaseCandidate(release, currentVersion);
    if (candidate && (!best || compareVersions(candidate.version, best.version) === 1)) best = candidate;
  }
  return best;
}

/**
 * The SHA-256 a `.sha256` file states for `zipName` (`<hex>  <name>`, the sha256sum shape the
 * workflow writes), or null when it does not state exactly that file's hash.
 */
export function parseSha256File(text, zipName) {
  if (typeof text !== 'string') return null;
  for (const line of text.split(/\r?\n/)) {
    const match = line.trim().match(/^([0-9a-fA-F]{64})[ \t]+\*?(.+)$/);
    if (match && match[2].trim() === zipName) return match[1].toLowerCase();
  }
  return null;
}

/**
 * Whether one zip entry may be unpacked into the staging folder: a relative path, no drive,
 * no `..`, no backslash tricks, and never into `data/` (a release zip holds program files only,
 * the exe at its root). Directory entries (trailing `/`) are fine.
 */
export function isSafeZipEntry(entry) {
  if (typeof entry !== 'string' || !entry || entry.includes('\0')) return false;
  const name = entry.replace(/\/+$/, '');
  if (!name || name.startsWith('/') || name.startsWith('\\') || /^[a-zA-Z]:/.test(name)) return false;
  if (name.includes('\\')) return false;
  const parts = name.split('/');
  if (parts.some((part) => !part || part === '.' || part === '..')) return false;
  if (parts[0].toLowerCase() === XINGE_DATA_DIR) return false;
  return true;
}

/** Every unsafe entry in a zip listing (empty when the zip may be unpacked). */
export function unsafeZipEntries(entries) {
  return (Array.isArray(entries) ? entries : []).filter((entry) => !isSafeZipEntry(entry));
}

/**
 * Program entries an Electron folder build ships at its root. During an update these are
 * replaced/removed even when the new build no longer ships one; anything else at the root
 * (the person's own files) and `data/` are left exactly as they are.
 */
export const KNOWN_PROGRAM_ENTRIES = Object.freeze([
  XINGE_EXE,
  'resources',
  'locales',
  'chrome_100_percent.pak',
  'chrome_200_percent.pak',
  'resources.pak',
  'icudtl.dat',
  'snapshot_blob.bin',
  'v8_context_snapshot.bin',
  'd3dcompiler_47.dll',
  'ffmpeg.dll',
  'libEGL.dll',
  'libGLESv2.dll',
  'vk_swiftshader.dll',
  'vulkan-1.dll',
  'LICENSE.electron.txt',
  'LICENSES.chromium.html',
]);

/**
 * What replacing the program files means, as names only: `replace` (in the new build, so the
 * old one is backed up and the new one put in its place) and `remove` (a known program entry
 * the new build dropped: backed up, not put back). `data/` is in neither, ever, and unknown
 * root entries are untouched.
 */
export function planReplacement(oldEntries, newEntries) {
  const lower = (name) => String(name).toLowerCase();
  const oldByLower = new Map((oldEntries ?? []).map((name) => [lower(name), name]));
  const known = new Set(KNOWN_PROGRAM_ENTRIES.map(lower));
  const replace = [];
  const seen = new Set();
  for (const name of newEntries ?? []) {
    if (lower(name) === XINGE_DATA_DIR) throw new Error('the update package contains a data/ folder');
    if (seen.has(lower(name))) continue;
    seen.add(lower(name));
    replace.push(name);
  }
  const remove = [];
  for (const [key, name] of oldByLower) {
    if (key === XINGE_DATA_DIR || seen.has(key) || !known.has(key)) continue;
    remove.push(name);
  }
  return { replace, remove };
}
