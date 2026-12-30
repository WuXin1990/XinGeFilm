/**
 * Reading package-manager output that is supposed to be JSON.
 *
 * On Node 22, npm 10 still runs a local package's `prepare` script during
 * `npm pack --ignore-scripts` (npm 11 fixed that). For the `openfilm`
 * package, `prepare` is `npm run build:ui`, so Vite's human-readable build
 * log lands on stdout in front of the `--json` listing and a plain
 * JSON.parse(stdout) dies with `Unexpected token 'vite ...'`. The JSON is
 * still there, after the log; find the first balanced JSON value that
 * starts a line and parse only that.
 */

/** The end index (exclusive) of the balanced JSON value starting at `start`, or -1. */
function jsonValueEnd(text, start) {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '[' || ch === '{') depth += 1;
    else if (ch === ']' || ch === '}') {
      depth -= 1;
      if (depth === 0) return i + 1;
      if (depth < 0) return -1;
    }
  }
  return -1;
}

/**
 * Parse the JSON value in a command's stdout, tolerating lifecycle-script
 * output (Vite's build log) before or after it. Throws with a preview of
 * what the command actually printed when no JSON value is there.
 */
export function parseCommandJson(output, description = 'command output') {
  const text = String(output ?? '');
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch !== '[' && ch !== '{') continue;
    /* a JSON value the tool printed starts a line; brackets inside log
       lines (e.g. `[vite]`) are not candidates */
    const before = text.slice(0, i);
    if (before.trim() !== '' && !/\n[ \t]*$/.test(before)) continue;
    const end = jsonValueEnd(text, i);
    if (end === -1) continue;
    try {
      const value = JSON.parse(text.slice(i, end));
      if (value !== null && typeof value === 'object') return value;
    } catch {
      /* not the JSON value; keep looking */
    }
  }
  const preview = text.trim().slice(0, 200).replace(/\s+/g, ' ');
  throw new Error(`Could not parse JSON from ${description}. Output began: ${preview || '(empty)'}`);
}

/** The tarball filename `npm pack` prints, after any lifecycle-script output. */
export function tarballName(output) {
  const names = String(output ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.endsWith('.tgz'));
  const name = names[names.length - 1];
  if (!name) throw new Error('npm pack did not print a tarball filename.');
  return name.split(/[\\/]/).pop();
}

const PACK_LIFECYCLE_SCRIPTS = ['prepare', 'prepack', 'postpack', 'prepublish', 'prepublishOnly', 'dependencies'];

/**
 * A copy of a package manifest with the pack/publish lifecycle scripts
 * removed. The staged `openfilm` package is packed from a folder that has
 * no Vite config or dev dependencies, so its `prepare` (build the UI) must
 * not run there — the UI is already built — and its `prepack` would switch
 * product.json to the upstream official feed. npm 10 runs `prepare` even
 * with `--ignore-scripts`, so the scripts themselves have to go. Every
 * other field, and non-lifecycle scripts, are kept as they are.
 */
export function withoutPackLifecycleScripts(manifest) {
  const copy = { ...manifest };
  if (copy.scripts && typeof copy.scripts === 'object') {
    copy.scripts = { ...copy.scripts };
    for (const name of PACK_LIFECYCLE_SCRIPTS) delete copy.scripts[name];
  }
  return copy;
}
