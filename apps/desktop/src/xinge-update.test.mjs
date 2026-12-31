/**
 * 心哥成片台 folder-version auto-update tests: release selection, asset/URL/checksum rules,
 * zip-entry safety, download+verify+stage with a fake fetch, the standalone updater replacing
 * a fake old folder version with a fake new one (data/ preserved, rollback on failure), the
 * in-app controller flow with fake dialogs, and the 心哥API key entry points.
 * No Electron, no network: CI runs this on Windows (the workflow) and anywhere node --test runs.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  assetNames, compareVersions, isSafeZipEntry, parseSha256File, planReplacement, selectRelease,
} from './xinge-update-core.mjs';
import { applyUpdate } from './xinge-update-apply.mjs';
import { createXingeUpdates, downloadAndStage } from './xinge-update.mjs';

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const scratch = () => mkdtempSync(join(tmpdir(), 'xingefilm-update-test-'));

function release(version, overrides = {}) {
  const names = assetNames(version);
  const url = (name) => `https://github.com/WuXin1990/XinGeFilm/releases/download/v${version}/${encodeURIComponent(name)}`;
  return {
    tag_name: `v${version}`,
    draft: false,
    prerelease: false,
    body: '更新说明',
    published_at: '2026-12-31T00:00:00Z',
    assets: [
      { name: names.zip, browser_download_url: url(names.zip), size: 12345 },
      { name: names.sha256, browser_download_url: url(names.sha256), size: 100 },
    ],
    ...overrides,
  };
}

test('versions compare strictly as X.Y.Z', () => {
  assert.equal(compareVersions('0.6.2', '0.6.1'), 1);
  assert.equal(compareVersions('0.6.1', '0.6.1'), 0);
  assert.equal(compareVersions('0.6.1', '0.6.2'), -1);
  assert.equal(compareVersions('1.0.0', '0.9.9'), 1);
  assert.equal(compareVersions('0.6.2-beta', '0.6.1'), null);
  assert.equal(compareVersions('v0.6.2', '0.6.1'), null);
});

test('only formal WuXin1990/XinGeFilm releases with exact assets are selected', () => {
  const picked = selectRelease([release('0.6.2'), release('0.6.3'), release('0.6.1')], '0.6.1');
  assert.equal(picked.version, '0.6.3');
  assert.equal(picked.zip.name, 'XinGeFilm-windows-v0.6.3.zip');
  assert.equal(picked.sha256.name, 'XinGeFilm-windows-v0.6.3.zip.sha256');
  assert.equal(picked.releaseUrl, 'https://github.com/WuXin1990/XinGeFilm/releases/tag/v0.6.3');

  assert.equal(selectRelease([release('0.6.2', { draft: true })], '0.6.1'), null);
  assert.equal(selectRelease([release('0.6.2', { prerelease: true })], '0.6.1'), null);
  assert.equal(selectRelease([release('0.6.1')], '0.6.1'), null, 'not newer');
  assert.equal(selectRelease([release('0.6.0')], '0.6.1'), null, 'no downgrade');
  assert.equal(selectRelease([{ ...release('0.6.2'), tag_name: '0.6.2' }], '0.6.1'), null, 'tag must be vX.Y.Z');
  assert.equal(selectRelease([{ ...release('0.6.2'), tag_name: 'v0.6.2-beta' }], '0.6.1'), null);

  const wrongHost = release('0.6.2');
  wrongHost.assets[0] = { ...wrongHost.assets[0], browser_download_url: 'https://example.com/XinGeFilm-windows-v0.6.2.zip' };
  assert.equal(selectRelease([wrongHost], '0.6.1'), null, 'download URL host is pinned');

  const upstream = release('0.6.2');
  upstream.assets = upstream.assets.map((a) => ({
    ...a,
    browser_download_url: a.browser_download_url.replace('WuXin1990/XinGeFilm', 'openfilm/openfilm'),
  }));
  assert.equal(selectRelease([upstream], '0.6.1'), null, 'never the upstream repo');

  const missingSha = release('0.6.2');
  missingSha.assets = missingSha.assets.slice(0, 1);
  assert.equal(selectRelease([missingSha], '0.6.1'), null, 'checksum asset required');

  const wrongName = release('0.6.2');
  wrongName.assets[0] = { ...wrongName.assets[0], name: '心哥成片台-windows-v0.6.2.zip' };
  assert.equal(selectRelease([wrongName], '0.6.1'), null, 'asset name is exact');
});

test('sha256 file must state exactly the zip', () => {
  const hex = 'a'.repeat(64);
  assert.equal(parseSha256File(`${hex}  XinGeFilm-windows-v0.6.2.zip\n`, 'XinGeFilm-windows-v0.6.2.zip'), hex);
  assert.equal(parseSha256File(`${hex.toUpperCase()} *XinGeFilm-windows-v0.6.2.zip`, 'XinGeFilm-windows-v0.6.2.zip'), hex);
  assert.equal(parseSha256File(`${hex}  other.zip\n`, 'XinGeFilm-windows-v0.6.2.zip'), null);
  assert.equal(parseSha256File('not a checksum', 'XinGeFilm-windows-v0.6.2.zip'), null);
});

test('zip entries: no traversal, no absolute paths, no data/', () => {
  for (const ok of ['心哥成片台.exe', 'resources/app.asar', 'locales/zh-CN.pak', 'resources/']) {
    assert.equal(isSafeZipEntry(ok), true, ok);
  }
  for (const bad of ['../evil.exe', 'resources/../../evil', '/abs.exe', 'C:\\evil.exe', 'a\\b.exe', 'data/user-data/x', 'Data/x', './x', 'a//b', '']) {
    assert.equal(isSafeZipEntry(bad), false, bad);
  }
});

test('replacement plan never touches data/ or unknown root files', () => {
  const plan = planReplacement(
    ['心哥成片台.exe', 'resources', 'locales', 'ffmpeg.dll', 'data', '我的备注.txt'],
    ['心哥成片台.exe', 'resources', 'locales', 'new.dll'],
  );
  assert.deepEqual(plan.replace, ['心哥成片台.exe', 'resources', 'locales', 'new.dll']);
  assert.deepEqual(plan.remove, ['ffmpeg.dll'], 'known program entry dropped by the new build');
  assert.throws(() => planReplacement(['data'], ['data', '心哥成片台.exe']), /data\//);
});

function fakeApp(root, version) {
  mkdirSync(join(root, 'resources'), { recursive: true });
  mkdirSync(join(root, 'locales'), { recursive: true });
  writeFileSync(join(root, '心哥成片台.exe'), `exe-${version}`);
  writeFileSync(join(root, 'resources', 'app.asar'), `asar-${version}`);
  writeFileSync(join(root, 'locales', 'zh-CN.pak'), `pak-${version}`);
  writeFileSync(join(root, 'ffmpeg.dll'), `dll-${version}`);
}

test('updater replaces program files and preserves data/ byte for byte', async () => {
  const dir = scratch();
  try {
    const app = join(dir, '心哥 成片台'); /* spaces and Chinese in the path */
    const staged = join(dir, 'staged');
    const backup = join(app, 'data', 'update', 'backup-test');
    fakeApp(app, 'old');
    mkdirSync(join(app, 'data', 'user-data'), { recursive: true });
    mkdirSync(join(app, 'data', 'library', 'Projects', '我的工程'), { recursive: true });
    writeFileSync(join(app, 'data', 'user-data', 'settings.json'), '{"key":"keep-me"}');
    writeFileSync(join(app, 'data', 'library', 'Projects', '我的工程', 'film.json'), 'project-bytes');
    writeFileSync(join(app, '我的备注.txt'), 'user file');
    fakeApp(staged, 'new');
    rmSync(join(staged, 'ffmpeg.dll'));

    const result = await applyUpdate({ appDir: app, stagedDir: staged, backupDir: backup });
    assert.equal(result.ok, true);
    assert.equal(readFileSync(join(app, '心哥成片台.exe'), 'utf8'), 'exe-new');
    assert.equal(readFileSync(join(app, 'resources', 'app.asar'), 'utf8'), 'asar-new');
    assert.equal(existsSync(join(app, 'ffmpeg.dll')), false, 'dropped program file removed');
    assert.equal(readFileSync(join(app, 'data', 'user-data', 'settings.json'), 'utf8'), '{"key":"keep-me"}');
    assert.equal(readFileSync(join(app, 'data', 'library', 'Projects', '我的工程', 'film.json'), 'utf8'), 'project-bytes');
    assert.equal(readFileSync(join(app, '我的备注.txt'), 'utf8'), 'user file', 'unknown root files untouched');
    assert.equal(readFileSync(join(backup, '心哥成片台.exe'), 'utf8'), 'exe-old', 'old program files backed up');
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test('updater rolls the old version back when replacement fails midway', async () => {
  for (const failAt of ['after-backup', 'after-place']) {
    const dir = scratch();
    try {
      const app = join(dir, 'app');
      const staged = join(dir, 'staged');
      const backup = join(app, 'data', 'update', 'backup-test');
      fakeApp(app, 'old');
      mkdirSync(join(app, 'data', 'studio-home'), { recursive: true });
      writeFileSync(join(app, 'data', 'studio-home', 'prefs.json'), 'prefs');
      fakeApp(staged, 'new');
      await assert.rejects(applyUpdate({ appDir: app, stagedDir: staged, backupDir: backup, failAt }), /test failure/);
      assert.equal(readFileSync(join(app, '心哥成片台.exe'), 'utf8'), 'exe-old', failAt);
      assert.equal(readFileSync(join(app, 'resources', 'app.asar'), 'utf8'), 'asar-old', failAt);
      assert.equal(readFileSync(join(app, 'ffmpeg.dll'), 'utf8'), 'dll-old', failAt);
      assert.equal(readFileSync(join(app, 'data', 'studio-home', 'prefs.json'), 'utf8'), 'prefs', failAt);
    } finally {
      rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  }
});

test('updater refuses a staged package with data/ or without the exe', async () => {
  const dir = scratch();
  try {
    const app = join(dir, 'app');
    fakeApp(app, 'old');
    const staged = join(dir, 'staged');
    fakeApp(staged, 'new');
    mkdirSync(join(staged, 'data'), { recursive: true });
    await assert.rejects(
      applyUpdate({ appDir: app, stagedDir: staged, backupDir: join(dir, 'backup') }), /data\//);
    rmSync(join(staged, 'data'), { recursive: true });
    rmSync(join(staged, '心哥成片台.exe'));
    await assert.rejects(
      applyUpdate({ appDir: app, stagedDir: staged, backupDir: join(dir, 'backup') }), /心哥成片台\.exe/);
    assert.equal(readFileSync(join(app, '心哥成片台.exe'), 'utf8'), 'exe-old', 'nothing changed');
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

function fakeFetchFor(candidate, zipBytes, { corrupt = false } = {}) {
  const hex = createHash('sha256').update(zipBytes).digest('hex');
  return async (url) => {
    if (url === candidate.sha256.url) {
      return new Response(`${corrupt ? 'b'.repeat(64) : hex}  ${candidate.zip.name}\n`, { status: 200 });
    }
    if (url === candidate.zip.url) return new Response(zipBytes, { status: 200 });
    return new Response('nope', { status: 404 });
  };
}

test('download verifies SHA-256 before staging; a bad hash stages nothing', async () => {
  const dir = scratch();
  try {
    const zipBytes = Buffer.from('fake-zip-bytes');
    const candidate = selectRelease([release('0.6.2')], '0.6.1');
    candidate.zip.size = zipBytes.length;
    const extractImpl = async (zipPath, stagedDir) => {
      mkdirSync(join(stagedDir, 'resources'), { recursive: true });
      writeFileSync(join(stagedDir, '心哥成片台.exe'), 'exe-new');
      writeFileSync(join(stagedDir, 'resources', 'app.asar'), 'asar-new');
    };
    const staged = await downloadAndStage({
      candidate, updateDir: join(dir, 'data', 'update'),
      fetchImpl: fakeFetchFor(candidate, zipBytes), extractImpl,
    });
    assert.equal(readFileSync(join(staged.stagedDir, '心哥成片台.exe'), 'utf8'), 'exe-new');

    const bad = selectRelease([release('0.6.3')], '0.6.1');
    bad.zip.size = zipBytes.length;
    await assert.rejects(downloadAndStage({
      candidate: bad, updateDir: join(dir, 'data', 'update'),
      fetchImpl: fakeFetchFor(bad, zipBytes, { corrupt: true }), extractImpl,
    }), /SHA-256/);
    assert.equal(existsSync(join(dir, 'data', 'update', '0.6.3', 'staged')), false);
    assert.equal(existsSync(join(dir, 'data', 'update', '0.6.3', bad.zip.name)), false, 'bad download deleted');
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test('controller: check prompts with notes, download readies, restart installs via the outside updater', async () => {
  const dir = scratch();
  try {
    const appDir = join(dir, 'app');
    const dataDir = join(appDir, 'data', 'user-data');
    mkdirSync(join(dataDir, 'logs'), { recursive: true });
    const zipBytes = Buffer.from('fake-zip-bytes');
    const rel = release('0.6.2');
    rel.assets[0].size = zipBytes.length;
    const candidate = selectRelease([rel], '0.6.1');
    const assetFetch = fakeFetchFor(candidate, zipBytes);
    const fetchImpl = async (url, options) => (String(url).includes('api.github.com')
      ? new Response(JSON.stringify([rel]), { status: 200, headers: { etag: '"x"' } })
      : assetFetch(url, options));
    const dialogs = [];
    const answers = [0, 0]; /* 立即更新, then 立即重启更新 */
    const spawned = [];
    let quit = false;
    let beforeInstall = false;
    const updates = createXingeUpdates({
      version: '0.6.1', appDir, dataDir, resourcesPath: join(appDir, 'resources'),
      fetchImpl,
      showMessage: async (options) => { dialogs.push(options); return { response: answers.shift() ?? 1 }; },
      openExternal: async () => {},
      prepareRestart: async () => ({ ok: true }),
      beforeInstall: async () => { beforeInstall = true; },
      quit: () => { quit = true; },
      spawnImpl: (command, args, options) => { spawned.push({ command, args, options }); return { unref() {} }; },
      extractImpl: async (zipPath, stagedDir) => {
        mkdirSync(join(stagedDir, 'resources'), { recursive: true });
        writeFileSync(join(stagedDir, '心哥成片台.exe'), 'exe-new');
        writeFileSync(join(stagedDir, 'resources', 'app.asar'), 'asar-new');
      },
    });
    const state = await updates.check();
    assert.equal(state.status, 'available');
    assert.equal(state.availableVersion, '0.6.2');
    /* the prompt chain (dialog -> download -> ready dialog -> install) runs async */
    for (let i = 0; i < 100 && !quit; i += 1) await new Promise((done) => setTimeout(done, 20));
    /* quit() fires inside install(); let the prompt chain unwind fully so no
       async work is still running when the test (and its scratch dir) ends */
    await new Promise((done) => setTimeout(done, 100));
    assert.equal(dialogs[0].message, '发现新版本 v0.6.2');
    assert.ok(dialogs[0].detail.includes('更新说明'), 'release notes shown');
    assert.ok(dialogs[0].buttons.includes('立即更新') && dialogs[0].buttons.includes('手动下载'));
    assert.equal(beforeInstall, true);
    assert.equal(quit, true);
    assert.equal(spawned.length, 1);
    assert.ok(spawned[0].command.endsWith(join('runtime', 'node', 'node.exe')), 'bundled Node runs the updater');
    assert.ok(!spawned[0].args[0].startsWith(appDir), 'updater copied outside the app folder');
    assert.ok(spawned[0].args.includes('--app-dir') && spawned[0].args.includes(appDir));
    updates.close();
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test('心哥API key entry: fixed keys URL, three steps, on every key/contact surface', () => {
  const links = read('../../../packages/openfilm/studio/ui/src/lib/product-links.ts');
  assert.ok(links.includes("apiKeys: 'https://xingeapi.traesite.cn/dashboard.html#keys'"));
  const entry = read('../../../packages/openfilm/studio/ui/src/components/XingeApiKeyEntry.tsx');
  assert.ok(entry.includes('XINGE_CONTACT.apiKeys'));
  assert.ok(entry.includes('data-xinge-api-key-entry'));
  assert.ok(entry.includes("t('settings.providers.xingeApi.action')"));
  assert.ok(entry.includes("t('settings.providers.xingeApi.steps')"));
  assert.ok(!entry.includes('?key=') && !entry.includes('apiKey='), 'no key in the URL');
  for (const [file, marker] of [
    ['../../../packages/openfilm/studio/ui/src/components/settings/ModelsSection.tsx', '<XingeApiKeyEntry />'],
    ['../../../packages/openfilm/studio/ui/src/components/settings/AgentsSection.tsx', '<XingeApiKeyEntry />'],
    ['../../../packages/openfilm/studio/ui/src/components/settings/CustomServices.tsx', '<XingeApiKeyEntry compact />'],
    ['../../../packages/openfilm/studio/ui/src/components/ProjectsSidebar.tsx', 'XINGE_CONTACT.apiKeys'],
    ['../../../packages/openfilm/studio/ui/src/components/AppMenu.tsx', 'XINGE_CONTACT.apiKeys'],
  ]) {
    assert.ok(read(file).includes(marker), `${file} shows the entry`);
  }
  const en = read('../../../packages/openfilm/studio/ui/src/i18n/en.ts');
  const zh = read('../../../packages/openfilm/studio/ui/src/i18n/zh-CN.ts');
  assert.ok(en.includes("action: 'Register / get an API key'"));
  assert.ok(zh.includes("action: '注册 / 获取 API Key'"));
  assert.ok(zh.includes('注册登录 → 创建 API 密钥并充值 → 回来粘贴 Key'));
  /* third-party provider cards keep their own get-key links, not 心哥API */
  const providers = read('../../../packages/openfilm/studio/ui/src/components/settings/ProvidersSection.tsx');
  assert.ok(!providers.includes('XingeApiKeyEntry') && !providers.includes('apiKeys'));
});

test('folder-version wiring: no electron-updater feed, no NSIS, identity kept', () => {
  const updates = read('./updates.mjs');
  assert.ok(updates.includes('createXingeUpdates'));
  assert.ok(updates.includes("productName === '心哥成片台'"));
  const core = read('./xinge-update-core.mjs');
  assert.ok(core.includes("XINGE_REPO = 'WuXin1990/XinGeFilm'"));
  assert.ok(!core.includes('openfilm/openfilm'));
  const release = read('../scripts/release.mjs');
  assert.ok(release.includes('publish: FEED ?'));
  assert.ok(release.includes("'cn.xinge.film'"));
  assert.ok(release.includes("schemes: [preview ? 'xingefilm-preview' : 'xingefilm']"));
});
