// Frame-cost benchmark of the heaviest widgets at every performance level (Node, simulated clock, real timing of the draw callbacks).
// Usage: node tools/bench-widgets.js [seconds]   (the renderer blit is measured in the browser with the on-screen overlay)
const fs = require('fs'), path = require('path');
const E = require('../tests/load.js');
const P = require('../js/perf.js'), S = require('../js/settings.js');
const { FakeClock } = require('../tests/fakeclock.js');
const { Scheduler, Signal, isAbort } = require('../js/scheduler.js');
const { Framebuffer } = require('../js/framebuffer.js');
const { createContext } = require('../js/context.js');
const { parseBDF } = require('../js/bdf.js');

const fonts = {};
['tom-thumb', '5x8', '6x13', '7x14B', '9x18B', '10x20'].forEach(n => { fonts[n] = parseBDF(fs.readFileSync(path.join(__dirname, '..', 'assets', 'fonts', n + '.bdf'), 'utf8')); });
const tick = () => new Promise(r => setImmediate(r));
const seconds = +(process.argv[2] || 6);
const CASES = [['fireworks'], ['fireplace'], ['plasma'], ['starfield'], ['aquarium'], ['matrixrain'], ['life'], ['navidad', 'aurora'], ['navidad', 'arbol'], ['navidad', 'pueblo'], ['navidad', 'globo'], ['navidad', 'belen']];
const GRID = { normal: [192, 101], ahorro: [128, 67], minimo: [96, 50] };

async function bench(id, scene, level) {
  const l = P.level(level), [w, h] = GRID[level];
  const clock = new FakeClock();
  const sch = new Scheduler({ clock: { now: () => clock.now, setTimeout: clock.setTimeout.bind(clock), clearTimeout: clock.clearTimeout.bind(clock) }, getEnabled: () => [], getPauseSeconds: () => 0, getOrder: () => 'shuffle', runWidget: async () => {} });
  const signal = new Signal(), control = { signal, sleep: ms => sch.sleep(ms, signal), activeNow: () => sch.activeNow(), isPaused: () => false, isPinned: () => false };
  const cfg = Object.assign({}, S.defaults().widgets[id].config, { duration: seconds + 5 }, scene ? { scene_only: scene } : {});
  const ms = [];
  const ctx = createContext({ fb: new Framebuffer(w, h), fonts, cfg, control, rng: () => 0.37, audio: null, nowMs: () => Date.UTC(2026, 11, 20, 12) + clock.now, quality: l.quality, fpsCap: l.fpsCap, onDraw: x => ms.push(x) });
  const p = E.widgets[id].run(ctx).catch(e => { if (!isAbort(e)) throw e; });
  for (let t = 0; t < seconds * 1000; t += 5) { clock.advance(5); await tick(); }
  signal.abort(); await p;
  const warm = ms.slice(Math.min(10, ms.length >> 2)), avg = warm.reduce((a, b) => a + b, 0) / warm.length;
  return { avg, max: Math.max.apply(null, warm), fps: ms.length / seconds };
}

(async () => {
  console.log('widget'.padEnd(18) + Object.keys(GRID).map(l => (l + ' ' + GRID[l].join('x')).padEnd(34)).join(''));
  for (const [id, scene] of CASES) {
    let line = (id + (scene ? ':' + scene : '')).padEnd(18);
    for (const level of Object.keys(GRID)) { const r = await bench(id, scene, level); line += (r.avg.toFixed(2) + ' ms avg, ' + r.max.toFixed(1) + ' max, ' + r.fps.toFixed(0) + ' fps').padEnd(34); }
    console.log(line);
  }
})();
