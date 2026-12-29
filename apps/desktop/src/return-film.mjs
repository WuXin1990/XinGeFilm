// @ts-check
/**
 * 回传成片到心哥导演台 (the return half of the 心哥 bridge): the pure pieces — which rendered file to
 * send, the one-time request 心哥导演台 checks, and the xingedirector:// link that wakes it. main.mjs
 * does the disk and dialog work; nothing here reads Electron or the filesystem, so node --test can use it.
 *
 * The agreement with 心哥导演台: the link names the project folder and a fresh token; the project's
 * exchange/return-request.json carries the same token, the rendered file's path relative to the project
 * root, its SHA-256 and size, and the title. 心哥导演台 only takes the film when all of that checks out.
 */

export const RETURN_PROTOCOL = 'xingedirector';

/** The rendered films a return may send, by extension (lowercase, with the dot). */
export const RETURN_EXTENSIONS = ['.mp4', '.mov', '.webm'];

/**
 * Whether a project-relative path names a rendered film a return may send: a video file at the project
 * root or under exports/, never a source asset under assets/ and never a cache or partial copy.
 * @param {unknown} rel @returns {boolean}
 */
export function isReturnFilmPath(rel) {
  if (typeof rel !== 'string' || !rel || rel.includes('\\')) return false;
  const parts = rel.split('/');
  if (parts.some((part) => !part || part === '.' || part === '..')) return false;
  if (parts[0] === 'assets' || parts[0].startsWith('.')) return false;
  if (parts.length > 1 && parts[0] !== 'exports') return false;
  const name = parts[parts.length - 1].toLowerCase();
  return RETURN_EXTENSIONS.some((ext) => name.endsWith(ext)) && !/-p[0-9a-f]{8}(?:-fine)?(?:-srgb)?\.mp4$/.test(name);
}

/**
 * The rendered film to return: the most recently modified candidate, or null when there is none.
 * @param {ReadonlyArray<{ rel: string, mtimeMs: number, size: number }>} entries
 * @returns {{ rel: string, mtimeMs: number, size: number } | null}
 */
export function pickLatestReturnFilm(entries) {
  let best = null;
  for (const entry of entries ?? []) {
    if (!entry || !isReturnFilmPath(entry.rel) || !(entry.size > 0) || !Number.isFinite(entry.mtimeMs)) continue;
    if (!best || entry.mtimeMs > best.mtimeMs) best = entry;
  }
  return best;
}

/**
 * The one-time return request written to exchange/return-request.json.
 * @param {{ token: string, createdAt: string, file: string, sha256: string, byteSize: number, title: string }} fields
 */
export function buildReturnRequest({ token, createdAt, file, sha256, byteSize, title }) {
  return {
    format: 'xinge-bridge-return',
    version: 1,
    token,
    createdAt,
    source: '心哥成片台',
    file,
    sha256,
    byteSize,
    title,
  };
}

/** The link that wakes 心哥导演台 on a return: the project folder and the request's token. */
export function buildReturnLink(project, token) {
  return `${RETURN_PROTOCOL}://return?project=${encodeURIComponent(project)}&token=${encodeURIComponent(token)}`;
}

/** The File menu item's words, in each of Studio's languages (menu.mjs speaks them; main.mjs inserts it). */
export const RETURN_FILM_WORDS = {
  en: 'Return Film to XinGe Director',
  'zh-CN': '回传成片到导演台',
  ja: '完成した映像を XinGe Director へ戻す',
  ko: '완성 영상을 XinGe Director로 보내기',
  es: 'Devolver la película a XinGe Director',
};
