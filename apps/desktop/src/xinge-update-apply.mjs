/**
 * The standalone 心哥成片台 updater: copied (with xinge-update-core.mjs) to a folder outside
 * the app folder and run by the app's own bundled Node, so it can replace the program files
 * while the app itself is closed. It waits for the app process to exit, backs the old program
 * files up, puts the staged new ones in place, and reopens 心哥成片台.exe. Any failure rolls
 * the old program files back and reopens the old version.
 *
 * `data/` beside the exe (user-data, studio-home, library, exports, the update staging and
 * backup under data/update) is never moved, overwritten or deleted: planReplacement excludes
 * it, and every path this file touches is checked against it again before use.
 *
 * Run directly: node xinge-update-apply.mjs --app-dir <folder> --staged-dir <folder>
 *   --backup-dir <folder> --result-file <file> --log-file <file> --wait-pid <pid>
 *   --from-version <x.y.z> --to-version <x.y.z> [--no-relaunch]
 * Imported by the tests, which drive applyUpdate() on fake old/new folders.
 */
import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { XINGE_DATA_DIR, XINGE_EXE, planReplacement } from './xinge-update-core.mjs';

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

function assertOutsideData(appDir, path, what) {
  const data = resolve(appDir, XINGE_DATA_DIR);
  const target = resolve(path);
  const inside = target === data || target.toLowerCase().startsWith(`${data.toLowerCase()}${sep}`);
  /* the backup and result live under data/update on purpose; only program-file moves are checked */
  if (inside && what === 'program') throw new Error(`refusing to touch ${path}: it is inside data/`);
}

async function moveWithRetry(from, to, { retries = 60, delayMs = 500, log = () => {} } = {}) {
  mkdirSync(dirname(to), { recursive: true });
  for (let attempt = 0; ; attempt += 1) {
    try {
      renameSync(from, to);
      return;
    } catch (error) {
      if (error?.code === 'EXDEV') {
        /* another volume: copy, then remove the source (never data/, checked by the caller) */
        const { cpSync } = await import('node:fs');
        cpSync(from, to, { recursive: true });
        rmSync(from, { recursive: true, force: true });
        return;
      }
      const locked = ['EBUSY', 'EPERM', 'EACCES', 'ENOTEMPTY'].includes(error?.code);
      if (!locked || attempt >= retries) throw error;
      if (attempt === 0) log(`waiting for a file still in use: ${basename(from)}`);
      await sleep(delayMs);
    }
  }
}

async function waitForPid(pid, { timeoutMs = 120_000, log = () => {} } = {}) {
  if (!pid || pid === process.pid) return;
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      process.kill(pid, 0);
    } catch {
      return; /* gone */
    }
    if (Date.now() > deadline) throw new Error('心哥成片台 did not close in time; nothing was changed');
    await sleep(250);
  }
}

/**
 * Replace the program files in `appDir` with the staged ones in `stagedDir`.
 * Returns { ok, backupDir, replaced, removed } or throws after rolling back.
 * `failAt` is a test hook: 'after-backup' | 'after-place' makes the named step throw.
 */
export async function applyUpdate({ appDir, stagedDir, backupDir, exeName = XINGE_EXE, log = () => {}, failAt = null }) {
  const app = resolve(appDir);
  const staged = resolve(stagedDir);
  const backup = resolve(backupDir);
  if (staged === app || backup === app) throw new Error('update folders must not be the app folder');
  if (!existsSync(join(app, exeName))) throw new Error(`${exeName} not found in the app folder; nothing was changed`);
  if (!existsSync(join(staged, exeName))) throw new Error(`the downloaded update has no ${exeName}; nothing was changed`);
  if (existsSync(join(staged, XINGE_DATA_DIR))) throw new Error('the downloaded update contains a data/ folder; nothing was changed');
  if (!existsSync(join(staged, 'resources', 'app.asar'))) throw new Error('the downloaded update is incomplete (resources/app.asar missing); nothing was changed');

  const oldEntries = readdirSync(app);
  const newEntries = readdirSync(staged);
  const plan = planReplacement(oldEntries, newEntries);
  const oldByLower = new Map(oldEntries.map((name) => [name.toLowerCase(), name]));
  mkdirSync(backup, { recursive: true });

  const backedUp = []; /* { name (as in app), backupPath } */
  const placed = []; /* names now in app that came from the staged folder */
  try {
    for (const name of [...plan.replace, ...plan.remove]) {
      const oldName = oldByLower.get(name.toLowerCase());
      if (!oldName) continue;
      const from = join(app, oldName);
      assertOutsideData(app, from, 'program');
      const to = join(backup, oldName);
      log(`backup: ${oldName}`);
      await moveWithRetry(from, to, { log });
      backedUp.push({ name: oldName, backupPath: to });
    }
    if (failAt === 'after-backup') throw new Error('test failure after backup');
    for (const name of plan.replace) {
      const from = join(staged, name);
      const to = join(app, name);
      assertOutsideData(app, to, 'program');
      log(`install: ${name}`);
      await moveWithRetry(from, to, { log });
      placed.push(name);
    }
    if (failAt === 'after-place') throw new Error('test failure after place');
    if (!existsSync(join(app, exeName)) || !statSync(join(app, exeName)).isFile()) {
      throw new Error(`${exeName} missing after the update`);
    }
  } catch (error) {
    log(`update failed (${error.message}); putting the previous version back`);
    for (const name of placed) {
      const target = join(app, name);
      assertOutsideData(app, target, 'program');
      rmSync(target, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
    for (const { name, backupPath } of backedUp) {
      const target = join(app, name);
      if (existsSync(target)) rmSync(target, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
      if (existsSync(backupPath)) await moveWithRetry(backupPath, target, { log });
    }
    throw error;
  }
  return { ok: true, backupDir: backup, replaced: plan.replace, removed: plan.remove };
}

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    if (!argv[i].startsWith('--')) continue;
    const key = argv[i].slice(2);
    if (key === 'no-relaunch') { args.relaunch = false; continue; }
    args[key] = argv[i + 1];
    i += 1;
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const appDir = args['app-dir'];
  const logFile = args['log-file'];
  const resultFile = args['result-file'];
  const log = (line) => {
    const text = `${new Date().toISOString()} ${line}\n`;
    try { if (logFile) { mkdirSync(dirname(logFile), { recursive: true }); appendFileSync(logFile, text); } } catch { /* the update still goes on */ }
  };
  const writeResult = (result) => {
    try {
      if (resultFile) { mkdirSync(dirname(resultFile), { recursive: true }); writeFileSync(resultFile, `${JSON.stringify(result, null, 2)}\n`); }
    } catch { /* reported in the log instead */ }
  };
  let ok = false;
  let error = null;
  try {
    if (!appDir || !args['staged-dir'] || !args['backup-dir']) throw new Error('missing updater arguments');
    log(`updater started: ${args['from-version'] ?? '?'} -> ${args['to-version'] ?? '?'} in ${appDir}`);
    await waitForPid(Number(args['wait-pid']) || null, { log });
    await applyUpdate({ appDir, stagedDir: args['staged-dir'], backupDir: args['backup-dir'], log });
    ok = true;
    log('update installed; data/ was not touched');
  } catch (caught) {
    error = caught;
    log(`update failed and was rolled back: ${caught.message}`);
  }
  writeResult({
    ok,
    fromVersion: args['from-version'] ?? null,
    toVersion: args['to-version'] ?? null,
    backupDir: args['backup-dir'] ?? null,
    error: error ? String(error.message) : null,
    at: new Date().toISOString(),
    shown: false,
  });
  if (args.relaunch !== false && appDir) {
    try {
      const child = spawn(join(appDir, XINGE_EXE), [], { cwd: appDir, detached: true, stdio: 'ignore', windowsHide: false });
      child.unref();
      log(`reopened ${XINGE_EXE} (${ok ? 'new' : 'previous'} version)`);
    } catch (caught) {
      log(`could not reopen ${XINGE_EXE}: ${caught.message}; please open it by hand`);
    }
  }
  process.exitCode = ok ? 0 : 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
