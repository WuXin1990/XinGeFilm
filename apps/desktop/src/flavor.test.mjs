import { test } from 'node:test';
import assert from 'node:assert/strict';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { FLAVORS, devIdentity, flavorName, folderDataDir } from './flavor.mjs';

test('which app this is: packaged, the release unless built as the preview; from source, dev when asked', () => {
  assert.equal(flavorName({}, true, null), 'release');
  assert.equal(flavorName({}, true, 'preview'), 'preview');
  assert.equal(flavorName({ OPENFILM_DESKTOP_FLAVOR: 'dev' }, true, null), 'release', 'a packaged app is never dev');
  assert.equal(flavorName({ OPENFILM_DESKTOP_FLAVOR: 'dev' }, false), 'dev');
  assert.equal(flavorName({}, false), 'release');
});

test('no flavour shares identity, port, home or library with the original OpenFilm or each other', () => {
  const all = [...Object.values(FLAVORS), devIdentity('sound')];
  for (const f of all) {
    assert.match(f.bundleId, /^cn\.xinge\.film(\.|$)/);
    assert.notEqual(f.studioPort, 4747);
    assert.ok(!String(f.studioHome).includes('.openfilm'), f.studioHome);
    assert.ok(!String(f.library).includes(join('OpenFilm', 'Projects')), f.library);
    assert.equal(f.sharedHome, f.studioHome, 'prefs are this app\'s own, never the original\'s');
    assert.ok(f.saved && f.exports && f.skills);
  }
  for (const key of ['productName', 'bundleId', 'studioPort', 'studioHome', 'library']) {
    assert.equal(new Set(all.map((f) => f[key])).size, all.length, key);
  }
  assert.equal(FLAVORS.release.bundleId, 'cn.xinge.film');
  assert.equal(FLAVORS.release.studioPort, 5147);
});

test('the Windows folder version keeps everything in data/ beside the exe', () => {
  assert.equal(folderDataDir('D:\\心哥成片台\\心哥成片台.exe', 'win32', true), 'D:\\心哥成片台\\data');
  assert.equal(folderDataDir('D:\\心哥成片台\\心哥成片台 Preview.exe', 'win32', true, true), 'D:\\心哥成片台\\data-preview');
  assert.equal(folderDataDir('/Applications/心哥成片台.app/Contents/MacOS/心哥成片台', 'darwin', true), null);
  assert.equal(folderDataDir('D:\\dev\\electron.exe', 'win32', false), null, 'from source, no exe-side data');
});

test('a lane of the dev app shares nothing with release, preview, dev or another lane', () => {
  assert.equal(devIdentity(undefined), FLAVORS.dev);
  assert.equal(devIdentity('Not A Name'), FLAVORS.dev);
  const sound = devIdentity('sound');
  const color = devIdentity('color');
  assert.deepEqual(devIdentity('sound'), sound, 'the same lane comes back the same');
  for (const other of [FLAVORS.release, FLAVORS.preview, FLAVORS.dev, color]) {
    assert.notEqual(sound.productName, other.productName);
    assert.notEqual(sound.bundleId, other.bundleId);
    assert.notEqual(sound.studioHome, other.studioHome);
    assert.notEqual(sound.library, other.library);
    assert.ok(Math.abs(sound.studioPort - other.studioPort) >= 3, 'a Studio uses its port and the two after it');
  }
  assert.equal(sound.productName, '心哥成片台 Dev sound');
  assert.ok(sound.studioHome.startsWith(join(homedir(), '.xingefilm-dev-sound')));
});
