/**
 * An installation of OpenFilm with files missing: what tells it, the folder to name, and where the installer is got
 * again. Reads no Electron module, so `node --test` can use it; boot.mjs, the app's first module, puts it to use.
 *
 * An installed OpenFilm keeps part of itself beside its archive (app.asar): the `openfilm` package, the agents'
 * adapters and what its own Node runs, in app.asar.unpacked (scripts/node-programs.mjs), whose files the archive lists
 * and Electron reads from beside it. An installation or an update cut short can leave the archive without them: the
 * Windows installer unpacks the app into a temporary folder and copies it over, and when that copy keeps failing it
 * unpacks straight into the installation folder and goes on past whatever did not arrive (a full disk, a path too
 * long, a file a security program held). The app's first import of the package then fails, and Electron showed "A
 * JavaScript error occurred in the main process" with "Cannot find module 'C:\Program Files\OpenFilm\resources\
 * app.asar\node_modules\openfilm\problems' imported from C:\Program Files\OpenFilm\resources\app.asar\src\main.mjs"
 * (a person's Windows installation, 2026-12-02).
 */
import { dirname, posix, win32 } from 'node:path';

/** A path in an installed app's archive, on either system. */
const IN_ARCHIVE = /[\\/]app\.asar[\\/]/;

/**
 * What an import could not find in the installation, as the error names it (a file, or a package), when that is why
 * the app could not start; else null: any other error, or a module missing from source, where nothing is installed.
 * @param {unknown} error
 * @returns {string | null}
 */
export function missingInstalledFile(error) {
  if (!error || typeof error !== 'object') return null;
  const { code, message } = /** @type {{ code?: unknown, message?: unknown }} */ (error);
  if (code !== 'ERR_MODULE_NOT_FOUND' || typeof message !== 'string') return null;
  const found = /^Cannot find (?:module|package) '([^']+)' imported from (.+)$/m.exec(message);
  if (!found) return null;
  const [, missing, from] = found;
  return IN_ARCHIVE.test(missing) || IN_ARCHIVE.test(from) ? missing : null;
}

/**
 * The folder the person installed OpenFilm in, from its resources (process.resourcesPath): on Windows the folder
 * that holds OpenFilm.exe, on a Mac the app (OpenFilm.app).
 * @param {string} resources @param {NodeJS.Platform} [platform]
 */
export function installFolder(resources, platform = process.platform) {
  if (platform === 'win32') return win32.dirname(resources);
  if (platform === 'darwin') return posix.dirname(posix.dirname(resources));
  return dirname(resources);
}

/**
 * Where a fresh 心哥成片台 is got when this copy is incomplete: 心哥's own repository (never the original
 * OpenFilm's downloads). The folder version is re-extracted whole; there is no installer to fetch.
 * @param {NodeJS.Platform} [_platform] @param {string} [_arch]
 */
export function installerAddress(_platform = process.platform, _arch = process.arch) {
  return 'https://github.com/WuXin1990/XinGeFilm';
}
