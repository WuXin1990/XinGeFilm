import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCommandJson, tarballName, withoutPackLifecycleScripts } from './pack-output.mjs';

/* Node 22's npm 10 runs the openfilm package's `prepare` (vite build) during
   `npm pack --dry-run --ignore-scripts --json`, so Vite's log precedes the
   JSON listing on stdout. This is that shape, trimmed. */
const viteLog = [
  'vite v7.3.8 building client environment for production...',
  'transforming...',
  '✓ 1234 modules transformed.',
  'rendering chunks...',
  'studio/ui/dist/index.html  1.23 kB │ gzip: 0.45 kB',
  '✓ built in 12.34s',
].join('\n');

test('parseCommandJson finds the npm pack listing after the Vite build log', () => {
  const listing = [{ name: 'openfilm', version: '0.6.1', files: [{ path: 'package.json' }, { path: 'studio/ui/dist/index.html' }] }];
  const output = `${viteLog}\n${JSON.stringify(listing, null, 2)}\n`;
  assert.deepEqual(parseCommandJson(output, 'npm pack --dry-run --json output'), listing);
});

test('parseCommandJson parses clean JSON and tolerates trailing output', () => {
  assert.deepEqual(parseCommandJson('[{"name":"@openfilm/desktop"}]\n'), [{ name: '@openfilm/desktop' }]);
  assert.deepEqual(parseCommandJson('{"a":1}\nsome later log line\n'), { a: 1 });
});

test('parseCommandJson is not fooled by brackets in log lines or strings', () => {
  const output = `[vite] building [production]\n[{"path":"a[b].json","note":"}] not the end"}]\n`;
  assert.deepEqual(parseCommandJson(output), [{ path: 'a[b].json', note: '}] not the end' }]);
});

test('parseCommandJson throws with a preview when there is no JSON', () => {
  assert.throws(() => parseCommandJson(`${viteLog}\n`, 'npm pack output'), /Could not parse JSON from npm pack output\. Output began: vite v7/);
  assert.throws(() => parseCommandJson(''), /Output began: \(empty\)/);
});

test('tarballName takes the .tgz line after lifecycle output', () => {
  assert.equal(tarballName(`${viteLog}\nopenfilm-0.6.1.tgz\n`), 'openfilm-0.6.1.tgz');
  assert.throws(() => tarballName(viteLog), /did not print a tarball filename/);
});

test('withoutPackLifecycleScripts removes only pack/publish lifecycle scripts', () => {
  const manifest = {
    name: 'openfilm',
    version: '0.6.1',
    scripts: {
      'build:ui': 'vite build --config studio/ui/vite.config.ts',
      prepare: 'npm run build:ui',
      prepack: 'node scripts/product.mjs official && node scripts/bundle-plugins.mjs',
      postpack: 'node scripts/product.mjs restore && node scripts/bundle-plugins.mjs --clean',
      prepublishOnly: 'node ../../scripts/check-pack.mjs',
      test: 'node --test',
    },
  };
  const staged = withoutPackLifecycleScripts(manifest);
  assert.deepEqual(staged.scripts, {
    'build:ui': 'vite build --config studio/ui/vite.config.ts',
    test: 'node --test',
  });
  assert.equal(staged.name, 'openfilm');
  /* the source manifest is not mutated */
  assert.equal(manifest.scripts.prepare, 'npm run build:ui');
});
