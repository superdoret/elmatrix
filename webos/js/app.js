/* App shell: wires fonts, settings, renderer, scheduler, remote keys and the settings overlay. */
(function () {
  'use strict';
  var E = window.ELM;
  var FONT_NAMES = ['tom-thumb', '5x8', '6x13', '6x13B', '7x14B', '9x18B', '10x20'];
  // Minimal query parser (URLSearchParams does not exist on old engines such as Chromium 38).
  var params = (function (search) {
    var map = {};
    String(search || '').replace(/^\?/, '').split('&').forEach(function (pair) {
      if (!pair) return;
      var i = pair.indexOf('='), k = i < 0 ? pair : pair.slice(0, i), v = i < 0 ? '' : pair.slice(i + 1);
      try { map[decodeURIComponent(k)] = decodeURIComponent(v.replace(/\+/g, ' ')); } catch (e) { map[k] = v; }
    });
    return { get: function (k) { return Object.prototype.hasOwnProperty.call(map, k) ? map[k] : null; } };
  })(window.location.search);

  var canvas = document.getElementById('matrix');
  var toast = document.getElementById('toast');
  var hint = document.getElementById('hint');
  var settingsEl = document.getElementById('settings');

  // ---- debug / test parameters (documented in the README) ----
  var only = params.get('only');                       // run a single widget
  var fakeTime = params.get('time');                   // HH:MM or ISO date to freeze "now" at
  var forceOffline = params.get('offline') === '1';    // every request fails
  var fixedSeed = params.get('seed');
  var timeOffset = 0;
  if (fakeTime) {
    var m = /^(\d{1,2}):(\d{2})$/.exec(fakeTime), target;
    if (m) { target = new Date(); target.setHours(+m[1], +m[2], 0, 0); } else target = new Date(fakeTime);
    if (!isNaN(target.getTime())) timeOffset = target.getTime() - Date.now();
  }
  function mulberry(seed) {
    return function () {
      seed |= 0; seed = seed + 0x6D2B79F5 | 0;
      var t = Math.imul(seed ^ seed >>> 15, 1 | seed);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  var rng = fixedSeed ? mulberry(parseInt(fixedSeed, 10) || 1) : Math.random;

  var store = new E.settings.Store();
  var settings = store.data;
  // ?set=pixelart.style:scene,clock.show_date:false  -> temporary overrides (not saved)
  (params.get('set') || '').split(',').forEach(function (pair) {
    var m2 = /^(\w+)\.(\w+):(.*)$/.exec(pair);
    if (!m2) return;
    if (m2[1] === 'global') { // global.perf_mode:minimo,global.perf_overlay:true
      E.catalog.GLOBAL_FIELDS.forEach(function (f) { if (f.key === m2[2]) settings.global[f.key] = E.settings.coerceField(f, m2[3]); });
      return;
    }
    var w = E.catalog.byId(m2[1]);
    if (!w) return;
    w.fields.forEach(function (f) {
      if (f.key === m2[2]) settings.widgets[w.id].config[f.key] = E.settings.coerceField(f, f.type === 'list' ? m2[3].split(';') : m2[3]);
    });
  });
  var renderer, fonts, scheduler, net, model, audio = null, media = null;
  var stats = new E.perf.PerfStats(), perfEl = document.getElementById('perf'), perfLevel = null;
  var lastToastId = null, settingsOpen = false, hintTimer = null, toastTimer = null, pausedByVisibility = false;

  function realFetch(url, opts) {
    if (forceOffline) return Promise.reject(new Error('offline (forced)'));
    return fetch(url, opts);
  }

  // ---- music ----
  var soundHint = document.getElementById('sound-hint');
  function applyAudio() { if (audio) E.audio.applySettings(audio, settings.global); }
  function updateSoundHint() {
    if (soundHint) soundHint.hidden = !(audio && audio.available && audio.needsGesture && settings.global.music_enabled);
  }
  function initAudio() {
    if (params.get('music') === '0') return;
    try {
      // Web Audio output is silent on LG TVs (webOS): there it is never used, not even for the visualizer tap.
      var isTV = /web0s|webos|netcast|smarttv|tizen|hbbtv/i.test(navigator.userAgent || '');
      audio = E.audio.createEngine({ analyser: !isTV, onStatus: function () { updateSoundHint(); if (settingsOpen) renderCredit(); },
        source: settings.global.music_source, station: settings.global.music_station, christmasSource: settings.global.christmas_source });
      applyAudio();
      if (audio.init()) { audio.start(); updateSoundHint(); } else audio = null;
    } catch (e) { audio = null; if (window.console) console.warn('audio disabled:', e); }
  }

  function renderCredit() {
    var el = document.getElementById('s-credit');
    if (el) var kiss = settings.global.music_source === 'stream' && settings.global.music_station === 'kissfm';
    var ver = document.getElementById('version'), v = ver ? ver.textContent : '';
    el.textContent = (kiss ? 'Radio: Kiss FM España (kissfm.es)' : 'Radio: SomaFM (somafm.com)') + (audio ? '  ·  ' + audio.describe() : '') + (v ? '  ·  ' + v : '');
  }

  // Version line: the build injects it into index.html. Opened directly for dev, the placeholder is still there:
  // read it from appinfo.json instead (single source of truth).
  function fillVersion() {
    var el = document.getElementById('version');
    if (!el || el.textContent.indexOf('{{') < 0) return;
    el.textContent = '';
    try {
      var x = new XMLHttpRequest();
      x.open('GET', 'appinfo.json', true);
      x.onload = function () { try { el.textContent = 'v' + JSON.parse(x.responseText).version; } catch (e) { /* leave empty */ } renderCredit(); };
      x.send(null);
    } catch (e2) { /* leave empty */ }
  }

  // ---- performance: overlay ("Mostrar rendimiento") and performance mode ("Modo rendimiento") ----
  var perfLastText = '';
  function updatePerfOverlay() {
    if (!perfEl || perfEl.hidden) return;
    var text = E.perf.formatLine(stats.snapshot());
    if (text !== perfLastText) { perfLastText = text; perfEl.textContent = text; } // one DOM write per second, only when it changed
  }
  /* Apply the saved performance settings live: overlay on/off; level -> LED columns/look (re-layout) and a widget restart. */
  function applyPerf() {
    var g = settings.global, lv = E.perf.level(g.perf_mode);
    if (perfEl) { perfEl.hidden = !g.perf_overlay; if (g.perf_overlay) updatePerfOverlay(); }
    if (lv !== perfLevel) {
      var first = perfLevel === null;
      perfLevel = lv;
      if (renderer && renderer.setProfile(lv.cols, lv.style) && !first && scheduler) scheduler.skip(); // the framebuffer changed size: restart the mode
    }
  }
  function startPerfTimer() {
    var last = Date.now();
    setInterval(function () {
      var now = Date.now();
      stats.addLag(now - last - 1000); last = now;
      stats.roll();
      updatePerfOverlay();
    }, 1000);
  }

  // ---- overlay helpers ----
  function showHint() {
    if (params.get('hint') === '0') return;
    hint.hidden = false;
    clearTimeout(hintTimer);
    hintTimer = setTimeout(function () { hint.hidden = true; }, 6000);
  }
  function showToast(text, sticky, cls) {
    toast.textContent = text;
    toast.className = 'toast' + (cls ? ' ' + cls : '');
    toast.hidden = false;
    clearTimeout(toastTimer);
    if (!sticky) toastTimer = setTimeout(function () { if (!scheduler.paused) toast.hidden = true; }, 2500);
  }

  // ---- settings overlay (DOM view of the pure model) ----
  function renderSettings() {
    var v = model.view(), body = document.getElementById('s-body');
    document.getElementById('s-title').textContent = v.title;
    document.getElementById('s-counter').textContent = v.counter || '';
    document.getElementById('s-hint').textContent = v.hint;
    renderCredit();
    body.textContent = '';
    if (v.mode === 'keyboard') {
      var t = document.createElement('div');
      t.className = 'kb-text';
      t.appendChild(document.createTextNode(v.text));
      var caret = document.createElement('span'); caret.className = 'caret'; t.appendChild(caret);
      body.appendChild(t);
      if (v.preview) {
        var pv = document.createElement('div'); pv.className = 'kb-preview';
        var ps = document.createElement('div'); ps.className = 'status'; ps.textContent = v.preview.status || '\u00a0'; pv.appendChild(ps);
        v.preview.lines.forEach(function (l) { var ld = document.createElement('div'); ld.textContent = l; pv.appendChild(ld); });
        body.appendChild(pv);
      }
      v.rows.forEach(function (row, ri) {
        var rd = document.createElement('div'); rd.className = 'kb-row';
        row.forEach(function (k, ci) {
          var kd = document.createElement('div');
          kd.className = 'key' + (k.label.length > 1 ? ' wide' : '') + (ri === v.r && ci === v.c ? ' focus' : '');
          kd.textContent = k.label;
          rd.appendChild(kd);
        });
        body.appendChild(rd);
      });
      return;
    }
    if (v.mode === 'date') {
      var sm = document.createElement('div'); sm.className = 'date-summary'; sm.textContent = v.summary; body.appendChild(sm);
      var dc = document.createElement('div'); dc.className = 'date-cols';
      v.cols.forEach(function (c, ci) {
        var cd = document.createElement('div'); cd.className = 'date-col' + (c.wide ? ' wide' : '') + (ci === v.col ? ' focus' : '');
        [['arr', '\u25b2'], ['lbl', c.label], ['num', c.value], ['arr', '\u25bc']].forEach(function (p) {
          var d2 = document.createElement('div'); d2.className = p[0]; d2.textContent = p[1]; cd.appendChild(d2);
        });
        dc.appendChild(cd);
      });
      body.appendChild(dc);
      return;
    }
    // Show a window of rows around the cursor so long lists never overflow.
    var max = 11, start = Math.max(0, Math.min(v.cursor - 5, v.rows.length - max));
    v.rows.slice(start, start + max).forEach(function (r) {
      var rd = document.createElement('div');
      rd.className = 'row' + (r.focus ? ' focus' : '') + (r.kind === 'action' ? ' action' : '') + (r.kind === 'status' ? ' status' : '') + (r.kind === 'header' ? ' header' : '') + (r.kind === 'result' ? ' result' : '');
      var l = document.createElement('span'); l.textContent = r.label;
      rd.appendChild(l);
      if (r.value !== '') {
        var val = document.createElement('span');
        val.className = 'val' + (r.on ? ' on' : '');
        val.textContent = (r.adjustable ? '◀ ' : '') + r.value + (r.adjustable ? ' ▶' : '') + (r.more && !r.adjustable ? ' ▶' : '');
        rd.appendChild(val);
      }
      body.appendChild(rd);
    });
  }

  function openSettings() {
    model = new E.settingsmodel.SettingsModel(settings, {
      onChange: function () { store.save(); applyAudio(); updateSoundHint(); applyPerf(); },
      getPerfSummary: function () { return stats.modeSummary(); }, resetPerf: function (id) { stats.reset(id); },
      getPin: function () { return scheduler.pinned; }, setPin: function (on) { scheduler.setPin(on); },
      // folder browser of the NAS modes: fresh listing every time (ttl 0), redraw when it arrives
      loadListing: function (url) { return net.getJson(url, 0); },
      onUpdate: function () { if (settingsOpen) renderSettings(); },
      providers: E.pickers.create({ getJson: function (u, ttl) { return net.getJson(u, ttl); }, apiKey: function () { return E.widgets.sports.sportsKey(settings.widgets.sports.config.api_key); } }),
      onAsync: function () { if (settingsOpen) renderSettings(); },   // a search finished: redraw the open picker
      today: function () { return new Date(Date.now() + timeOffset); }
    });
    settingsOpen = true;
    settingsEl.hidden = false;
    hint.hidden = true;
    renderSettings();
  }
  function closeSettings() {
    settingsOpen = false;
    settingsEl.hidden = true;
    store.save();
  }

  // ---- keys ----
  function onKey(e) {
    if (audio && audio.needsGesture) audio.unlock(); // browsers start audio only after a key press
    var name = E.keys.keyName(e);
    if (settingsOpen) {
      if (model.isKeyboard()) {
        if (e.key === 'Backspace') { model.backspace(); renderSettings(); e.preventDefault(); return; }
        if (e.key && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) { model.typeChar(e.key); renderSettings(); e.preventDefault(); return; }
      }
      if (!name) return;
      e.preventDefault();
      var fx = model.handleKey(name);
      if (fx && fx.type === 'close') closeSettings();
      else if (fx && fx.type === 'runNow') { closeSettings(); scheduler.runNow(fx.id); }
      else { renderSettings(); if (fx && fx.toast) showToast(fx.toast); }
      return;
    }
    var action = E.keys.bannerAction(name);
    if (!action) return;
    e.preventDefault();
    if (action === 'next') scheduler.skip();
    else if (action === 'prev') scheduler.prev();
    else if (action === 'togglePause') scheduler.togglePause();
    else if (action === 'togglePin') scheduler.togglePin();
    else if (action === 'openSettings') openSettings();
    else if (action === 'togglePerf') {
      settings.global.perf_overlay = !settings.global.perf_overlay;
      store.save(); applyPerf();
      showToast(settings.global.perf_overlay ? 'Rendimiento: visible' : 'Rendimiento: oculto', scheduler.paused);
    }
    else if (action === 'toggleMusic') {
      settings.global.music_enabled = !settings.global.music_enabled;
      store.save(); applyAudio(); updateSoundHint();
      showToast(settings.global.music_enabled ? 'Música: encendida' : 'Música: apagada', scheduler.paused);
    }
    else showHint();
  }

  // ---- scheduler wiring ----
  function runWidget(id, control) {
    var widget = E.widgets[id];
    if (!widget) return Promise.reject(new Error('unknown widget ' + id));
    var cfg = settings.widgets[id] ? settings.widgets[id].config : {};
    if (id === 'navidad' && params.get('scene')) { cfg = Object.assign({}, cfg, { scene_only: params.get('scene') }); } // dev/test: one scene only
    var fb = renderer.fb;
    fb.clear(0);
    var hideMedia = function () { if (media) media.hide(); };
    control.signal.onAbort(hideMedia); // skip/prev: stop a playing video at once
    var ctx = E.context.createContext({
      fb: fb, fonts: fonts, cfg: cfg, control: control, net: net, rng: rng, audio: audio,
      media: media, nasUrl: settings.global.nas_url,
      present: function () { renderer.markDirty(); },
      quality: perfLevel.quality, fpsCap: perfLevel.fpsCap, onDraw: function (ms) { stats.addDraw(ms); },
      save: function () { store.save(); },
      name: E.catalog.byId(id).name.toUpperCase(),
      nowMs: function () { return Date.now() + timeOffset; }
    });
    // back to the default track, media layer hidden, music resumed if a video with sound suspended it
    var release = function () { control.signal.offAbort(hideMedia); if (media) media.hide(); if (audio) { audio.setTrack(null); audio.resume(); } };
    return widget.run(ctx).then(release, function (err) { release(); throw err; });
  }

  function enabledIds() {
    if (only) return E.widgets[only] ? [only] : [];
    return E.catalog.WIDGETS.filter(function (w) { return settings.widgets[w.id].enabled && E.widgets[w.id]; }).map(function (w) { return w.id; });
  }

  function idleScreen() {
    var fb = renderer.fb;
    fb.clear(0);
    var f = E.textlayout.fitText(fonts, ['9x18B', '7x14B', '6x13B'], 'Sin widgets activos', fb.w - 8, 40, 2);
    fb.drawText(f.font, 'Sin widgets activos', Math.floor((fb.w - f.width) / 2), Math.floor(fb.h / 2) - 10, 0xffb020, f.scale);
    var g2 = E.textlayout.fitText(fonts, ['6x13', '5x8'], 'Pulsa OK para abrir los ajustes', fb.w - 8, 14, 1);
    fb.drawText(g2.font, 'Pulsa OK para abrir los ajustes', Math.floor((fb.w - g2.width) / 2), Math.floor(fb.h / 2) + 22, 0x8080a0, g2.scale);
    renderer.markDirty();
  }

  function onEvent(type, data) {
    if (type === 'start') {
      var w = E.catalog.byId(data);
      stats.setMode(data, w ? w.name : data);
      if (w && !settingsOpen && data !== lastToastId) showToast(w.name, scheduler.paused); // a pinned re-run is not announced again
      lastToastId = data;
    } else if (type === 'pin') {
      var pinEl = document.getElementById('pin'), cw = scheduler.current && E.catalog.byId(scheduler.current);
      if (pinEl) pinEl.hidden = !data;
      var cwd = scheduler.current && E.widgets[scheduler.current];
      showToast(data ? 'Modo fijado: ' + (cw ? cw.name : 'actual') + (cwd && cwd.pinRotatesInternally ? ' (las escenas siguen rotando)' : '') : 'Modo libre: sigue la rotación', scheduler.paused);
      if (settingsOpen) renderSettings();
    } else if (type === 'gap') { renderer.fb.clear(0); renderer.markDirty(); }
    else if (type === 'pause') { if (data) showToast('Pausado  (Amarillo para continuar)', true, 'paused'); else { toast.hidden = true; } }
    else if (type === 'idle') idleScreen();
    else if (type === 'error') { if (window.console) console.warn('widget ' + data.id + ' failed:', data.error); }
  }

  function boot() {
    var lv0 = E.perf.level(settings.global.perf_mode);
    renderer = new E.renderer.Renderer(canvas, E.fb, lv0.cols, lv0.style);
    renderer.onRender = function (ms, painted) { stats.addRender(ms, painted); };
    net = new E.net.Net({ fetch: realFetch, now: function () { return Date.now(); } });
    media = E.media.createMedia({ doc: document });
    scheduler = new E.scheduler.Scheduler({
      getEnabled: enabledIds,
      getPauseSeconds: function () { return only ? 0 : settings.global.pause_seconds; },
      getOrder: function () { return settings.global.order; },
      runWidget: runWidget, onEvent: onEvent, rng: rng
    });
    applyPerf();
    startPerfTimer();
    renderer.start();
    fillVersion();
    initAudio();
    document.addEventListener('keydown', onKey);
    document.addEventListener('visibilitychange', function () {
      if (document.hidden && !scheduler.paused) { scheduler.pause(); pausedByVisibility = true; }
      else if (!document.hidden && pausedByVisibility) { scheduler.resume(); pausedByVisibility = false; }
    });
    var resizeTimer = null;
    window.addEventListener('resize', function () {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(function () { renderer.fit(); scheduler.skip(); }, 300);
    });
    if (params.get('settings') === '1' || params.get('keys')) openSettings();
    // ?keys=down,ok,t:abc,... presses remote keys (and types text) in the settings screen; used for screenshots and tests
    (params.get('keys') || '').split(',').forEach(function (tok) {
      if (!tok) return;
      if (tok.slice(0, 2) === 't:') tok.slice(2).split('').forEach(function (ch) { model.typeChar(ch); });
      else if (tok.charAt(0) === '@') { // @Row_label: move down until that row has the focus
        var want = tok.slice(1).replace(/_/g, ' ');
        for (var n = 0; n < 800; n++) { var vv = model.view(); if (vv.rows && vv.rows[vv.cursor] && vv.rows[vv.cursor].label === want) break; model.handleKey('down'); }
      }
      else model.handleKey(tok);
    });
    if (params.get('keys')) renderSettings();
    window.__elmatrix = { stats: stats, scheduler: scheduler, renderer: renderer, audio: audio, model: function () { return model; } }; // test hook
    showHint();
    scheduler.start();
  }

  E.bdf.loadFonts(FONT_NAMES).then(function (f) {
    fonts = f;
    boot();
  }).catch(function (err) {
    document.body.textContent = 'No se pudieron cargar las fuentes: ' + err.message;
  });
})();
