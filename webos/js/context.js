/* Widget context: the API a widget sees. Widgets are `{id, run(ctx)}` objects; run() is async and
 * must return when it is done. Aborts (skip/stop) reject ctx.sleep()/ctx.loop() with an AbortError. */
(function (g) {
  'use strict';
  var E = g.ELM = g.ELM || {};

  function createContext(o) {
    var fb = o.fb, fonts = o.fonts, control = o.control;
    var TL = E.textlayout || require('./textlayout.js');
    var FB = E.fb || require('./framebuffer.js');

    var ctx = {
      fb: fb, w: fb.w, h: fb.h, fonts: fonts, cfg: o.cfg || {}, signal: control.signal,
      rng: o.rng || Math.random, FB: FB, TL: TL, widgetName: o.name || ''
    };

    /* Performance mode (see perf.js): `quality` (0..1] scales particle counts via ctx.count(); `fpsCap` limits the frame rate of
     * every loop; `onDraw(ms)` receives the time each frame's draw callback took (for the stats overlay). */
    ctx.quality = typeof o.quality === 'number' && o.quality > 0 && o.quality <= 1 ? o.quality : 1;
    ctx.fpsCap = o.fpsCap > 0 ? o.fpsCap : 1000;
    ctx.count = function (n, min) { return Math.max(min === undefined ? 1 : min, Math.round(n * ctx.quality)); };
    var clockMs = function () { return typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now(); };

    /* Same context drawing into another framebuffer (off-screen rendering at a different size). */
    ctx.derive = function (fb2) { var o2 = {}; for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) o2[k] = o[k]; o2.fb = fb2; return createContext(o2); };

    ctx.audio = o.audio || null;
    /* Persist settings the widget changed on its own config (e.g. a migrated city). */
    ctx.saveSettings = function () { if (o.save) { try { o.save(); } catch (e) { /* storage unavailable */ } } };
    /* Ask for a music track (e.g. 'christmas'). The app restores the default track when the widget ends. */
    ctx.requestTrack = function (name) { if (ctx.audio) { try { ctx.audio.setTrack(name); } catch (e) { /* silent */ } } };

    /* Full-screen real photo/video layer (js/media.js) and the NAS base URL (global setting), for the NAS modes. */
    ctx.media = o.media || null;
    ctx.nasUrl = o.nasUrl || '';
    ctx.isPaused = function () { return !!(control.isPaused && control.isPaused()); };
    ctx.isPinned = function () { return !!(control.isPinned && control.isPinned()); };
    /* Milliseconds of unpaused time (frozen while the banner is paused). */
    ctx.activeMs = function () { return control.activeNow(); };

    ctx.date = function () { return new Date(o.nowMs ? o.nowMs() : Date.now()); };
    ctx.present = function () { if (o.present) o.present(); };
    ctx.sleep = function (ms) { return control.sleep(ms); };
    /* Real-time wait: keeps running while the banner is paused (to notice the pause, e.g. to pause a video). */
    ctx.wait = function (ms) { return control.wait ? control.wait(ms) : control.sleep(ms); };
    ctx.getJson = function (url, ttlMs) {
      if (!o.net) return Promise.reject(new Error('no network layer'));
      return o.net.getJson(url, ttlMs);
    };
    ctx.getText = function (url, ttlMs) {
      if (!o.net || !o.net.getText) return Promise.reject(new Error('no network layer'));
      return o.net.getText(url, ttlMs);
    };
    /* Await a promise that does not know about aborts (network): rejects with AbortError on skip. */
    ctx.abortable = function (promise) {
      return new Promise(function (resolve, reject) {
        var sig = control.signal;
        function onAbort() { var e = new Error('aborted'); e.name = 'AbortError'; reject(e); }
        if (sig.aborted) return onAbort();
        sig.onAbort(onAbort);
        promise.then(function (v) { sig.offAbort(onAbort); resolve(v); }, function (e) { sig.offAbort(onAbort); reject(e); });
      });
    };
    /* True while the mode is pinned (green key). Widgets that rotate content internally use it to keep going. */
    ctx.isPinned = function () { return !!(control.isPinned && control.isPinned()); };
    ctx.rand = function (n) { return Math.floor(ctx.rng() * n); };
    ctx.pick = function (arr) { return arr[ctx.rand(arr.length)]; };

    /* Frame loop for `seconds` of unpaused time at `fps`. draw(t, frame) renders into ctx.fb;
     * returning 'stop' ends the loop early. Resolves with the elapsed seconds. */
    ctx.loop = async function (seconds, fps, draw, opts) {
      var start = control.activeNow(), frame = 0, interval = 1000 / Math.min(fps, ctx.fpsCap), t = 0, fixed = !!(opts && opts.fixed);
      for (;;) {
        t = (control.activeNow() - start) / 1000;
        // Pinned mode ("fijar"): the duration is treated as infinite, centrally for every widget. Unpinning ends the
        // loop at once if the duration already elapsed. `fixed` loops (one-shot content) never extend.
        if (t >= seconds && (fixed || !(control.isPinned && control.isPinned()))) break;
        var t0 = o.onDraw ? clockMs() : 0;
        var res = draw(t, frame++);
        if (o.onDraw) o.onDraw(clockMs() - t0);
        if (res === 'stop') break;
        ctx.present();
        await control.sleep(interval);
      }
      return t;
    };

    /* Loop whose length is part of the content (a scrolling phrase, an error screen): it never stretches while the mode
     * is pinned; the scheduler re-runs the widget immediately instead. */
    ctx.loopFixed = function (seconds, fps, draw) { return ctx.loop(seconds, fps, draw, { fixed: true }); };

    // Draw text fitted to a box with one of the allowed fonts; returns its metrics.
    ctx.fit = function (text, names, maxW, maxH, maxScale) {
      return TL.fitText(fonts, names, text, maxW, maxH, maxScale);
    };

    /* ctx.drawFit(text, {fonts, x, y, w, h, align, valign, color, maxScale, colorFn}) */
    ctx.drawFit = function (text, opt) {
      var f = TL.fitText(fonts, opt.fonts, text, opt.w, opt.h, opt.maxScale);
      if (!f) return null;
      var x = TL.alignX(opt.x, opt.w, f.width, opt.align || 'left');
      var y = opt.y;
      if (opt.valign === 'middle' && opt.h) y = opt.y + Math.floor((opt.h - f.height) / 2);
      else if (opt.valign === 'bottom' && opt.h) y = opt.y + opt.h - f.height;
      fb.drawText(f.font, text, x, y, opt.color, f.scale, { colorFn: opt.colorFn });
      return { x: x, y: y, width: f.width, height: f.height, scale: f.scale, name: f.name, font: f.font };
    };

    // Plain centred text at an exact font and scale.
    ctx.drawText = function (fontName, text, x, y, color, scale, opts) {
      return fb.drawText(fonts[fontName], text, x, y, color, scale || 1, opts);
    };

    /* "Sin conexion" screen shown for `seconds`. */
    ctx.offline = async function (title, seconds) {
      var amber = 0xffb020, dim = 0x806010;
      var cx = Math.floor(fb.w / 2), cy = Math.floor(fb.h * 0.30);
      var compact = fb.h < 70; // performance-mode grids: no glyph, just three lines that fit
      var msgY = cy + 24, msgH = Math.max(10, Math.min(30, fb.h - 14 - msgY));
      await ctx.loopFixed(seconds || 5, 4, function (t) {
        fb.clear(0);
        var blink = Math.floor(t * 2) % 2 === 0;
        var c = blink ? amber : dim;
        if (compact) {
          ctx.drawFit(title || ctx.widgetName, { fonts: ['7x14B', '6x13', '5x8'], x: 0, y: 2, w: fb.w, h: 14, align: 'center', color: 0x9090a0, maxScale: 1 });
          ctx.drawFit('Sin conexión', { fonts: ['9x18B', '7x14B', '6x13'], x: 4, y: 16, w: fb.w - 8, h: Math.max(10, fb.h - 16 - 12), align: 'center', valign: 'middle', color: c, maxScale: 1 });
          ctx.drawFit('Reintentando…', { fonts: ['5x8'], x: 2, y: fb.h - 9, w: fb.w - 4, h: 8, align: 'center', color: 0x707080, maxScale: 1 });
          return;
        }
        // simple "no signal" glyph: three arcs, a dot and a slash
        for (var r = 5; r <= 15; r += 5) {
          for (var a = -2.4; a <= -0.74; a += 0.05) {
            fb.setPixel(cx + Math.round(Math.cos(a) * r), cy + 8 + Math.round(Math.sin(a) * r), c);
          }
        }
        fb.fillCircle(cx, cy + 8, 1, c);
        fb.line(cx - 13, cy - 6, cx + 13, cy + 12, 0xff4040);
        ctx.drawFit(title || ctx.widgetName, { fonts: ['9x18B', '7x14B', '5x8'], x: 0, y: 3, w: fb.w, h: 18, align: 'center', color: 0x9090a0, maxScale: 1 });
        ctx.drawFit('Sin conexión', { fonts: ['9x18B', '7x14B'], x: 4, y: msgY, w: fb.w - 8, h: msgH, align: 'center', color: amber, maxScale: msgH >= 28 ? 2 : 1 });
        ctx.drawFit('Reintentando en la próxima vuelta', { fonts: ['5x8'], x: 4, y: fb.h - 11, w: fb.w - 8, h: 9, align: 'center', color: 0x707080, maxScale: 1 });
      });
    };

    return ctx;
  }

  var api = { createContext: createContext };
  E.context = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : global);
