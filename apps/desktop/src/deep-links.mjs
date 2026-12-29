/**
 * `openfilm://` links: a page on openfilm.dev (its community's "Open in OpenFilm") opens the app on what it names.
 * Only what is known is taken, strictly: `openfilm://community/<owner>/<name>` (a film, a workbench, a skill, a
 * connector of the community, by its maker and name: the Community opens a skill's page by that uid, else the film's,
 * library/PluginsPane); anything else is let go, since any web page can send any link.
 *
 * A link comes as the app opens (Windows: in its arguments; macOS: `open-url` before it is ready) or while it runs
 * (Windows: a second instance's arguments; macOS: `open-url`). It waits until the window's page takes it (`take`), and
 * one that comes while the page is up is sent to it (`desktop:open-link`).
 */

export const PROTOCOL = 'openfilm';

/**
 * `xingefilm://` links: 心哥导演台 (the director app) asks this app to open a project it just exported for
 * finishing: `xingefilm://open?project=<absolute folder>&token=<uuid>`. The link alone proves nothing — any web
 * page can send one — so the main process only opens the folder when the project's own
 * `exchange/open-request.json` carries the same token, fresh (see main.mjs). This module only parses, strictly.
 */
export const BRIDGE_PROTOCOL = 'xingefilm';

/**
 * The scheme an app of this repository takes (flavor.mjs): `openfilm` for the installed OpenFilm alone, so openfilm.dev's
 * links always open it; every other its own, from its bundle id, so running one never takes those links from it:
 * OpenFilm Dev `openfilm-dev`, a lane's `openfilm-dev-<lane>`, OpenFilm Preview `openfilm-preview`. The bench takes none.
 * @param {string} flavor @param {string} bundleId @returns {string | null}
 */
export function schemeOf(flavor, bundleId) {
  if (flavor === 'release') return PROTOCOL;
  if (flavor === 'bench') return null;
  const rest = bundleId.startsWith('dev.openfilm.desktop.') ? bundleId.slice('dev.openfilm.desktop.'.length) : '';
  return /^[a-z][a-z0-9.-]*$/.test(rest) ? `${PROTOCOL}-${rest.replace(/\./g, '-')}` : null;
}

/**
 * The bridge scheme an app of this repository takes, beside schemeOf's: `xingefilm` for the installed
 * 心哥成片台 alone, so 心哥导演台's links always open it; preview `xingefilm-preview`, dev `xingefilm-dev`,
 * a lane's `xingefilm-dev-<lane>` (from its bundle id, as schemeOf). The bench takes none.
 * @param {string} flavor @param {string} bundleId @returns {string | null}
 */
export function bridgeSchemeOf(flavor, bundleId) {
  if (flavor === 'release') return BRIDGE_PROTOCOL;
  if (flavor === 'bench') return null;
  const rest = bundleId.startsWith('dev.openfilm.desktop.') ? bundleId.slice('dev.openfilm.desktop.'.length) : '';
  return /^[a-z][a-z0-9.-]*$/.test(rest) ? `${BRIDGE_PROTOCOL}-${rest.replace(/\./g, '-')}` : null;
}

/** @typedef {{ kind: 'community', uid: string }} AppLink */
/** @typedef {{ kind: 'bridge-open', project: string, token: string }} BridgeLink */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/* an absolute folder: a Windows drive (`C:\…` or `C:/…`, a UNC `\\…` share) or a POSIX `/…` */
const ABSOLUTE = /^(?:[A-Za-z]:[\\/]|\\\\|\/)/;

/**
 * What a bridge link names, or null when it is not one the app takes (`scheme`: the app's, bridgeSchemeOf):
 * exactly `xingefilm://open?project=<absolute folder>&token=<uuid>`, nothing else. The project path may be
 * long (a deep folder on Windows), so the length bound is generous; the token check in the project itself
 * (main.mjs) is what authorizes opening it.
 * @param {unknown} url @param {string | null} [scheme] @returns {BridgeLink | null}
 */
export function parseBridgeLink(url, scheme = BRIDGE_PROTOCOL) {
  if (!scheme || typeof url !== 'string' || url.length > 2000) return null;
  let at;
  try { at = new URL(url); } catch { return null; }
  if (at.protocol !== `${scheme}:` || at.hostname !== 'open' || (at.pathname !== '' && at.pathname !== '/')) return null;
  const project = at.searchParams.get('project');
  const token = at.searchParams.get('token');
  if (!project || project.length > 1000 || !ABSOLUTE.test(project) || /[\u0000-\u001f]/.test(project)) return null;
  if (!token || !UUID.test(token)) return null;
  return { kind: 'bridge-open', project, token: token.toLowerCase() };
}

const PART = /^[A-Za-z0-9][\w.-]{0,63}$/;

/**
 * What a link names, or null when it is not one the app takes (`scheme`: the app's, schemeOf).
 * @param {unknown} url @param {string | null} [scheme] @returns {AppLink | null}
 */
export function parseLink(url, scheme = PROTOCOL) {
  if (!scheme || typeof url !== 'string' || url.length > 300) return null;
  let at;
  try { at = new URL(url); } catch { return null; }
  if (at.protocol !== `${scheme}:`) return null;
  /* openfilm://community/<owner>/<name>: the host is "community", the path the uid */
  const parts = at.pathname.split('/').filter(Boolean).map((p) => { try { return decodeURIComponent(p); } catch { return ''; } });
  if (at.hostname === 'community' && parts.length === 2 && parts.every((p) => PART.test(p))) return { kind: 'community', uid: `${parts[0]}/${parts[1]}` };
  return null;
}

/** The first link of the app's scheme among a process's arguments, or null. @param {readonly string[]} argv @param {string | null} [scheme] */
export const linkFromArgv = (argv, scheme = PROTOCOL) => {
  if (!scheme) return null;
  const prefix = `${scheme.toLowerCase()}://`;
  return argv.find((a) => typeof a === 'string' && a.toLowerCase().startsWith(prefix)) ?? null;
};

/**
 * The links that come: kept until the page takes them, or sent to it when it is up. `send`: to the page in front,
 * false when there is none yet.
 * @param {{ send: (link: AppLink) => boolean }} page
 * @param {string | null} [scheme] the app's (schemeOf)
 */
export function createLinks(page, scheme = PROTOCOL) {
  /** @type {AppLink | null} */
  let waiting = null;
  return {
    /** A link came (its address): sent now, or kept for the page. */
    came(/** @type {unknown} */ url) {
      const link = parseLink(url, scheme);
      if (!link) return;
      if (!page.send(link)) waiting = link;
    },
    /** The page is up and asks: the link kept for it, once. */
    take() { const link = waiting; waiting = null; return link; },
  };
}
