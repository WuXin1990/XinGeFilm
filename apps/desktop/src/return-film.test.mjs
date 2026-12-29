import assert from 'node:assert/strict';
import test from 'node:test';
import { buildReturnLink, buildReturnRequest, isReturnFilmPath, pickLatestReturnFilm } from './return-film.mjs';

test('a return film is a rendered video at the root or under exports, never a source asset', () => {
  for (const rel of ['film.mp4', 'exports/final.mov', 'exports/竖屏版.webm', '成片.MP4']) {
    assert.equal(isReturnFilmPath(rel), true, rel);
  }
  for (const rel of ['assets/shot1.mp4', '.openfilm/cache/render/film.mp4', 'scenes/intro.mp4', 'film.txt',
    '../film.mp4', 'exports/../film.mp4', 'exports\\film.mp4', '', null, 42]) {
    assert.equal(isReturnFilmPath(rel), false, String(rel));
  }
});

test('the newest rendered film is the one returned', () => {
  const picked = pickLatestReturnFilm([
    { rel: 'film.mp4', mtimeMs: 100, size: 10 },
    { rel: 'exports/final.mp4', mtimeMs: 300, size: 10 },
    { rel: 'assets/newer-source.mp4', mtimeMs: 999, size: 10 },
    { rel: 'exports/empty.mp4', mtimeMs: 400, size: 0 },
  ]);
  assert.equal(picked.rel, 'exports/final.mp4');
  assert.equal(pickLatestReturnFilm([]), null);
  assert.equal(pickLatestReturnFilm([{ rel: 'assets/a.mp4', mtimeMs: 1, size: 1 }]), null);
});

test('the return request and link carry the agreed fields', () => {
  const token = '123e4567-e89b-12d3-a456-426614174000';
  const request = buildReturnRequest({
    token, createdAt: '2026-12-29T10:00:00.000Z', file: 'exports/final.mp4',
    sha256: 'a'.repeat(64), byteSize: 1234, title: '我的漫剧',
  });
  assert.deepEqual(request, {
    format: 'xinge-bridge-return', version: 1, token, createdAt: '2026-12-29T10:00:00.000Z',
    source: '心哥成片台', file: 'exports/final.mp4', sha256: 'a'.repeat(64), byteSize: 1234, title: '我的漫剧',
  });
  assert.equal(
    buildReturnLink('C:\\Users\\wu\\XinGeFilm Projects\\我的漫剧', token),
    `xingedirector://return?project=${encodeURIComponent('C:\\Users\\wu\\XinGeFilm Projects\\我的漫剧')}&token=${token}`,
  );
});
