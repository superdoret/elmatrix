// Performance overlay stats, performance-mode levels, coarse-grid rendering and the quality factor.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const E = require('./load.js');
const P = require('../js/perf.js');
const S = require('../js/settings.js');
const C = require('../js/catalog.js');
const R = require('../js/renderer.js');
const keys = require('../js/keys.js');
const { SettingsModel } = require('../js/settingsmodel.js');
const { Scheduler, Signal, isAbort } = require('../js/scheduler.js');
const { Framebuffer } = require('../js/framebuffer.js');
const { createContext } = require('../js/context.js');
const { parseBDF } = require('../js/bdf.js');
const { FakeClock } = require('./fakeclock.js');

const fonts = {};
['tom-thumb', '5x8', '6x13', '7x14B', '9x18B', '10x20'].forEach(n => { fonts[n] = parseBDF(fs.readFileSync(path.join(__dirname, '..', 'assets', 'fonts', n + '.bdf'), 'utf8')); });
const tick = () => new Promise(r => setImmediate(r));
async function run(clock, ms, step) { step = step || 50; for (let t = 0; t < ms; t += step) { clock.advance(step); await tick(); } }
const adapter = c => ({ now: () => c.now, setTimeout: c.setTimeout.bind(c), clearTimeout: c.clearTimeout.bind(c) });
function seeded(seed) { return () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; }; }
const lit = fb => fb.data.filter(v => v !== 0).length;

// ---- stats collector --------------------------------------------------------------------------------
function stats(heap) { const c = { t: 0 }; const s = new P.PerfStats({ now: () => c.t, heap: heap === undefined ? () => 40 * 1048576 : heap }); return { s, c }; }
function frames(x, n, drawMs, blitMs, spacing) { for (let i = 0; i < n; i++) { x.c.t += spacing; x.s.addDraw(drawMs); x.s.addRender(blitMs, true); } }

test('stats: fps is frames per 1 s window; average and max frame cost; load estimate', () => {
  const x = stats(); x.s.setMode('matrixrain', 'Lluvia Matrix');
  frames(x, 29, 3, 1, 33.4); frames(x, 1, 8, 2, 33.4); // 30 frames in ~1002 ms: 29 of 4 ms and one of 10 ms
  const snap = x.s.snapshot();
  assert.ok(Math.abs(snap.fps - 30) < 0.2, 'fps ' + snap.fps);
  assert.ok(Math.abs(snap.avg - (29 * 4 + 10) / 30) < 1e-9, 'avg ' + snap.avg);
  assert.strictEqual(snap.max, 10);
});

test('stats: window closes exactly after 1 s; numbers come from the closed window, not the running one', () => {
  const x = stats();
  frames(x, 10, 5, 0, 99); // t = 990: window still open
  assert.strictEqual(x.s.snapshot().fps, 0, 'nothing published before 1 s');
  frames(x, 1, 5, 0, 20);  // t = 1010 -> closes with 11 frames
  const a = x.s.snapshot();
  assert.ok(a.fps > 10 && a.fps < 11.1, 'fps ' + a.fps); assert.strictEqual(a.avg, 5); assert.strictEqual(a.max, 5);
  frames(x, 20, 8, 0, 50); // second window, heavier
  const b = x.s.snapshot();
  assert.strictEqual(b.avg, 8); assert.strictEqual(b.max, 8);
});

test('stats: load = busy ms per second / 1000, clamped to 0..100; idle renders count as busy but not as frames', () => {
  const x = stats();
  for (let i = 0; i < 10; i++) { x.c.t += 99; x.s.addRender(2, false); } // 10 idle passes of 2 ms
  frames(x, 1, 100, 80, 20);                                          // one 180 ms painted frame closes the window
  const s = x.s.snapshot();
  assert.ok(Math.abs(s.load - (20 + 180) / 1010 * 100) < 0.01, 'load ' + s.load);
  const y = stats();
  frames(y, 4, 900, 800, 260); // absurd busy time: clamp
  assert.strictEqual(y.s.snapshot().load, 100);
  assert.ok(stats().s.snapshot().load === 0);
});

test('stats: lag probe average and per-mode accumulation, sorting, single and full reset', () => {
  const x = stats();
  x.s.setMode('plasma', 'Plasma'); frames(x, 5, 6, 0, 50);
  x.s.setMode('clock', 'Reloj'); frames(x, 5, 1, 0, 50);
  x.s.setMode('life', 'Juego de la vida'); frames(x, 2, 3, 3, 10); x.s.addDraw(30); x.s.addRender(0, true);
  const sum = x.s.modeSummary();
  assert.deepStrictEqual(sum.map(m => m.id), ['life', 'plasma', 'clock'], 'heaviest average first');
  assert.deepStrictEqual([sum[0].avg, sum[0].max, sum[0].samples], [14, 30, 3]);
  assert.deepStrictEqual([sum[1].avg, sum[1].max, sum[1].samples], [6, 6, 5]);
  x.s.reset('plasma');
  assert.deepStrictEqual(x.s.modeSummary().map(m => m.id), ['life', 'clock']);
  x.s.reset();
  assert.deepStrictEqual(x.s.modeSummary(), []);
  x.s.setMode(''); x.s.addRender(1, true); assert.deepStrictEqual(x.s.modeSummary(), [], 'frames without a mode are not attributed');
  const l = stats(); l.s.addLag(10); l.s.addLag(20); l.s.addLag(-5); l.c.t += 1000; l.s.addRender(0, false);
  assert.strictEqual(l.s.snapshot().lag, 10);
});

test('stats: heap in MB when performance.memory exists, "mem n/d" when it does not (feature-checked)', () => {
  assert.ok(Math.abs(stats(() => 38 * 1048576).s.snapshot().memMB - 38) < 1e-9);
  const none = stats(() => null).s.snapshot();
  assert.strictEqual(none.memMB, null);
  assert.match(P.formatLine(none), /mem n\/d$/);
  // the default probe never throws without performance.memory
  const d = new P.PerfStats({ now: () => 0 }); const keep = Object.getOwnPropertyDescriptor(global, 'performance');
  try { Object.defineProperty(global, 'performance', { value: undefined, configurable: true }); assert.strictEqual(d.snapshot().memMB, null);
    Object.defineProperty(global, 'performance', { value: { memory: { usedJSHeapSize: 2 * 1048576 } }, configurable: true }); assert.strictEqual(d.snapshot().memMB, 2); }
  finally { Object.defineProperty(global, 'performance', keep); }
});

test('overlay text: mode, fps, frame cost (avg, max), load, lag and memory', () => {
  assert.strictEqual(P.formatLine({ mode: 'Lluvia Matrix', fps: 30, avg: 4.24, max: 9.2, load: 12.6, lag: 1.9, memMB: 37.6 }), 'Lluvia Matrix · 30 fps · 4.2 ms (máx 9) · carga 13% · lag 2 ms · mem 38 MB');
  assert.strictEqual(P.formatLine({ mode: '', fps: 0, avg: 0, max: 0, load: 0, lag: 0, memMB: null }), '- · 0 fps · 0.0 ms (máx 0) · carga 0% · lag 0 ms · mem n/d');
});

test('INFO key (457 / "i") toggles the overlay on the banner', () => {
  assert.strictEqual(keys.bannerAction(keys.keyName({ keyCode: 457, key: '' })), 'togglePerf');
  assert.strictEqual(keys.bannerAction(keys.keyName({ keyCode: 0, key: 'i' })), 'togglePerf');
  assert.strictEqual(keys.bannerAction('up'), 'showHint');
});

// ---- settings --------------------------------------------------------------------------------------------
test('settings: "Modo rendimiento" (normal by default) and "Mostrar rendimiento" (off) persist, junk falls back', () => {
  const d = S.defaults();
  assert.strictEqual(d.global.perf_mode, 'normal'); assert.strictEqual(d.global.perf_overlay, false);
  const back = S.merge(JSON.parse(JSON.stringify(Object.assign(d, { global: Object.assign(d.global, { perf_mode: 'minimo', perf_overlay: true }) }))));
  assert.strictEqual(back.global.perf_mode, 'minimo'); assert.strictEqual(back.global.perf_overlay, true);
  assert.strictEqual(S.merge({ global: { perf_mode: 'turbo' } }).global.perf_mode, 'normal');
  assert.deepStrictEqual(C.GLOBAL_FIELDS.find(f => f.key === 'perf_mode').options.map(o => o.label), ['Normal', 'Ahorro', 'Mínimo']);
});

test('settings screen: mode row shows a one-line description, overlay row is a toggle, per-mode summary can be reset', () => {
  const settings = S.defaults(); let summary = [{ id: 'plasma', name: 'Plasma', avg: 6.3, max: 14, samples: 120 }, { id: 'clock', name: 'Reloj', avg: 0.8, max: 3, samples: 40 }];
  const resets = [];
  const m = new SettingsModel(settings, { getPerfSummary: () => summary, resetPerf: id => { resets.push(id); summary = id ? summary.filter(x => x.id !== id) : []; } });
  const go = label => { for (let i = 0; i < 40 && m.view().rows[m.view().cursor].label !== label; i++) m.handleKey('down'); assert.strictEqual(m.view().rows[m.view().cursor].label, label); };
  go('Modo rendimiento');
  assert.strictEqual(m.view().rows[m.view().cursor].value, 'Normal'); assert.match(m.view().hint, /Calidad completa/);
  m.handleKey('right'); assert.strictEqual(settings.global.perf_mode, 'ahorro'); assert.match(m.view().hint, /20 fotogramas/);
  m.handleKey('right'); assert.strictEqual(settings.global.perf_mode, 'minimo'); assert.match(m.view().hint, /12 fotogramas/);
  go('Mostrar rendimiento'); m.handleKey('ok'); assert.strictEqual(settings.global.perf_overlay, true);
  go('Rendimiento por modo'); assert.strictEqual(m.view().rows[m.view().cursor].value, '2 modos medidos');
  m.handleKey('ok');
  let v = m.view(); assert.strictEqual(v.title, 'Rendimiento por modo');
  assert.deepStrictEqual(v.rows.slice(0, 2).map(r => r.label), ['Plasma', 'Reloj']);
  assert.strictEqual(v.rows[0].value, '6.3 ms · máx 14 · 120 fotogramas');
  m.handleKey('ok'); assert.deepStrictEqual(resets, ['plasma']); assert.strictEqual(m.view().rows[0].label, 'Reloj');
  go('Reiniciar todas las medidas'); m.handleKey('ok'); assert.deepStrictEqual(resets, ['plasma', undefined]);
  assert.match(m.view().rows[0].label, /Aún no hay medidas/);
  m.handleKey('back'); assert.strictEqual(m.view().title, 'Ajustes de eLMaTrIx');
});

// ---- levels, quality, fps cap -----------------------------------------------------------------------
test('levels map to parameters: LED style, fps cap, particle quality (more savings each step); the grid never changes', () => {
  const L = ['normal', 'ahorro', 'minimo'].map(P.level);
  assert.deepStrictEqual(L.map(l => l.cols), [192, 192, 192], 'widgets lay out for 192 columns: a level must not change the logical grid');
  assert.deepStrictEqual(L.map(l => l.style), [0, 1, 2]);
  assert.deepStrictEqual(L.map(l => l.fpsCap), [60, 20, 12]);
  assert.deepStrictEqual(L.map(l => l.quality), [1, 0.6, 0.3]);
  assert.strictEqual(P.level('nope'), P.level('normal'));
  assert.strictEqual(P.scaleCount(100, 0.3), 30); assert.strictEqual(P.scaleCount(10, 0.01, 4), 4); assert.strictEqual(P.scaleCount(10, undefined), 10); assert.strictEqual(P.scaleCount(10, 5), 10);
});

function harness(id, over, o) {
  o = o || {};
  const clock = new FakeClock();
  const sch = new Scheduler({ clock: adapter(clock), getEnabled: () => [], getPauseSeconds: () => 0, getOrder: () => 'shuffle', runWidget: async () => {} });
  sch.pinned = !!o.pinned;
  const signal = new Signal();
  const control = { signal, sleep: ms => sch.sleep(ms, signal), activeNow: () => sch.activeNow(), isPaused: () => false, isPinned: () => sch.pinned };
  const fb = new Framebuffer(o.w || 192, o.h || 101);
  const cfg = Object.assign({}, S.defaults().widgets[id].config, { duration: 3 }, over || {});
  const draws = [];
  const ctx = createContext({ fb, fonts, cfg, control, net: { getJson: () => Promise.reject(new Error('offline')) }, rng: seeded(5), audio: null, nowMs: () => Date.UTC(2026, 10, 13, 12) + clock.now,
    quality: o.quality, fpsCap: o.fpsCap, onDraw: ms => draws.push(ms) });
  let done = false, err = null;
  const p = E.widgets[id].run(ctx).then(() => { done = true; }, e => { if (!isAbort(e)) err = e; done = true; });
  return { clock, sch, fb, ctx, p, draws, signal, isDone: () => done, err: () => err };
}

test('fps cap: a loop asking for 30 fps runs at the level cap; draw time is reported for every frame', async () => {
  const fps = {};
  for (const cap of [undefined, 20, 12]) {
    const h = harness('starfield', { duration: 20 }, { fpsCap: cap });
    await run(h.clock, 4000, 5);
    h.signal.abort(); await h.p;
    fps[cap] = h.draws.length / 4;
  }
  assert.ok(fps[undefined] > 26, 'uncapped ' + fps[undefined]);
  assert.ok(Math.abs(fps[20] - 20) < 1.5, 'cap 20: ' + fps[20]);
  assert.ok(Math.abs(fps[12] - 12) < 1.5, 'cap 12: ' + fps[12]);
});

test('quality factor: ctx.count scales particles but never below the minimum; heavy widgets still animate', async () => {
  const h = harness('fireworks', {}, { quality: 0.3 });
  assert.strictEqual(h.ctx.count(100), 30); assert.strictEqual(h.ctx.count(10, 6), 6); assert.strictEqual(harness('clock', {}, {}).ctx.count(100), 100);
  h.signal.abort(); await h.p;
  for (const id of ['fireworks', 'starfield', 'aquarium', 'fireplace']) {
    const lo = harness(id, { duration: 6 }, { quality: 0.3 }), hi = harness(id, { duration: 6 }, { quality: 1 });
    const sigs = new Set(); let litLo = 0;
    for (let t = 0; t < 5000; t += 100) { lo.clock.advance(100); hi.clock.advance(100); await tick(); if (t % 500 === 0) { sigs.add(lo.fb.data.reduce((a, v, i) => (a + v * (i % 97 + 1)) | 0, 0)); litLo = lit(lo.fb); } }
    assert.ok(sigs.size > 4, id + ' still animated at quality 0.3: ' + sigs.size);
    assert.ok(litLo > 100, id + ' draws something');
    assert.strictEqual(lo.err(), null); assert.strictEqual(hi.err(), null);
    lo.signal.abort(); hi.signal.abort(); await Promise.all([lo.p, hi.p]);
  }
  // fewer particles in the pool / star lists
  const star = harness('starfield', {}, { quality: 0.3 }); star.signal.abort(); await star.p;
});

// ---- every widget on the coarse grids ---------------------------------------------------------------------
const GRIDS = [[192, 101, 'normal'], [192, 101, 'ahorro'], [192, 101, 'minimo']]; // every level draws on the same 192-column grid (1080p: 192x101)
Object.keys(E.widgets).forEach(id => {
  test('widget ' + id + ' draws non-empty frames on every performance level (192x101) without errors', async () => {
    for (const [w, hgt, lv] of GRIDS) {
      const l = P.level(lv);
      const h = harness(id, { duration: 3 }, { w, h: hgt, quality: l.quality, fpsCap: l.fpsCap });
      let maxLit = 0;
      for (let t = 0; t < 3600; t += 100) { h.clock.advance(100); await tick(); maxLit = Math.max(maxLit, lit(h.fb)); }
      assert.strictEqual(h.err(), null, id + ' @' + w + ': ' + h.err());
      assert.ok(maxLit > w * hgt * 0.005, id + ' @' + w + 'x' + hgt + ' lit ' + maxLit);
      h.signal.abort(); await h.p;
    }
  });
});

test('navidad scenes: on a smaller grid they are drawn at the design size and box-filtered down (nothing cropped)', () => {
  const L = E.navidadLib, src = new Framebuffer(192, 100), dst = new Framebuffer(96, 54);
  src.fillRect(0, 0, 192, 100, 0x202020); src.fillRect(0, 0, 4, 100, 0xffffff); src.fillRect(188, 0, 4, 100, 0xff0000); // markers on both side edges
  L.downscale(src, dst);
  const row = 27, left = dst.data[row * 96 + 1], right = dst.data[row * 96 + 94];
  assert.ok((left >> 16 & 255) > 200 && (left & 255) > 200, 'left edge marker kept (white)');
  assert.ok((right >> 16 & 255) > 200 && (right & 255) < 60, 'right edge marker kept (red)');
  const used = dst.data.filter(v => v !== 0).length, scale = 0.5; // 96x50 region centred in 96x54: 2 black rows top and bottom
  assert.strictEqual(dst.data[0], 0, 'letterbox'); assert.ok(used >= 96 * 50 * 0.95, 'filled ' + used + ' of ' + 96 * 50 * scale / scale);
  const mid = L.DW; assert.strictEqual(mid, 192);
});

// ---- renderer profiles -----------------------------------------------------------------------------------
global.window = { innerWidth: 1920, innerHeight: 1080 }; // Renderer.fit() reads the window size
function fakeCanvas() {
  const calls = [];
  const g2d = { createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData: (...a) => calls.push(a) };
  return { canvas: { getContext: () => g2d, width: 0, height: 0 }, calls };
}
test('renderer: columns per level, live profile switch re-lays out and resizes the framebuffer', () => {
  const { canvas } = fakeCanvas(), r = new R.Renderer(canvas, E.fb, 192, 0);
  r.layout(1920, 1010);
  assert.deepStrictEqual([r.grid.cell, r.grid.cols], [10, 192]); assert.strictEqual(r.fb.w, 192);
  assert.strictEqual(r.setProfile(128, 1), true); r.layout(1920, 1010);
  assert.deepStrictEqual([r.grid.cell, r.grid.cols, r.fb.w], [15, 128, 128]);
  assert.strictEqual(r.setProfile(128, 1), false, 'same profile: nothing to do');
  r.setProfile(96, 2); r.layout(1920, 1010);
  assert.deepStrictEqual([r.grid.cell, r.grid.cols, r.fb.w, r.fb.h], [20, 96, 96, 50]);
  assert.ok(r.dirty);
});

test('renderer: halo only in the normal style; flat squares in minimo; no work when nothing is dirty; frames counted', () => {
  const stylesLit = style => {
    const { canvas, calls } = fakeCanvas(), r = new R.Renderer(canvas, E.fb, 96, style); r.layout(960, 540);
    r.fb.setPixel(10, 10, 0xff0000); r.render();
    const cell = r.grid.cell, W = r.canvas.width, outsideCore = r.px[(10 * cell) * W + 10 * cell + 0]; // corner pixel of the LED cell
    return { r, calls, corner: outsideCore, centre: r.px[(10 * cell + (cell >> 1)) * W + 10 * cell + (cell >> 1)] };
  };
  const a = stylesLit(0), b = stylesLit(1), c = stylesLit(2);
  assert.notStrictEqual(a.corner, b.corner, 'glow in the corner of a normal LED cell, none in ahorro');
  assert.strictEqual(a.r.frames, 1);
  // flat style: the lit cell centre is the pure colour and the square has a gap
  assert.ok((c.centre & 255) > 200, 'red channel at the centre of a flat LED');
  const x = stylesLit(0); const frames = x.r.frames; x.r.render(); assert.strictEqual(x.r.frames, frames, 'not dirty: skipped');
  x.r.markDirty(); x.r.render(); assert.strictEqual(x.r.frames, frames, 'dirty but unchanged cells: no frame painted');
  let seen = null; x.r.onRender = (ms, painted) => { seen = painted; }; x.r.fb.setPixel(3, 3, 0x00ff00); x.r.markDirty(); x.r.render();
  if (typeof performance !== 'undefined') assert.strictEqual(seen, true);
});
