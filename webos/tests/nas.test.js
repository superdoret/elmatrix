const test = require('node:test');
const assert = require('node:assert');
require('./load.js');
const N = require('../js/nas.js');

function seeded(seed) { return () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; }; }

test('normalizeBase: http/https only, adds the trailing slash, scheme-less hosts get http://', () => {
  assert.strictEqual(N.normalizeBase('http://192.168.18.10:8099'), 'http://192.168.18.10:8099/');
  assert.strictEqual(N.normalizeBase('  https://nas.local/media/ '), 'https://nas.local/media/');
  assert.strictEqual(N.normalizeBase('HTTP://NAS:8099///'), 'HTTP://NAS:8099/');
  assert.strictEqual(N.normalizeBase('192.168.18.10:8099'), 'http://192.168.18.10:8099/');
  ['', null, undefined, 'ftp://nas/', 'javascript:alert(1)', 'http://', 'http:// bad host/', 'file:///etc', 'http://a b'].forEach(v =>
    assert.strictEqual(N.normalizeBase(v), '', String(v)));
});

test('cleanPath: relative, no dot segments, no empty segments', () => {
  assert.strictEqual(N.cleanPath('/Fotos//2024/'), 'Fotos/2024');
  assert.strictEqual(N.cleanPath('../a/./b/..'), 'a/b');
  assert.strictEqual(N.cleanPath(''), '');
  assert.strictEqual(N.cleanPath(null), '');
  assert.strictEqual(N.cleanPath('Navidad'), 'Navidad');
});

test('joinUrl / dirUrl encode every segment (spaces, accents, #, ?) and keep the slashes', () => {
  const base = 'http://nas:8099/';
  assert.strictEqual(N.joinUrl(base, 'Fotos/Año 2024/a#1?.jpg'), 'http://nas:8099/Fotos/A%C3%B1o%202024/a%231%3F.jpg');
  assert.strictEqual(N.joinUrl('http://nas:8099', '/x/'), 'http://nas:8099/x');
  assert.strictEqual(N.dirUrl(base, ''), 'http://nas:8099/');
  assert.strictEqual(N.dirUrl(base, 'Fotos/Viaje'), 'http://nas:8099/Fotos/Viaje/');
});

test('parseListing: nginx autoindex JSON -> sorted dirs/files, hidden and junk entries dropped', () => {
  const out = N.parseListing([
    { name: 'IMG_10.jpg', type: 'file', mtime: 'x', size: 10 },
    { name: 'IMG_2.jpg', type: 'file', size: 5 },
    { name: '.thumbs', type: 'directory' },
    { name: '.DS_Store', type: 'file' },
    { name: 'zeta', type: 'directory' },
    { name: 'Alfa', type: 'directory' },
    null, 7, 'x', { type: 'file' }, { name: 'link', type: 'other' }
  ]);
  assert.deepStrictEqual(out, { dirs: ['Alfa', 'zeta'], files: ['IMG_2.jpg', 'IMG_10.jpg'] });
  assert.deepStrictEqual(N.parseListing(null), { dirs: [], files: [] });
  assert.deepStrictEqual(N.parseListing({ a: 1 }), { dirs: [], files: [] });
});

test('isImage / isVideo by extension, case-insensitive', () => {
  ['a.jpg', 'b.JPEG', 'c.png', 'd.gif', 'e.webp', 'f.BMP'].forEach(n => assert.ok(N.isImage(n), n));
  ['a.mp4', 'b.M4V', 'c.mov', 'd.webm', 'e.mkv'].forEach(n => assert.ok(N.isVideo(n), n));
  ['a.txt', 'jpg', 'a.jpg.part', 'a.heic', ''].forEach(n => assert.ok(!N.isImage(n), n));
  ['a.avi', 'mp4', 'a.jpg'].forEach(n => assert.ok(!N.isVideo(n), n));
  assert.ok(N.isJpeg('x.JPG') && N.isJpeg('y.jpeg') && !N.isJpeg('z.png'));
});

function fakeTree(tree, failing) {
  const calls = [];
  const getJson = url => {
    calls.push(url);
    const rel = decodeURIComponent(url.replace('http://nas/', '').replace(/\/$/, ''));
    if (failing && failing.includes(rel)) return Promise.reject(new Error('HTTP 403'));
    const node = rel ? rel.split('/').reduce((n, k) => n && n[k], tree) : tree;
    if (!node || typeof node !== 'object') return Promise.reject(new Error('HTTP 404'));
    return Promise.resolve(Object.keys(node).map(k => ({ name: k, type: typeof node[k] === 'object' ? 'directory' : 'file' })));
  };
  return { getJson, calls };
}

test('collect: recursive walk with filter, relative paths, sorted, tolerant of a failing subfolder', async () => {
  const t = fakeTree({ Fotos: { 'b.jpg': 1, 'a.jpg': 1, 'n.txt': 1, '2024': { 'c.png': 1, deep: { 'd.jpg': 1 } }, roto: { 'x.jpg': 1 } } }, ['Fotos/roto']);
  const list = await N.collect(t.getJson, 'http://nas/', 'Fotos', { recursive: true, filter: N.isImage });
  assert.deepStrictEqual(list, ['Fotos/a.jpg', 'Fotos/b.jpg', 'Fotos/2024/c.png', 'Fotos/2024/deep/d.jpg']);
  const flat = await N.collect(t.getJson, 'http://nas/', 'Fotos', { recursive: false, filter: N.isImage });
  assert.deepStrictEqual(flat, ['Fotos/a.jpg', 'Fotos/b.jpg']);
});

test('collect: root failure rejects; maxDepth and maxFiles bound the walk', async () => {
  const t = fakeTree({ a: { b: { c: { d: { e: { f: { 'deep.jpg': 1 } } } } } } });
  await assert.rejects(N.collect(t.getJson, 'http://nas/', 'nope', {}), /404/);
  const shallow = await N.collect(t.getJson, 'http://nas/', '', { recursive: true, maxDepth: 4 });
  assert.deepStrictEqual(shallow, []);
  const deep = await N.collect(t.getJson, 'http://nas/', '', { recursive: true, maxDepth: 6 });
  assert.deepStrictEqual(deep, ['a/b/c/d/e/f/deep.jpg']);
  const many = {}; for (let i = 0; i < 50; i++) many['f' + i + '.jpg'] = 1;
  const t2 = fakeTree({ x: many, y: many });
  const capped = await N.collect(t2.getJson, 'http://nas/', '', { recursive: true, maxFiles: 30 });
  assert.strictEqual(capped.length, 30);
  assert.ok(!t2.calls.some(u => u.endsWith('/y/')), 'stops walking once the cap is reached');
});

test('order random: shuffle bag (every item once per round, no immediate repeat across rounds), memory survives visits', () => {
  const list = ['a', 'b', 'c', 'd', 'e'], mem = {}, rng = seeded(3);
  let last = null;
  for (let round = 0; round < 20; round++) {
    const seen = new Set();
    for (let i = 0; i < list.length; i++) {
      const x = N.order(list, 'random', rng, mem);
      assert.notStrictEqual(x, last); seen.add(x); last = x;
    }
    assert.strictEqual(seen.size, list.length, 'round ' + round);
  }
  // items removed from the folder are never returned again
  const shorter = ['a', 'b'];
  for (let i = 0; i < 10; i++) assert.ok(shorter.includes(N.order(shorter, 'random', rng, mem)));
  assert.strictEqual(N.order([], 'random', rng, mem), null);
  assert.strictEqual(N.order(['solo'], 'random', rng, {}), 'solo');
});

test('order sequence: continues after the last shown item across visits and wraps; unknown last restarts', () => {
  const list = ['a', 'b', 'c'], mem = {};
  assert.deepStrictEqual([1, 2, 3, 4].map(() => N.order(list, 'sequence', null, mem)), ['a', 'b', 'c', 'a']);
  assert.strictEqual(N.order(list, 'sequence', null, mem), 'b', 'a new visit keeps the cursor');
  assert.strictEqual(N.order(['x', 'y'], 'sequence', null, mem), 'x');
  // the last item was deleted but a later one exists: continue from its sorted position
  const m2 = { last: 'b' };
  assert.strictEqual(N.order(['a', 'c', 'd'], 'sequence', null, m2), 'c');
});
