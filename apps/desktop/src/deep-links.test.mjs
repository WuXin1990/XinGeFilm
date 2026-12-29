import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bridgeSchemeOf, createLinks, linkFromArgv, parseBridgeLink, parseLink, schemeOf } from './deep-links.mjs';

test('only openfilm://community/<owner>/<name> is taken, strictly', () => {
  assert.deepEqual(parseLink('openfilm://community/openfilm/replicate'), { kind: 'community', uid: 'openfilm/replicate' });
  assert.deepEqual(parseLink('openfilm://community/some-one/my.skill_2'), { kind: 'community', uid: 'some-one/my.skill_2' });
  for (const bad of ['https://community/a/b', 'openfilm://community/a', 'openfilm://community/a/b/c', 'openfilm://settings/a/b',
    'openfilm://community/../etc', 'openfilm://community/a/%2e%2e', 'openfilm://community/-a/b', `openfilm://community/a/${'x'.repeat(80)}`, 42, null]) {
    assert.equal(parseLink(bad), null, String(bad));
  }
});

test('a link is found among a process\'s arguments, kept until the page takes it once, or sent when it is up', () => {
  assert.equal(linkFromArgv(['/app', '--flag', 'openfilm://community/a/b']), 'openfilm://community/a/b');
  assert.equal(linkFromArgv(['/app', '--flag', 'OPENFILM://community/a/b']), 'OPENFILM://community/a/b');
  assert.deepEqual(parseLink('OPENFILM://community/a/b'), { kind: 'community', uid: 'a/b' });
  assert.equal(linkFromArgv(['/app']), null);
  const sent = [];
  let up = false;
  const links = createLinks({ send: (link) => (up ? (sent.push(link), true) : false) });
  links.came('openfilm://community/a/b');
  links.came('openfilm://evil');
  assert.deepEqual(links.take(), { kind: 'community', uid: 'a/b' });
  assert.equal(links.take(), null);
  up = true;
  links.came('openfilm://community/c/d');
  assert.deepEqual(sent, [{ kind: 'community', uid: 'c/d' }]);
  assert.equal(links.take(), null);
});

test('openfilm:// is the installed OpenFilm\'s alone; every other app takes a scheme of its own, the bench none', () => {
  assert.equal(schemeOf('release', 'dev.openfilm.desktop'), 'openfilm');
  assert.equal(schemeOf('dev', 'dev.openfilm.desktop.dev'), 'openfilm-dev');
  assert.equal(schemeOf('dev', 'dev.openfilm.desktop.dev.sound'), 'openfilm-dev-sound');
  assert.equal(schemeOf('preview', 'dev.openfilm.desktop.preview'), 'openfilm-preview');
  assert.equal(schemeOf('bench', 'dev.openfilm.desktop.bench'), null);
  /* OpenFilm Dev takes its own links, never openfilm.dev's */
  assert.deepEqual(parseLink('openfilm-dev://community/a/b', 'openfilm-dev'), { kind: 'community', uid: 'a/b' });
  assert.equal(parseLink('openfilm://community/a/b', 'openfilm-dev'), null);
  assert.equal(parseLink('openfilm://community/a/b', null), null);
  assert.equal(linkFromArgv(['/app', 'openfilm://community/a/b'], 'openfilm-dev'), null);
  assert.equal(linkFromArgv(['/app', 'openfilm-dev://community/a/b'], 'openfilm-dev'), 'openfilm-dev://community/a/b');
  assert.equal(linkFromArgv(['/app', 'OPENFILM-DEV://community/a/b'], 'openfilm-dev'), 'OPENFILM-DEV://community/a/b');
  const sent = [];
  const links = createLinks({ send: (link) => (sent.push(link), true) }, 'openfilm-dev');
  links.came('openfilm://community/a/b');
  links.came('openfilm-dev://community/c/d');
  assert.deepEqual(sent, [{ kind: 'community', uid: 'c/d' }]);
});

test('xingefilm://open takes an absolute project folder and a uuid token, strictly', () => {
  const token = '3f8a2c1e-1234-4abc-9def-0123456789ab';
  assert.deepEqual(
    parseBridgeLink(`xingefilm://open?project=${encodeURIComponent('C:\\Users\\wu\\XinGeFilm Projects\\漫剧一集')}&token=${token}`),
    { kind: 'bridge-open', project: 'C:\\Users\\wu\\XinGeFilm Projects\\漫剧一集', token });
  assert.deepEqual(
    parseBridgeLink(`xingefilm://open?project=${encodeURIComponent('/Users/wu/XinGeFilm Projects/ep1')}&token=${token.toUpperCase()}`),
    { kind: 'bridge-open', project: '/Users/wu/XinGeFilm Projects/ep1', token });
  for (const bad of [
    `xingefilm://open?project=${encodeURIComponent('relative/folder')}&token=${token}`,
    `xingefilm://open?project=${encodeURIComponent('C:\\a')}`,
    `xingefilm://open?project=${encodeURIComponent('C:\\a')}&token=not-a-uuid`,
    `xingefilm://settings?project=${encodeURIComponent('C:\\a')}&token=${token}`,
    `xingefilm://open/extra?project=${encodeURIComponent('C:\\a')}&token=${token}`,
    `https://open?project=${encodeURIComponent('C:\\a')}&token=${token}`,
    `xingefilm://open?project=${encodeURIComponent(`C:\\${'x'.repeat(1200)}`)}&token=${token}`,
    42, null]) {
    assert.equal(parseBridgeLink(bad), null, String(bad));
  }
});

test('xingefilm:// is the installed 心哥成片台\'s alone; every other app takes a bridge scheme of its own, the bench none', () => {
  const token = '3f8a2c1e-1234-4abc-9def-0123456789ab';
  assert.equal(bridgeSchemeOf('release', 'dev.openfilm.desktop'), 'xingefilm');
  assert.equal(bridgeSchemeOf('preview', 'dev.openfilm.desktop.preview'), 'xingefilm-preview');
  assert.equal(bridgeSchemeOf('dev', 'dev.openfilm.desktop.dev'), 'xingefilm-dev');
  assert.equal(bridgeSchemeOf('dev', 'dev.openfilm.desktop.dev.sound'), 'xingefilm-dev-sound');
  assert.equal(bridgeSchemeOf('bench', 'dev.openfilm.desktop.bench'), null);
  const link = `xingefilm-dev://open?project=${encodeURIComponent('/tmp/ep1')}&token=${token}`;
  assert.deepEqual(parseBridgeLink(link, 'xingefilm-dev'), { kind: 'bridge-open', project: '/tmp/ep1', token });
  assert.equal(parseBridgeLink(link.replace('xingefilm-dev', 'xingefilm'), 'xingefilm-dev'), null);
  assert.equal(parseBridgeLink(link, null), null);
  assert.equal(linkFromArgv(['/app', link], 'xingefilm-dev'), link);
});
