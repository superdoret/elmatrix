/* Shared helpers of the NAS modes (fotos, videos, navidadvideo): LED-grid message screens, the media list collected
 * from the NAS (cached ~10 min), visit timing and the per-folder play order memory. */
(function (g) {
  'use strict';
  var E = g.ELM = g.ELM || {};

  var LIST_TTL = 60000;    // collected list and listings are reused for 1 minute (new uploads show up quickly)
  var MAX_FAILS = 5;       // consecutive broken items before giving up for this visit
  var listCache = {};      // key -> {at, list}
  var memory = {};         // key -> order state (shuffle bag / sequence cursor), survives between visits

  function N() { return E.nas || require('../nas.js'); }
  function isAbort(e) { return !!e && e.name === 'AbortError'; }
  function folderText(folder) { return folder ? '/' + folder : '/'; }

  /* Message on the LED grid for `secs` (headline in amber, detail below), then returns. */
  function message(ctx, headline, detail, secs) {
    var fb = ctx.fb;
    return ctx.loopFixed(secs || 6, 4, function () {
      fb.clear(0);
      ctx.drawFit(ctx.widgetName, { fonts: ['9x18B', '7x14B', '5x8'], x: 0, y: 3, w: fb.w, h: 18, align: 'center', color: 0x9090a0, maxScale: 1 });
      ctx.drawFit(headline, { fonts: ['9x18B', '7x14B', '6x13B', '5x8'], x: 4, y: Math.floor(fb.h * 0.32), w: fb.w - 8, h: 30, align: 'center', valign: 'middle', color: 0xffb020, maxScale: 2 });
      if (detail) ctx.drawFit(detail, { fonts: ['7x14B', '6x13', '5x8', 'tom-thumb'], x: 4, y: Math.floor(fb.h * 0.68), w: fb.w - 8, h: 16, align: 'center', valign: 'middle', color: 0xd0d0e0, maxScale: 1 });
    });
  }

  /* Media files for this widget, or null after showing why there are none (not configured, offline, empty).
   * kind: 'photo' | 'video'. Resolves {base, folder, list, mem}. */
  async function loadList(ctx, kind) {
    var nas = N(), cfg = ctx.cfg;
    var base = nas.normalizeBase(ctx.nasUrl);
    if (!base) { await message(ctx, 'Configurá el Servidor NAS', 'En Ajustes: Servidor NAS', 6); return null; }
    var folder = nas.cleanPath(cfg.folder), recursive = cfg.include_subfolders !== false;
    var key = kind + '|' + base + '|' + folder + '|' + (recursive ? 1 : 0);
    var hit = listCache[key], now = Date.now(), list;
    if (hit && now - hit.at < LIST_TTL) list = hit.list;
    else {
      try {
        list = await ctx.abortable(nas.collect(function (url) { return ctx.getJson(url, LIST_TTL); }, base, folder,
          { recursive: recursive, filter: kind === 'photo' ? nas.isImage : nas.isVideo }));
        listCache[key] = { at: now, list: list };
      } catch (e) {
        if (isAbort(e)) throw e;
        await ctx.offline('NAS', 6);
        return null;
      }
    }
    if (!list.length) { await message(ctx, kind === 'photo' ? 'Sin fotos en' : 'Sin videos en', folderText(folder), 6); return null; }
    return { base: base, folder: folder, list: list, mem: memory[key] || (memory[key] = {}) };
  }

  /* The visit is over once `duration` seconds of unpaused time passed, unless the mode is pinned. */
  function visitOver(ctx, startMs) {
    return ctx.activeMs() - startMs >= (ctx.cfg.duration || 120) * 1000 && !ctx.isPinned();
  }

  function noMediaLayer(ctx) { return message(ctx, 'Sin pantalla de fotos', 'Reiniciá la aplicación', 5); }

  var api = {
    LIST_TTL: LIST_TTL, MAX_FAILS: MAX_FAILS, message: message, loadList: loadList, visitOver: visitOver, isAbort: isAbort,
    noMediaLayer: noMediaLayer, folderText: folderText, memory: memory,
    _reset: function () { Object.keys(listCache).forEach(function (k) { delete listCache[k]; }); Object.keys(memory).forEach(function (k) { delete memory[k]; }); }
  };
  E.nasMedia = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : global);
