// Smoke tests for the NAS modes (fotos, videos, navidadvideo) with a fake media layer, fake NAS listing and fake clock.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const E = require('./load.js');
const { Framebuffer } = require('../js/framebuffer.js');
const { createContext } = require('../js/context.js');
const { Scheduler, Signal, isAbort } = require('../js/scheduler.js');
const { parseBDF } = require('../js/bdf.js');
const S = require('../js/settings.js');
const C = require('../js/catalog.js');
const { FakeClock } = require('./fakeclock.js');

const fonts = {};
['tom-thumb', '5x8', '6x13', '6x13B', '7x14B', '9x18B', '10x20'].forEach(n => { fonts[n] = parseBDF(fs.readFileSync(path.join(__dirname, '..', 'assets', 'fonts', n + '.bdf'), 'utf8')); });
const tick = () => new Promise(r => setImmediate(r));
async function run(clock, ms, step) { step = step || 100; for (let t = 0; t < ms; t += step) { clock.advance(step); await tick(); } }
const adapter = clock => ({ now: () => clock.now, setTimeout: clock.setTimeout.bind(clock), clearTimeout: clock.clearTimeout.bind(clock) });
const BASE = 'http://nas:8099/';

function fakeNet(tree, opts) {
  const calls = [];
  return {
    calls,
    getJson(url, ttl) {
      calls.push([url, ttl]);
      if (opts && opts.fail) return Promise.reject(new Error('HTTP 502'));
      const rel = decodeURIComponent(url.replace(BASE, '').replace(/\/$/, ''));
      const node = rel ? rel.split('/').reduce((n, k) => n && n[k], tree) : tree;
      if (!node || typeof node !== 'object') return Promise.reject(new Error('HTTP 404'));
      return Promise.resolve(Object.keys(node).map(k => ({ name: k, type: typeof node[k] === 'object' ? 'directory' : 'file' })));
    }
  };
}

function fakeMedia(opts) {
  opts = opts || {};
  const log = [];
  const m = {
    log, visible: false, cur: null,
    show() { if (!m.visible) log.push('show'); m.visible = true; },
    hide() { log.push('hide'); m.visible = false; if (m.cur) { m.cur.end('stopped'); m.cur = null; } },
    blank() { log.push('blank'); },
    showImage(url, rot) {
      log.push('img ' + url.replace(BASE, '') + ' ' + rot);
      return opts.failImage && opts.failImage(url) ? Promise.reject(new Error('image error')) : Promise.resolve();
    },
    playVideo(url, o) {
      log.push('video ' + url.replace(BASE, '') + (o && o.muted ? ' muted' : ''));
      if (opts.failVideo && opts.failVideo(url)) return Promise.reject(new Error('video error'));
      let end, fail;
      const ended = new Promise((a, b) => { end = a; fail = b; });
      ended.catch(() => {});
      const h = { url, ended, end, fail, stop() { log.push('stop'); end('stopped'); } };
      m.cur = h;
      return Promise.resolve(h);
    },
    pauseVideo() { log.push('pause'); },
    resumeVideo() { log.push('resume'); }
  };
  return m;
}

function fakeAudio() {
  const log = [];
  return { log, setTrack: n => log.push('track ' + n), suspend: () => log.push('suspend'), resume: () => log.push('resume') };
}

function harness(id, cfgOver, opts) {
  opts = opts || {};
  const clock = new FakeClock();
  const sch = new Scheduler({ clock: adapter(clock), getEnabled: () => [], getPauseSeconds: () => 0, getOrder: () => 'shuffle', runWidget: async () => {} });
  sch.pinned = !!opts.pinned;
  const signal = new Signal();
  const control = { signal, sleep: ms => sch.sleep(ms, signal), wait: ms => sch.wait(ms, signal), activeNow: () => sch.activeNow(), isPaused: () => sch.paused, isPinned: () => sch.pinned };
  const fb = new Framebuffer(192, 101);
  const texts = [];
  const orig = fb.drawText.bind(fb);
  fb.drawText = function (font, text) { texts.push(text); return orig.apply(null, arguments); };
  const media = 'media' in opts ? opts.media : fakeMedia(opts.mediaOpts);
  const audio = fakeAudio();
  const net = opts.net || fakeNet(opts.tree || {}, opts.netOpts);
  const cfg = Object.assign({}, S.defaults().widgets[id].config, cfgOver || {});
  const ctx = createContext({ fb, fonts, cfg, control, net, media, audio, nasUrl: 'nasUrl' in opts ? opts.nasUrl : BASE, rng: () => 0.5 });
  let done = false, err = null;
  const p = E.widgets[id].run(ctx).then(() => { done = true; }, e => { if (!isAbort(e)) err = e; done = true; });
  return { clock, sch, fb, texts, media, audio, net, signal, p, isDone: () => done, err: () => err };
}

const PHOTOS = { Fotos: { 'a.jpg': 1, 'b.png': 1, 'c.jpg': 1, 'nota.txt': 1, sub: { 'd.jpg': 1 } } };
const VIDEOS = { Videos: { 'uno.mp4': 1, 'dos.mov': 1, 'leeme.txt': 1 }, Navidad: { 'nieve.mp4': 1, 'arbol.webm': 1 } };
const imgs = h => h.media.log.filter(l => l.startsWith('img '));
const vids = h => h.media.log.filter(l => l.startsWith('video '));

test('catalog: the three NAS modes (Entretenimiento, network, off by default) and their fields', () => {
  const f = C.byId('fotos'), v = C.byId('videos'), n = C.byId('navidadvideo');
  [f, v, n].forEach(w => {
    assert.ok(w && w.category === 'Entretenimiento' && w.network === true && w.def_enabled === false, w && w.id);
    assert.ok(E.widgets[w.id] && typeof E.widgets[w.id].run === 'function');
    const d = w.fields.find(x => x.key === 'duration');
    assert.deepStrictEqual([d.label, d.def, d.min, d.max], ['Duración de la visita (segundos)', 120, 10, 3600]);
    assert.strictEqual(w.fields.find(x => x.key === 'folder').type, 'folder');
    assert.strictEqual(w.fields.find(x => x.key === 'include_subfolders').def, true);
    assert.deepStrictEqual(w.fields.find(x => x.key === 'order').options.map(o => o.label), ['Al azar', 'En orden']);
  });
  assert.strictEqual(f.name, 'Fotos familiares');
  assert.deepStrictEqual(['def', 'min', 'max'].map(k => f.fields.find(x => x.key === 'seconds_per_photo')[k]), [8, 3, 120]);
  assert.strictEqual(v.name, 'Videos familiares');
  const spv = v.fields.find(x => x.key === 'seconds_per_video');
  assert.deepStrictEqual([spv.label, spv.def, spv.min, spv.max, spv.help], ['Segundos por video', 0, 0, 600, '0 = el video completo.']);
  assert.deepStrictEqual(v.fields.find(x => x.key === 'sound').options.map(o => [o.value, o.label]), [['video', 'Audio del video'], ['mute', 'Sin sonido']]);
  assert.strictEqual(v.fields.find(x => x.key === 'sound').def, 'video');
  assert.strictEqual(n.name, 'Navidad en video');
  assert.strictEqual(n.fields.find(x => x.key === 'folder').def, 'Navidad');
  assert.strictEqual(n.fields.find(x => x.key === 'sound').def, 'video');
  assert.ok(/Pexels|Pixabay/.test(n.description));
  assert.strictEqual(E.widgets.videos.run === E.widgets.navidadvideo.run, false, 'two registrations');
});

test('not configured: "Configurá el Servidor NAS" on the LED grid, media never shown, then returns', async () => {
  for (const id of ['fotos', 'videos', 'navidadvideo']) {
    const h = harness(id, {}, { nasUrl: '' });
    await run(h.clock, 10000);
    assert.strictEqual(h.isDone(), true, id);
    assert.strictEqual(h.err(), null);
    assert.ok(h.texts.includes('Configurá el Servidor NAS'), id + ': ' + [...new Set(h.texts)].join('|'));
    assert.ok(!h.media.log.includes('show'));
    assert.deepStrictEqual(h.net.calls, []);
  }
});

test('NAS unreachable -> offline screen titled NAS; empty folder -> "Sin fotos en /Fotos" / "Sin videos en /Navidad"', async () => {
  const off = harness('fotos', { folder: 'Fotos' }, { netOpts: { fail: true } });
  await run(off.clock, 10000);
  assert.strictEqual(off.isDone(), true);
  assert.ok(off.texts.includes('NAS') && off.texts.includes('Sin conexión'));
  assert.ok(!off.media.log.includes('show'));
  E.nasMedia._reset();
  const empty = harness('fotos', { folder: '/Fotos/' }, { tree: { Fotos: { 'x.txt': 1 } } });
  await run(empty.clock, 10000);
  assert.ok(empty.texts.includes('Sin fotos en') && empty.texts.includes('/Fotos'), [...new Set(empty.texts)].join('|'));
  const ev = harness('navidadvideo', {}, { tree: { Navidad: { 'foto.jpg': 1 } } });
  await run(ev.clock, 10000);
  assert.ok(ev.texts.includes('Sin videos en') && ev.texts.includes('/Navidad'));
  assert.strictEqual(ev.isDone(), true);
});

test('fotos: shows the photos in order every "seconds per photo" until the visit ends; the cursor survives visits', async () => {
  E.nasMedia._reset();
  const cfg = { folder: 'Fotos', order: 'sequence', seconds_per_photo: 3, duration: 10 };
  const h = harness('fotos', cfg, { tree: PHOTOS });
  await run(h.clock, 2000);
  assert.deepStrictEqual(imgs(h), ['img Fotos/a.jpg 0'], 'rotation 0 (no EXIF in Node)');
  assert.strictEqual(h.media.visible, true);
  await run(h.clock, 12000);
  assert.strictEqual(h.isDone(), true);
  assert.deepStrictEqual(imgs(h), ['img Fotos/a.jpg 0', 'img Fotos/b.png 0', 'img Fotos/c.jpg 0', 'img Fotos/sub/d.jpg 0']);
  assert.strictEqual(h.media.log[h.media.log.length - 1], 'hide', 'media hidden at the end of the visit');
  assert.ok(h.net.calls.every(c => c[1] === 60000), 'listings cached 1 min: new uploads show up quickly');
  const again = harness('fotos', cfg, { tree: PHOTOS });
  await run(again.clock, 1000);
  assert.deepStrictEqual(imgs(again), ['img Fotos/a.jpg 0'], 'wraps to the first after the last');
  assert.deepStrictEqual(again.net.calls, [], 'collected list reused from the cache');
  const flat = harness('fotos', Object.assign({}, cfg, { include_subfolders: false, order: 'random' }), { tree: PHOTOS });
  await run(flat.clock, 12000);
  assert.ok(imgs(flat).every(l => !/sub\//.test(l)) && imgs(flat).length === 4);
});

test('fotos: a broken photo is skipped; 5 broken in a row -> error message and the mode ends', async () => {
  E.nasMedia._reset();
  const h = harness('fotos', { folder: 'Fotos', order: 'sequence', seconds_per_photo: 3, duration: 10, include_subfolders: false },
    { tree: PHOTOS, mediaOpts: { failImage: u => /b\.png/.test(u) } });
  await run(h.clock, 4000);
  assert.deepStrictEqual(imgs(h).slice(0, 3), ['img Fotos/a.jpg 0', 'img Fotos/b.png 0', 'img Fotos/c.jpg 0']);
  E.nasMedia._reset();
  const bad = harness('fotos', { folder: 'Fotos', duration: 60 }, { tree: PHOTOS, mediaOpts: { failImage: () => true } });
  await run(bad.clock, 10000);
  assert.strictEqual(bad.isDone(), true);
  assert.strictEqual(imgs(bad).length, 5);
  assert.ok(bad.texts.includes('No se pudieron mostrar') || bad.texts.some(t => /No se pudieron/.test(t)), [...new Set(bad.texts)].join('|'));
});

test('videos (Audio del video): music suspended while playing, videos play in order unmuted, fade to black between them', async () => {
  E.nasMedia._reset();
  const h = harness('videos', { folder: 'Videos', order: 'sequence', duration: 300 }, { tree: VIDEOS });
  await run(h.clock, 500);
  assert.deepStrictEqual(h.audio.log, ['suspend']);
  assert.deepStrictEqual(vids(h), ['video Videos/dos.mov']);
  h.media.cur.end('ended');
  await run(h.clock, 1500);
  assert.deepStrictEqual(vids(h), ['video Videos/dos.mov', 'video Videos/uno.mp4']);
  const i = h.media.log.indexOf('blank');
  assert.ok(i > 0 && i < h.media.log.lastIndexOf('video Videos/uno.mp4'), 'blank before the next video');
  // skip (next) while playing: media hidden, music resumed
  h.signal.abort();
  await h.p;
  assert.strictEqual(h.err(), null);
  assert.strictEqual(h.media.visible, false);
  assert.deepStrictEqual(h.audio.log, ['suspend', 'resume']);
});

test('videos: "seconds per video" cuts long clips; pause pauses the video and freezes the clocks; visit end resumes music', async () => {
  E.nasMedia._reset();
  const h = harness('videos', { folder: 'Videos', order: 'sequence', seconds_per_video: 5, duration: 20 }, { tree: VIDEOS });
  await run(h.clock, 3000);
  h.sch.pause();
  await run(h.clock, 20000);
  assert.ok(h.media.log.includes('pause'), 'video paused with the banner');
  assert.strictEqual(vids(h).length, 1, 'no new video while paused');
  h.sch.resume();
  await run(h.clock, 500);
  assert.ok(h.media.log.includes('resume'));
  await run(h.clock, 3000);
  assert.strictEqual(vids(h).length, 2, 'first video cut after 5 s of playback');
  await run(h.clock, 30000);
  assert.strictEqual(h.isDone(), true, 'visit of 20 s over');
  assert.deepStrictEqual(h.audio.log, ['suspend', 'resume']);
  assert.strictEqual(h.media.visible, false);
});

test('videos: failing videos are skipped; 5 in a row -> message; a mid-play error counts too', async () => {
  E.nasMedia._reset();
  const h = harness('videos', { folder: 'Videos', order: 'sequence', duration: 300, sound: 'mute' }, { tree: VIDEOS, mediaOpts: { failVideo: () => true } });
  await run(h.clock, 10000);
  assert.strictEqual(h.isDone(), true);
  assert.strictEqual(vids(h).length, 5);
  assert.ok(vids(h).every(v => / muted$/.test(v)), 'Sin sonido: muted');
  assert.ok(h.texts.some(t => /No se pudieron/.test(t)));
  assert.deepStrictEqual(h.audio.log, ['suspend', 'resume'], 'the music stops while videos play, even muted ones');
  E.nasMedia._reset();
  const m = harness('videos', { folder: 'Videos', order: 'sequence', duration: 300, sound: 'mute' }, { tree: VIDEOS });
  await run(m.clock, 500);
  m.media.cur.fail(new Error('video stalled'));
  await run(m.clock, 1500);
  assert.strictEqual(vids(m).length, 2, 'moves on after a stall');
  m.signal.abort(); await m.p;
});

test('navidadvideo: music stopped, clips with their own audio from /Navidad; pinned keeps going past the visit', async () => {
  E.nasMedia._reset();
  const h = harness('navidadvideo', { order: 'sequence', duration: 10 }, { tree: VIDEOS, pinned: true });
  await run(h.clock, 500);
  assert.deepStrictEqual(h.audio.log, ['suspend']);
  assert.deepStrictEqual(vids(h), ['video Navidad/arbol.webm']);
  for (let k = 0; k < 3; k++) { h.media.cur.end('ended'); await run(h.clock, 1500); }
  await run(h.clock, 30000);
  assert.strictEqual(h.isDone(), false, 'pinned: still running after the visit length');
  assert.deepStrictEqual(vids(h).slice(0, 4), ['video Navidad/arbol.webm', 'video Navidad/nieve.mp4', 'video Navidad/arbol.webm', 'video Navidad/nieve.mp4']);
  h.sch.pinned = false;
  await run(h.clock, 2000);
  assert.strictEqual(h.isDone(), true, 'unpinned: the visit ends');
  assert.strictEqual(h.media.visible, false);
  assert.deepStrictEqual(h.audio.log, ['suspend', 'resume']);
});

test('no media layer (old page) -> message instead of a crash', async () => {
  const h = harness('fotos', {}, { media: null, tree: PHOTOS });
  await run(h.clock, 10000);
  assert.strictEqual(h.isDone(), true);
  assert.strictEqual(h.err(), null);
});
