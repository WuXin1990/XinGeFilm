/**
 * Which 心哥成片台 (XinGe Film Studio, customized from the MIT-licensed OpenFilm) this process is.
 *
 * Independent identity, isolated from an installed original OpenFilm on the same computer:
 *   · release — the packaged app: bundle cn.xinge.film, Studio port 5147. On Windows (the folder version)
 *               everything lives in `data/` beside 心哥成片台.exe: data/user-data (Electron userData/cache),
 *               data/studio-home (Studio home: settings, keys, prefs), data/library/Projects (the project
 *               library), data/library/Saved, data/library/Skills and data/exports. Inherited OPENFILM_*
 *               variables never move these: main.mjs names them explicitly for every child process.
 *               On other platforms the same separation under ~/.xingefilm and ~/心哥成片台/Projects.
 *   · preview — a packaged app built with `release --preview`: cn.xinge.film.preview, port 5177,
 *               data-preview/ beside the exe on Windows, ~/.xingefilm-preview elsewhere.
 *   · dev     — from source: cn.xinge.film.dev, port 5157, ~/.xingefilm-dev, its own library.
 *               A lane (OPENFILM_DEV_LANE) is another such app beside it, its own everything.
 *   · bench   — everything in the throwaway folder OPENFILM_BENCH_DIR names.
 *
 * No flavour shares a bundle id, port, Studio home, library, saved folder or userData with the original
 * OpenFilm (dev.openfilm.desktop, port 4747, ~/.openfilm, Videos/OpenFilm/Projects) or with each other.
 * Reads no Electron module, so `node --test` can use it.
 */
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, win32 } from 'node:path';
import { fileURLToPath } from 'node:url';

const packaged = Boolean(process.versions.electron) && !process.defaultApp;

/** The folder-version data root: `data/` beside the exe (Windows packaged builds only), else null. */
export function folderDataDir(execPath = process.execPath, platform = process.platform, isPackaged = packaged, preview = false) {
  if (!isPackaged || platform !== 'win32' || !execPath) return null;
  return win32.join(win32.dirname(execPath), preview ? 'data-preview' : 'data');
}

function identity({ productName, bundleId, studioPort, root, home, library }) {
  const studioHome = root ? join(root, 'studio-home') : home;
  const projects = root ? join(root, 'library', 'Projects') : library;
  return Object.freeze({
    productName, bundleId, studioPort,
    studioHome,
    sharedHome: studioHome,
    library: projects,
    saved: root ? join(root, 'library', 'Saved') : join(dirname(projects), 'Saved'),
    skills: root ? join(root, 'library', 'Skills') : join(dirname(projects), 'Skills'),
    exports: root ? join(root, 'exports') : join(studioHome, 'exports'),
    userData: root ? join(root, 'user-data') : null,
    dataRoot: root ?? null,
  });
}

const releaseRoot = folderDataDir();
const previewRoot = folderDataDir(process.execPath, process.platform, packaged, true);

export const FLAVORS = Object.freeze({
  release: identity({
    productName: '心哥成片台', bundleId: 'cn.xinge.film', studioPort: 5147,
    root: releaseRoot, home: join(homedir(), '.xingefilm'), library: join(homedir(), '心哥成片台', 'Projects'),
  }),
  preview: identity({
    productName: '心哥成片台 Preview', bundleId: 'cn.xinge.film.preview', studioPort: 5177,
    root: previewRoot, home: join(homedir(), '.xingefilm-preview'), library: join(homedir(), '心哥成片台', 'Preview Projects'),
  }),
  dev: identity({
    productName: '心哥成片台 Dev', bundleId: 'cn.xinge.film.dev', studioPort: 5157,
    root: null, home: join(homedir(), '.xingefilm-dev'), library: join(homedir(), '心哥成片台', 'Dev Projects'),
  }),
});

/** A lane's name: lowercase letters, digits and dashes, starting with a letter. */
export const LANE = /^[a-z][a-z0-9-]{0,23}$/;

/**
 * The dev app of the lane `lane` (none: 心哥成片台 Dev itself). Its Studio port is taken from its name, three apart (a
 * Studio uses the two after its own) in 5200–5395, clear of the original OpenFilm's ports and of release/preview/dev.
 * @param {string | undefined} lane
 */
export function devIdentity(lane) {
  if (!lane || !LANE.test(lane)) return FLAVORS.dev;
  let hash = 0;
  for (const c of lane) hash = (hash * 31 + c.charCodeAt(0)) >>> 0;
  return identity({
    productName: `心哥成片台 Dev ${lane}`, bundleId: `cn.xinge.film.dev.${lane}`, studioPort: 5200 + (hash % 66) * 3,
    root: null, home: join(homedir(), `.xingefilm-dev-${lane}`), library: join(homedir(), '心哥成片台', `Dev ${lane} Projects`),
  });
}

const benchDir = process.env.OPENFILM_BENCH_DIR ?? '';
const BENCH = Object.freeze({
  productName: '心哥成片台 Bench', bundleId: 'cn.xinge.film.bench', studioPort: 5167,
  studioHome: join(benchDir, 'home'), sharedHome: join(benchDir, 'home'), library: join(benchDir, 'projects'),
  saved: join(benchDir, 'saved'), skills: join(benchDir, 'skills'), exports: join(benchDir, 'exports'),
  userData: join(benchDir, 'data'), dataRoot: benchDir || null,
});

/** What the app's package says it was built as (`release --preview` writes `openfilmFlavor`). */
function builtFlavor() {
  try {
    return JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'package.json'), 'utf8')).openfilmFlavor ?? null;
  } catch { return null; }
}

export function flavorName(env = process.env, isPackaged = packaged, built = isPackaged ? builtFlavor() : null) {
  if (isPackaged) return built === 'preview' ? 'preview' : 'release';
  if (env.OPENFILM_DESKTOP_FLAVOR === 'dev') return 'dev';
  if (env.OPENFILM_DESKTOP_FLAVOR === 'bench' && env.OPENFILM_BENCH_DIR) return 'bench';
  return 'release';
}

export const FLAVOR = flavorName();
export const IDENTITY = FLAVOR === 'bench' ? BENCH : FLAVOR === 'dev' ? devIdentity(process.env.OPENFILM_DEV_LANE) : FLAVORS[FLAVOR];
export const PRODUCT_NAME = IDENTITY.productName;
