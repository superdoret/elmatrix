/* Performance tools: the stats collector behind the on-screen overlay ("Mostrar rendimiento") and the performance-mode
 * levels ("Modo rendimiento"). Pure logic with an injectable clock so it is unit tested.
 * Honest limits: a web app cannot read the real CPU %. "carga" is an estimate: the milliseconds spent drawing widgets and
 * blitting LEDs during the last second, divided by that second. It is meant to compare modes against each other. */
(function (g) {
  'use strict';
  var E = g.ELM = g.ELM || {};

  /* Performance levels. cols: LED columns across the screen. It is 192 for every level on purpose: the widgets lay out their
   * text for that grid, so a coarser one made them overlap. A level saves work through the LED look, fps and particles only;
   * fpsCap: highest frame rate a widget loop may use; style: LED look (0 round with glow, 1 round without glow, 2 flat squares);
   * quality: factor heavy widgets apply to particle counts (ctx.quality). */
  var LEVELS = {
    normal: { id: 'normal', label: 'Normal', cols: 192, fpsCap: 60, style: 0, quality: 1, description: 'Calidad completa: LEDs con brillo y todas las animaciones.' },
    ahorro: { id: 'ahorro', label: 'Ahorro', cols: 192, fpsCap: 20, style: 1, quality: 0.6, description: 'LEDs sin brillo, 20 fotogramas por segundo y menos partículas.' },
    minimo: { id: 'minimo', label: 'Mínimo', cols: 192, fpsCap: 12, style: 2, quality: 0.3, description: 'LEDs cuadrados planos, 12 fotogramas por segundo y partículas al mínimo.' }
  };
  var ORDER = ['normal', 'ahorro', 'minimo'];
  function level(id) { return LEVELS[id] || LEVELS.normal; }

  /* Particle/element count for a quality factor: never below `min` (default 1) so scenes stay animated. */
  function scaleCount(n, quality, min) {
    var q = typeof quality === 'number' && quality > 0 && quality <= 1 ? quality : 1;
    return Math.max(min === undefined ? 1 : min, Math.round(n * q));
  }

  /* deps: {now() -> ms, heap() -> bytes | null}. */
  function PerfStats(deps) {
    deps = deps || {};
    this.now = deps.now || function () { return Date.now(); };
    this.heap = deps.heap || function () {
      try { return typeof performance !== 'undefined' && performance.memory && typeof performance.memory.usedJSHeapSize === 'number' ? performance.memory.usedJSHeapSize : null; }
      catch (e) { return null; }
    };
    this.windowMs = deps.windowMs || 1000;
    this.modes = {};          // id -> {id, name, sum, max, samples}
    this.mode = { id: '', name: '' };
    this.pendingDraw = 0;
    this._start = this.now();
    this._clearWindow();
    this.last = { fps: 0, avg: 0, max: 0, load: 0, lag: 0 };
  }

  PerfStats.prototype._clearWindow = function () {
    this.w = { frames: 0, cost: 0, max: 0, busy: 0, lagSum: 0, lagN: 0 };
    this._start = this.now();
  };

  PerfStats.prototype.setMode = function (id, name) {
    this.mode = { id: id || '', name: name || id || '' };
    this.pendingDraw = 0;
  };

  /* Close the 1 s window when it elapsed: publishes fps / avg / max / load / lag. */
  PerfStats.prototype.roll = function () {
    var now = this.now(), el = now - this._start;
    if (el < this.windowMs) return false;
    var w = this.w;
    this.last = {
      fps: Math.round(w.frames * 1000 / el * 10) / 10,
      avg: w.frames ? w.cost / w.frames : 0,
      max: w.max,
      load: Math.max(0, Math.min(100, w.busy / el * 100)),
      lag: w.lagN ? w.lagSum / w.lagN : 0
    };
    this._clearWindow();
    return true;
  };

  /* Time the widget spent drawing one frame (ms); counted into the next painted frame. */
  PerfStats.prototype.addDraw = function (ms) { this.pendingDraw += ms; this.w.busy += ms; };

  /* One renderer pass of `ms`; `painted` when LEDs actually changed (that is a presented frame). */
  PerfStats.prototype.addRender = function (ms, painted) {
    this.w.busy += ms;
    if (painted) {
      var cost = this.pendingDraw + ms;
      this.pendingDraw = 0;
      this.w.frames++; this.w.cost += cost; if (cost > this.w.max) this.w.max = cost;
      var id = this.mode.id;
      if (id) {
        var m = this.modes[id] || (this.modes[id] = { id: id, name: this.mode.name, sum: 0, max: 0, samples: 0 });
        m.sum += cost; m.samples++; if (cost > m.max) m.max = cost;
      }
    }
    this.roll();
  };

  /* Event-loop lag probe: how late a timer fired (ms). */
  PerfStats.prototype.addLag = function (ms) { this.w.lagSum += Math.max(0, ms); this.w.lagN++; };

  PerfStats.prototype.snapshot = function () {
    var h = this.heap();
    return { mode: this.mode.name, fps: this.last.fps, avg: this.last.avg, max: this.last.max, load: this.last.load, lag: this.last.lag, memMB: h === null ? null : h / 1048576 };
  };

  /* Per-mode running summary sorted by average frame cost, heaviest first. */
  PerfStats.prototype.modeSummary = function () {
    var out = [], k;
    for (k in this.modes) if (Object.prototype.hasOwnProperty.call(this.modes, k)) {
      var m = this.modes[k];
      if (m.samples) out.push({ id: m.id, name: m.name, avg: m.sum / m.samples, max: m.max, samples: m.samples });
    }
    return out.sort(function (a, b) { return b.avg - a.avg; });
  };

  /* Reset one mode, or all when id is omitted. */
  PerfStats.prototype.reset = function (id) {
    if (id) delete this.modes[id]; else this.modes = {};
  };

  function f1(n) { return (Math.round(n * 10) / 10).toFixed(1); }

  /* "Lluvia Matrix · 30 fps · 4.2 ms (máx 9) · carga 13% · lag 2 ms · mem 38 MB" */
  function formatLine(s) {
    var mem = s.memMB === null || s.memMB === undefined ? 'mem n/d' : 'mem ' + Math.round(s.memMB) + ' MB';
    return (s.mode || '-') + ' · ' + Math.round(s.fps) + ' fps · ' + f1(s.avg) + ' ms (máx ' + Math.round(s.max) + ') · carga ' + Math.round(s.load) + '% · lag ' + Math.round(s.lag) + ' ms · ' + mem;
  }

  var api = { LEVELS: LEVELS, ORDER: ORDER, level: level, scaleCount: scaleCount, PerfStats: PerfStats, formatLine: formatLine };
  E.perf = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : global);
