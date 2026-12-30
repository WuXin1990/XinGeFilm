import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');

test('the embedded WeChat QR is exactly the approved 926x926 asset (sha256)', () => {
  const src = read('../../../packages/openfilm/studio/ui/src/assets/xinge-wechat-qr.ts');
  const chunks = [...src.matchAll(/^ {2}'([A-Za-z0-9+/=]+)',$/gm)].map((m) => m[1]);
  assert.ok(chunks.length > 100, 'base64 chunks present');
  const png = Buffer.from(chunks.join(''), 'base64');
  assert.equal(createHash('sha256').update(png).digest('hex'),
    '18618ac1e1ea65bfc7ef1ab8cdb6732509a264a2b6abd34ac4f17fffefc1fee6');
  assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 'PNG signature');
  assert.equal(png.readUInt32BE(16), 926, 'width');
  assert.equal(png.readUInt32BE(20), 926, 'height');
});

test('contact entries are 心哥\'s, with no original account/community/download/update links', () => {
  const links = read('../../../packages/openfilm/studio/ui/src/lib/product-links.ts');
  assert.ok(links.includes('心哥｜一个人做AI漫剧'));
  assert.ok(links.includes('https://xingeapi.traesite.cn'));
  assert.ok(links.includes('https://github.com/WuXin1990'));
  for (const banned of ['openfilm.dev', 'discord.gg', 'douyin.com/user', 'xiaohongshu.com', 'bilibili.com', 'instagram.com', 'youtube.com/@']) {
    assert.ok(!links.includes(banned), banned);
  }
  const sidebar = read('../../../packages/openfilm/studio/ui/src/components/ProjectsSidebar.tsx');
  assert.ok(sidebar.includes('XINGE_WECHAT_QR') && sidebar.includes('data-projects-contact'));
  const menu = read('../../../packages/openfilm/studio/ui/src/components/AppMenu.tsx');
  assert.ok(menu.includes('XINGE_WECHAT_QR') && menu.includes('data-xinge-contact'));
});

test('release identity: 心哥 name/appId/protocol, folder target, no upstream feed', () => {
  const release = read('../scripts/release.mjs');
  assert.ok(release.includes("'心哥成片台'"));
  assert.ok(release.includes("'cn.xinge.film'"));
  assert.ok(release.includes("schemes: [preview ? 'xingefilm-preview' : 'xingefilm']"));
  assert.ok(!release.includes("'openfilm']"), 'openfilm:// is never registered');
  assert.ok(release.includes("const winTargets = askedTargets.length ? askedTargets : ['dir'];"));
  assert.ok(!release.includes('product.official.json'));
  assert.ok(!release.includes('https://openfilm.dev'));
});
