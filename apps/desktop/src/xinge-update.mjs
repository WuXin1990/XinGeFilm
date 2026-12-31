/**
 * 心哥成片台 folder-version auto-update, in the app: checks only the formal Releases of
 * WuXin1990/XinGeFilm (xinge-update-core.mjs says what may be trusted), tells the person in a
 * dialog with the release notes, and on “立即更新” downloads the folder-version zip and its
 * .sha256 into data/update/, verifies the hash, unpacks into a staging folder there, and only
 * then offers to restart. Restarting copies the standalone updater
 * (xinge-update-apply.mjs) outside the app folder, runs it with the bundled Node, and quits;
 * the updater swaps the program files (never data/), rolls back on failure, and reopens the app.
 *
 * No Electron import here: updates.mjs wires dialog/shell/net/quit in, so tests can drive the
 * whole flow with a fake fetch and fake dialogs. State keeps the shape the shell already
 * shows (update-controller.mjs): idle | checking | current | available | downloading | ready |
 * installing | error, plus `notes` and `releaseUrl` for the dialogs.
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, createWriteStream, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { XINGE_EXE, XINGE_RELEASES_API, parseSha256File, selectRelease, unsafeZipEntries } from './xinge-update-core.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));

const words = {
  available: (version) => `发现新版本 v${version}`,
  current: (version) => `已是最新版本 v${version}`,
  downloading: (version) => `正在下载 v${version}…`,
  ready: (version) => `v${version} 已下载并校验完成`,
  failed: '更新没有完成',
};

function updateError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

async function readBody(response, onChunk) {
  if (response.body?.getReader) {
    const reader = response.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value?.length) await onChunk(Buffer.from(value));
    }
    return;
  }
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length) await onChunk(bytes);
}

async function fetchText(fetchImpl, url, headers = {}) {
  const response = await fetchImpl(url, { headers, redirect: 'follow' });
  if (!response.ok) throw updateError(response.status === 404 || response.status === 403 || response.status === 429 ? 'unavailable' : 'failed', `下载失败（HTTP ${response.status}）`);
  return await response.text();
}

/** SHA-256 of a file, streamed. */
export async function sha256File(path) {
  const { createReadStream } = await import('node:fs');
  const hash = createHash('sha256');
  await new Promise((done, fail) => {
    /* resolve on close, not end: on Windows the caller deletes/renames the file
       right after hashing, and an open handle can make that fail */
    const stream = createReadStream(path);
    stream.on('data', (chunk) => hash.update(chunk)).on('error', fail).on('close', done);
  });
  return hash.digest('hex');
}

/**
 * Unpack a verified zip into `stagedDir` with Windows' own tar.exe, after listing every entry
 * and refusing path traversal, absolute paths, links and any data/ entry. Args are passed as an
 * array (no shell), so folders with spaces or Chinese names are safe.
 */
export async function extractZip(zipPath, stagedDir, { execFileImpl = null } = {}) {
  const { execFile } = await import('node:child_process');
  const run = execFileImpl ?? ((file, args) => new Promise((done, fail) => {
    execFile(file, args, { windowsHide: true, maxBuffer: 64 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (error) fail(updateError('extract-failed', `解压失败：${String(stderr || error.message).trim()}`));
      else done(String(stdout));
    });
  }));
  const tar = process.platform === 'win32' ? join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
  const listing = await run(tar, ['-tf', zipPath]);
  const entries = listing.split(/\r?\n/).filter(Boolean);
  const unsafe = unsafeZipEntries(entries);
  if (unsafe.length) throw updateError('extract-failed', `更新包里有不安全的路径，已停止更新：${unsafe[0]}`);
  if (!entries.includes(XINGE_EXE)) throw updateError('extract-failed', `更新包根目录没有 ${XINGE_EXE}，已停止更新`);
  const verbose = await run(tar, ['-tvf', zipPath]).catch(() => '');
  if (verbose.split(/\r?\n/).some((line) => /^[lh]/.test(line))) {
    throw updateError('extract-failed', '更新包里有链接文件，已停止更新');
  }
  rmSync(stagedDir, { recursive: true, force: true });
  mkdirSync(stagedDir, { recursive: true });
  await run(tar, ['-xf', zipPath, '-C', stagedDir]);
  if (!existsSync(join(stagedDir, XINGE_EXE))) throw updateError('extract-failed', `解压后没有 ${XINGE_EXE}，已停止更新`);
  if (existsSync(join(stagedDir, 'data'))) throw updateError('extract-failed', '更新包里有 data/ 文件夹，已停止更新');
  if (!existsSync(join(stagedDir, 'resources', 'app.asar'))) throw updateError('extract-failed', '更新包不完整（缺 resources/app.asar），已停止更新');
  return stagedDir;
}

/**
 * Download (resuming a `.part` when the server allows), verify size + SHA-256, and unpack a
 * candidate into `<updateDir>/<version>/staged`. Reuses an already-verified zip / staging
 * folder. Throws an error with a user-facing message and a `code`; nothing outside
 * `updateDir` is touched.
 */
export async function downloadAndStage({ candidate, updateDir, fetchImpl, onProgress = () => {}, extractImpl = extractZip, headers = {} }) {
  const versionDir = join(updateDir, candidate.version);
  const stagedDir = join(versionDir, 'staged');
  const zipPath = join(versionDir, candidate.zip.name);
  const partPath = `${zipPath}.part`;
  mkdirSync(versionDir, { recursive: true });

  const shaText = await fetchText(fetchImpl, candidate.sha256.url, headers);
  const expected = parseSha256File(shaText, candidate.zip.name);
  if (!expected) throw updateError('checksum', '校验文件不对，已停止更新。可以点“手动下载”到发布页下载。');

  const verified = async (path) => existsSync(path)
    && statSync(path).size === candidate.zip.size
    && await sha256File(path) === expected;

  if (!await verified(zipPath)) {
    rmSync(zipPath, { force: true });
    let have = existsSync(partPath) ? statSync(partPath).size : 0;
    if (have > candidate.zip.size) { rmSync(partPath, { force: true }); have = 0; }
    let response;
    try {
      response = await fetchImpl(candidate.zip.url, {
        headers: { ...headers, ...(have > 0 ? { Range: `bytes=${have}-` } : {}) },
        redirect: 'follow',
      });
    } catch {
      throw updateError('offline', '下载中断：网络连不上。已下载的部分保留着，联网后再点“立即更新”会接着下。');
    }
    if (have > 0 && response.status === 200) have = 0; /* server ignored the range: start over */
    if (!response.ok && response.status !== 206) {
      throw updateError(response.status === 404 ? 'unavailable' : 'download-failed', `下载失败（HTTP ${response.status}）。可以稍后重试，或点“手动下载”。`);
    }
    const out = createWriteStream(partPath, { flags: have > 0 ? 'a' : 'w' });
    let received = have;
    try {
      await readBody(response, async (chunk) => {
        received += chunk.length;
        if (received > candidate.zip.size) throw updateError('checksum', '下载到的文件大小不对，已停止更新。');
        await new Promise((done, fail) => out.write(chunk, (error) => (error ? fail(error) : done())));
        onProgress(Math.min(100, Math.round((received / candidate.zip.size) * 100)));
      });
    } catch (error) {
      out.destroy();
      if (error?.code === 'checksum') { rmSync(partPath, { force: true }); throw error; }
      throw updateError('offline', '下载中断。已下载的部分保留着，联网后再点“立即更新”会接着下。');
    }
    await new Promise((done, fail) => {
      out.once('error', fail);
      out.once('close', done);
      out.end();
    });
    if (received !== candidate.zip.size) {
      throw updateError('offline', '下载中断（文件还没下完）。已下载的部分保留着，再点“立即更新”会接着下。');
    }
    rmSync(zipPath, { force: true });
    const { renameSync } = await import('node:fs');
    renameSync(partPath, zipPath);
    if (!await verified(zipPath)) {
      rmSync(zipPath, { force: true });
      throw updateError('checksum', '文件校验没通过（SHA-256 不一致），已删掉这次下载。可以重试，或点“手动下载”。');
    }
  }
  onProgress(100);
  if (!(existsSync(join(stagedDir, XINGE_EXE)) && existsSync(join(stagedDir, 'resources', 'app.asar')))) {
    await extractImpl(zipPath, stagedDir);
  }
  writeFileSync(join(versionDir, 'candidate.json'), `${JSON.stringify({ version: candidate.version, zip: candidate.zip.name, sha256: expected, at: new Date().toISOString() }, null, 2)}\n`);
  return { versionDir, stagedDir, zipPath };
}

/**
 * @param {{ version: string, appDir: string, dataDir: string, resourcesPath: string,
 *           fetchImpl: Function, showMessage: Function, openExternal: Function,
 *           prepareRestart: Function, beforeInstall: Function, quit: Function,
 *           onState?: Function, spawnImpl?: Function, extractImpl?: Function,
 *           now?: Function }} options
 * `dataDir` is Electron's userData (data/user-data); staging lives in data/update beside it.
 */
export function createXingeUpdates({
  version, appDir, dataDir, resourcesPath, fetchImpl, showMessage, openExternal,
  prepareRestart, beforeInstall, quit, onState = () => {}, spawnImpl = spawn,
  extractImpl = extractZip, now = Date.now,
}) {
  const dataRoot = dirname(resolve(dataDir));
  const updateDir = join(dataRoot, 'update');
  const resultFile = join(updateDir, 'last-update.json');
  const logFile = join(dataDir, 'logs', 'updates.log');
  const headers = { Accept: 'application/vnd.github+json', 'User-Agent': `XinGeFilm/${version}`, 'X-GitHub-Api-Version': '2022-11-28' };
  let state = {
    status: 'idle', version, channel: 'stable', availableVersion: null, progress: 0,
    checkedAt: null, error: null, manual: false, notes: null, releaseUrl: null,
  };
  let candidate = null;
  let stagedDir = null;
  let checking = null;
  let busy = false;
  let promptedVersion = null;
  let promptedAt = 0;
  let etag = null;
  let timer = null;
  let promptTimer = null;

  const publish = (patch) => { state = { ...state, ...patch }; onState({ ...state }); };
  const log = (entry) => {
    /* synchronous: the last line is written right before quit(), and an async
       append can lose it (and holds the log file open while the app closes) */
    try { appendFileSync(logFile, `${JSON.stringify({ at: new Date().toISOString(), ...entry })}\n`); } catch { /* logging never blocks an update */ }
  };

  /* a finished update leaves its backup under data/update: once the new version is running,
     the backup has done its job. A failed one is told once, here. */
  try {
    const last = JSON.parse(readFileSync(resultFile, 'utf8'));
    if (last?.ok && last.toVersion === version && typeof last.backupDir === 'string'
      && resolve(last.backupDir).toLowerCase().startsWith(`${resolve(updateDir).toLowerCase()}${sep}`)) {
      timer = setTimeout(() => rmSync(last.backupDir, { recursive: true, force: true }), 60_000);
      timer.unref?.();
    } else if (last && !last.ok && !last.shown) {
      timer = setTimeout(async () => {
        await showMessage({
          type: 'warning', title: '心哥成片台更新', message: words.failed,
          detail: `上次更新没有完成，已恢复到 v${version}，你的工程和数据都在（data 文件夹没有动过）。\n${last.error ?? ''}\n可以稍后再检查更新，或到发布页手动下载。`,
          buttons: ['知道了', '手动下载'], defaultId: 0, cancelId: 0, noLink: true,
        }).then(async ({ response }) => {
          if (response === 1 && last.toVersion) await openExternal(`https://github.com/WuXin1990/XinGeFilm/releases/tag/v${last.toVersion}`);
        }).catch(() => {});
        try { writeFileSync(resultFile, `${JSON.stringify({ ...last, shown: true }, null, 2)}\n`); } catch { /* told again next launch */ }
      }, 20_000);
      timer.unref?.();
    }
  } catch { /* no previous update */ }

  async function promptAvailable() {
    /* once per version per day: a “稍后” is respected, a long-running app still reminds again */
    if (!candidate || (promptedVersion === candidate.version && now() - promptedAt < 24 * 60 * 60_000)) return;
    promptedVersion = candidate.version;
    promptedAt = now();
    const notes = (candidate.notes || '').trim().slice(0, 1500);
    const { response } = await showMessage({
      type: 'info', title: '心哥成片台更新', message: words.available(candidate.version),
      detail: `${notes ? `${notes}\n\n` : ''}点“立即更新”会下载新版并校验，下载好后再问你要不要重启安装。你的工程和数据在 data 文件夹里，更新不会动它。`,
      buttons: ['立即更新', '稍后', '手动下载'], defaultId: 0, cancelId: 1, noLink: true,
    });
    if (response === 0) await downloadThenPrompt();
    else if (response === 2) await openExternal(candidate.releaseUrl);
  }

  async function promptReady() {
    if (!candidate) return;
    const { response } = await showMessage({
      type: 'info', title: '心哥成片台更新', message: words.ready(candidate.version),
      detail: '点“立即重启更新”会关闭心哥成片台、换上新版程序文件再自动打开；data 文件夹里的工程和数据不会动。也可以稍后在顶栏点重启更新。',
      buttons: ['立即重启更新', '稍后'], defaultId: 0, cancelId: 1, noLink: true,
    });
    if (response === 0) await install();
  }

  async function promptFailure(error) {
    const { response } = await showMessage({
      type: 'warning', title: '心哥成片台更新', message: words.failed,
      detail: `${error.message}\n当前版本 v${version} 还能照常使用，data 文件夹没有动过。`,
      buttons: ['知道了', '手动下载'], defaultId: 0, cancelId: 0, noLink: true,
    }).catch(() => ({ response: 0 }));
    if (response === 1 && candidate) await openExternal(candidate.releaseUrl);
  }

  async function download() {
    if (!candidate || busy) return { ok: false, error: 'not-ready' };
    busy = true;
    publish({ status: 'downloading', progress: 0, error: null });
    try {
      const staged = await downloadAndStage({
        candidate, updateDir, fetchImpl, headers, extractImpl,
        onProgress: (progress) => publish({ status: 'downloading', progress }),
      });
      stagedDir = staged.stagedDir;
      publish({ status: 'ready', progress: 100, error: null });
      log({ status: 'ready', version, target: candidate.version });
      return { ok: true };
    } catch (error) {
      publish({ status: 'error', error: error.code ?? 'failed', progress: 0 });
      log({ status: 'error', version, target: candidate?.version, error: error.code ?? 'failed' });
      await promptFailure(error);
      /* back to available so the person can retry from the menu / top bar */
      publish({ status: 'available', error: error.code ?? 'failed' });
      return { ok: false, error: error.code ?? 'failed' };
    } finally {
      busy = false;
    }
  }

  async function downloadThenPrompt() {
    const result = await download();
    if (result.ok) await promptReady();
    return result;
  }

  async function install() {
    if (!candidate || !stagedDir || state.status !== 'ready' || busy) return { ok: false, error: 'not-ready' };
    const ready = await prepareRestart();
    if (!ready.ok) {
      publish({ status: 'ready', error: ready.error });
      await showMessage({
        type: 'warning', title: '心哥成片台更新', message: '现在还不能重启更新',
        detail: ready.error === 'exporting' ? '正在导出，等导出完成后再更新。' : '智能体正在工作，等它忙完后再更新。',
        buttons: ['知道了'], defaultId: 0, cancelId: 0, noLink: true,
      }).catch(() => {});
      return ready;
    }
    busy = true;
    publish({ status: 'installing', error: null });
    try {
      await beforeInstall();
      /* the updater runs from outside the app folder, on the app's own bundled Node */
      const runnerDir = join(tmpdir(), `xingefilm-updater-${process.pid}-${Date.now()}`);
      mkdirSync(runnerDir, { recursive: true });
      for (const name of ['xinge-update-apply.mjs', 'xinge-update-core.mjs']) {
        writeFileSync(join(runnerDir, name), readFileSync(join(HERE, name)));
      }
      const nodeExe = join(resourcesPath, 'runtime', 'node', 'node.exe');
      const backupDir = join(updateDir, `backup-${version}-to-${candidate.version}-${Date.now()}`);
      const child = spawnImpl(nodeExe, [
        join(runnerDir, 'xinge-update-apply.mjs'),
        '--app-dir', appDir,
        '--staged-dir', stagedDir,
        '--backup-dir', backupDir,
        '--result-file', resultFile,
        '--log-file', join(updateDir, 'updater.log'),
        '--wait-pid', String(process.pid),
        '--from-version', version,
        '--to-version', candidate.version,
      ], { cwd: runnerDir, detached: true, stdio: 'ignore', windowsHide: true });
      child.unref?.();
      log({ status: 'installing', version, target: candidate.version });
      quit();
      return { ok: true };
    } catch (error) {
      busy = false;
      publish({ status: 'ready', error: 'install-failed' });
      await promptFailure(updateError('install-failed', `没能启动更新程序：${error.message}。请重新打开心哥成片台后再试，或手动下载。`));
      quit();
      return { ok: false, error: 'install-failed' };
    }
  }

  async function check(prompt = true) {
    if (['downloading', 'ready', 'installing'].includes(state.status)) return { ...state };
    checking ??= (async () => {
      publish({ status: 'checking', error: null });
      try {
        const response = await fetchImpl(XINGE_RELEASES_API, {
          headers: { ...headers, ...(etag ? { 'If-None-Match': etag } : {}) },
          redirect: 'follow',
        });
        if (response.status === 304) {
          publish({ status: candidate ? 'available' : 'current', checkedAt: now(), error: null });
          if (prompt && candidate) schedulePrompt();
          return { ...state };
        }
        if (!response.ok) {
          throw updateError([403, 404, 429].includes(response.status) ? 'unavailable' : 'failed', `检查更新失败（HTTP ${response.status}）`);
        }
        etag = response.headers?.get?.('etag') ?? etag;
        const releases = await response.json();
        candidate = selectRelease(releases, version);
        if (candidate) {
          publish({
            status: 'available', availableVersion: candidate.version, checkedAt: now(), error: null,
            notes: candidate.notes, releaseUrl: candidate.releaseUrl,
          });
          log({ status: 'available', version, target: candidate.version });
          if (prompt) schedulePrompt();
        } else {
          publish({ status: 'current', availableVersion: null, checkedAt: now(), error: null, notes: null, releaseUrl: null });
        }
      } catch (error) {
        const code = error.code ?? 'offline';
        publish({ status: 'error', error: code, checkedAt: now() });
        log({ status: 'error', version, error: code });
      }
      return { ...state };
    })().finally(() => { checking = null; });
    return checking;
  }

  /* The prompt is a separate step after the check: it must not start (and, with a
     fast answer, race into downloading) before check() has returned the
     'available' snapshot to its caller. A macrotask keeps that ordering. */
  function schedulePrompt() {
    if (promptTimer) return;
    promptTimer = setTimeout(() => {
      promptTimer = null;
      void promptAvailable().catch(() => {});
    }, 0);
    promptTimer.unref?.();
  }

  return {
    packaged: true,
    betaSupported: false,
    snapshot: () => ({ ...state }),
    check,
    /** The top bar / Settings button: download when available, install when ready. */
    async restart() {
      if (state.status === 'available') return downloadThenPrompt();
      if (state.status === 'ready') return install();
      return { ok: false, error: 'not-ready' };
    },
    /** Menu “检查更新…”: always answers with a dialog. */
    async manualCheck() {
      await check(false);
      if (state.status === 'available' && candidate) {
        promptedVersion = null;
        await promptAvailable();
      } else if (state.status === 'downloading') {
        await showMessage({
          type: 'info', title: '心哥成片台更新', message: words.downloading(candidate?.version ?? ''),
          detail: `已下载 ${Math.round(state.progress)}%。下载并校验完成后会提醒你重启安装。`,
          buttons: ['知道了'], defaultId: 0, cancelId: 0, noLink: true,
        });
      } else if (state.status === 'ready') {
        await promptReady();
      } else if (state.status === 'current') {
        await showMessage({
          type: 'info', title: '心哥成片台更新', message: words.current(version),
          detail: '有新版本时会在这里提醒你，也可以随时点菜单里的“检查更新”。',
          buttons: ['知道了'], defaultId: 0, cancelId: 0, noLink: true,
        });
      } else if (state.status === 'error') {
        await promptFailure(updateError(state.error, state.error === 'offline'
          ? '连不上网络，没法检查更新。联网后再试。'
          : '暂时查不到更新（发布页还没准备好或访问受限）。稍后再试，或手动到发布页看。'));
      }
    },
    channel: () => 'stable',
    setChannel: () => {},
    installAtLaunch: async () => ({ installing: false, dismiss: () => {} }),
    close() { if (timer) clearTimeout(timer); if (promptTimer) clearTimeout(promptTimer); },
  };
}
