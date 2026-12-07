/* Countdown: days left to important dates. Calendar-day maths, no network. */
(function (g) {
  'use strict';
  var E = g.ELM = g.ELM || {};
  E.widgets = E.widgets || {};

  function util() { return E.util || require('../util.js'); }

  var PAGE_SECS = 6, PER_PAGE = 5, BIG_MAX = 4;
  var TOP = 14, GOLD = 0xffd23c, ROW_BG = 0x0c0c14, STAR_BG = 0x1c1604;
  var IDLE_FPS = 2, STAR_FPS = 12;
  var STAR = ['....X....', '....X....', '...XXX...', 'XXXXXXXXX', '.XXXXXXX.', '..XXXXX..', '..XXXXX..', '.XXX.XXX.', '.X.....X.'];
  var CONFETTI = [0xffd23c, 0xff5a8a, 0x5ad0ff, 0x7dffb0, 0xff8a3c, 0xc08aff];

  /* ['Name|YYYY-MM-DD[|yearly]'] -> [{name, date:{y,m,d}|null, yearly}]. An entry without a usable date is kept (date null)
   * so it can be listed as invalid instead of silently disappearing; entries without a name are dropped. */
  function parseEvents(list) {
    return (list || []).map(util().parseEvent).filter(function (e) { return e.name; });
  }

  /* -> {rows:[{name, days, invalid}], hiddenPast, hiddenLater}, in the order of util.orderEvents. The screen shows upcoming
   * events up to one month ahead (inclusive); later ones are hidden, past ones follow showPast and invalid ones are listed. */
  function buildCountdown(events, today, showPast) {
    var U = util(), limit = U.daysBetween(today, U.oneMonthAfter(today)), hiddenPast = 0, hiddenLater = 0, rows = [];
    U.orderEvents(events, today).forEach(function (r) {
      if (r.days !== null && r.days > limit) hiddenLater++;
      else if (r.days !== null && r.days < 0 && !showPast) hiddenPast++;
      else {
        var row = { name: events[r.i].name, days: r.days, invalid: r.days === null };
        if (events[r.i].star && !row.invalid) row.star = true;
        rows.push(row);
      }
    });
    return { rows: rows, hiddenPast: hiddenPast, hiddenLater: hiddenLater };
  }

  /* Texts of the screen with nothing to list -> {title, note}. */
  function emptyText(b) {
    var past = b.hiddenPast, later = b.hiddenLater;
    var pastWord = past === 1 ? ' pasado oculto' : ' pasados ocultos';
    if (later) return { title: 'Sin eventos este mes', note: past ? later + ' más adelante · ' + past + pastWord : later + (later === 1 ? ' evento' : ' eventos') + ' más adelante' };
    if (past) return { title: 'Sin eventos próximos', note: past + (past === 1 ? ' evento' : ' eventos') + pastWord };
    return { title: 'Sin eventos', note: '' };
  }

  /* Rows -> pages: up to 4 events share one screen; more are listed 5 per page. */
  function paginate(rows) {
    if (rows.length <= BIG_MAX) return rows.length ? [rows] : [];
    var pages = [];
    for (var i = 0; i < rows.length; i += PER_PAGE) pages.push(rows.slice(i, i + PER_PAGE));
    return pages;
  }

  /* Seconds the widget stays: the configured duration, but never less than what showing every page needs. */
  function totalSeconds(duration, pageCount) { return pageCount > 1 ? Math.max(duration, pageCount * PAGE_SECS) : duration; }
  function pageAt(t, pageCount) { return pageCount ? Math.floor(t / PAGE_SECS) % pageCount : 0; }

  function daysLabel(days) {
    if (days === 0) return '¡HOY!';
    if (days === 1) return 'MAÑANA';
    if (days === -1) return 'AYER';
    return days > 0 ? 'DÍAS' : 'DÍAS ATRÁS';
  }

  function frameRate(rows) { return rows.some(function (r) { return r.star; }) ? STAR_FPS : IDLE_FPS; }

  /* ---- highlight effects. Everything is drawn with pixels (no font glyphs) and keeps 1 px away from texts and stars. ---- */

  // Repeatable pseudo random number in [0, 1): the effects are a pure function of time.
  function noise(n) { var x = Math.sin(n * 12.9898) * 43758.5453; return x - Math.floor(x); }

  function isFree(boxes, x, y) {
    return !boxes.some(function (b) { return x >= b.x - 1 && x <= b.x + b.w && y >= b.y - 1 && y <= b.y + b.h; });
  }

  // Draw a decoration pixel if it is inside `area` and does not touch a text or a star.
  function dot(ctx, boxes, area, x, y, color) {
    x = Math.floor(x); y = Math.floor(y);
    if (x < area.x || y < area.y || x >= area.x + area.w || y >= area.y + area.h || !isFree(boxes, x, y)) return;
    ctx.fb.setPixel(x, y, color);
  }

  // Twinkling gold star of 9*scale px with a white glint now and then.
  function drawStar(ctx, boxes, x, y, scale, t, phase) {
    var glow = 0.5 + 0.5 * Math.sin(t * 5 + phase * 2);
    ctx.fb.drawBitmap(STAR, x, y, { X: ctx.FB.mix(0xffa000, 0xfff0a0, glow) }, scale);
    if (glow > 0.8) ctx.fb.fillRect(x + 4 * scale, y + 3 * scale, scale, 2 * scale, 0xffffff);
    boxes.push({ kind: 'star', x: x, y: y, w: 9 * scale, h: 9 * scale });
  }

  // Short-lived sparkles that reappear somewhere else on every cycle.
  function sparkles(ctx, boxes, area, count, t, seed) {
    for (var i = 0; i < count; i++) {
      var phase = t * 1.1 + noise(seed + i), cycle = Math.floor(phase), life = phase - cycle;
      var x = area.x + Math.floor(noise(seed + i * 7 + cycle * 13) * area.w), y = area.y + Math.floor(noise(seed + i * 11 + cycle * 17) * area.h);
      var color = i % 3 ? GOLD : 0xffffff;
      dot(ctx, boxes, area, x, y, color);
      if (life > 0.25 && life < 0.75) {
        var dim = ctx.FB.scaleColor(color, 0.5);
        dot(ctx, boxes, area, x - 1, y, dim); dot(ctx, boxes, area, x + 1, y, dim);
        dot(ctx, boxes, area, x, y - 1, dim); dot(ctx, boxes, area, x, y + 1, dim);
      }
    }
  }

  // The day has come: falling confetti and two fireworks bursting at the sides.
  function celebrate(ctx, boxes, area, t) {
    var i, n = ctx.count(80, 16);
    for (i = 0; i < n; i++) {
      var x = noise(i + 1) * area.w + Math.sin(t * 3 + i) * 2;
      var y = area.y + (noise(i + 101) * area.h + t * (14 + noise(i + 201) * 18)) % area.h;
      var color = CONFETTI[i % CONFETTI.length];
      dot(ctx, boxes, area, x, y, color);
      dot(ctx, boxes, area, x, y + 1, color);
    }
    var rays = ctx.count(16, 8);
    for (var side = 0; side < 2; side++) {
      var phase = t * 0.8 + side * 0.5, cycle = Math.floor(phase), life = phase - cycle;
      var cx = side ? area.w - 22 - noise(cycle + 3) * 12 : 22 + noise(cycle + 5) * 12, cy = area.y + area.h * (0.35 + 0.35 * noise(cycle + side * 31));
      var fade = ctx.FB.scaleColor(CONFETTI[(cycle + side * 2) % CONFETTI.length], 1 - life * 0.7);
      for (i = 0; i < rays; i++) {
        var a = i * 2 * Math.PI / rays;
        dot(ctx, boxes, area, cx + Math.cos(a) * life * 18, cy + Math.sin(a) * life * 18, fade);
      }
    }
  }

  // ctx.drawFit that cuts a too long text instead of letting it spill over its neighbours. Records the text box.
  function fitted(ctx, boxes, text, opt, background) {
    var f = ctx.fit(text, opt.fonts, opt.w, opt.h, opt.maxScale);
    if (f.width > opt.w) text = ctx.TL.truncate(f.font, text, opt.w, f.scale);
    var r = ctx.drawFit(text, opt);
    boxes.push({ kind: 'text', x: r.x, y: r.y, w: r.width, h: r.height, color: opt.color, background: background || 0 });
  }

  var widget = {
    id: 'countdown',
    PAGE_SECS: PAGE_SECS, PER_PAGE: PER_PAGE,
    parseEvents: parseEvents,
    buildCountdown: buildCountdown,
    emptyText: emptyText,
    frameRate: frameRate,
    paginate: paginate, totalSeconds: totalSeconds, pageAt: pageAt,
    daysLabel: daysLabel,
    run: async function (ctx) {
      var w = ctx.w, h = ctx.h, cfg = ctx.cfg, U = E.util;
      var build = function () { return buildCountdown(parseEvents(cfg.events), U.ymdOfDate(ctx.date()), cfg.show_past); };
      var first = build(), pageCount = paginate(first.rows).length;
      await ctx.loop(totalSeconds(cfg.duration, pageCount), frameRate(first.rows), function (t) {
        var b = build(), pages = paginate(b.rows), n = pages.length;
        ctx.fb.clear(0);
        ctx.drawText('5x8', 'CUENTA REGRESIVA', 4, 2, 0x707088, 1);
        if (!n) {
          var empty = emptyText(b);
          ctx.drawFit(empty.title, { fonts: ['9x18B', '7x14B'], x: 4, y: 0, w: w - 8, h: h, align: 'center', valign: 'middle', color: 0xffb020, maxScale: 3 });
          if (empty.note) ctx.drawText('5x8', empty.note, 4, h - 12, 0x808098, 1);
          return;
        }
        var idx = pageAt(t, n);
        if (n > 1) ctx.drawText('5x8', (idx + 1) + '/' + n, w - 4 - 5 * String((idx + 1) + '/' + n).length, 2, 0xffd23c, 1); // page indicator
        var hidden = b.hiddenPast + b.hiddenLater;
        if (hidden) ctx.drawText('5x8', '+' + hidden + ' ocultos', 108, 2, 0x606078, 1);
        widget.drawPage(ctx, pages[idx], n > 1 || b.rows.length > BIG_MAX, t);
      });
    },
    /* Draw one page at time `t` (seconds) -> boxes of the texts and highlight stars drawn. */
    drawPage: function (ctx, rows, listMode, t) {
      var fb = ctx.fb, w = ctx.w, h = ctx.h, top = TOP, colors = [0xffc84a, 0x6cd0ff, 0xff7ab8, 0x7dffb0], boxes = [];
      var area = { x: 0, y: top, w: w, h: h - top };
      t = t || 0;
      var party = rows.some(function (r) { return r.star && r.days === 0; });
      if (rows.length === 1 && !listMode && !rows[0].invalid) {
        var r = rows[0], num = String(Math.abs(r.days)), side = r.star ? 22 : 0; // room for a star on each side of the name
        fitted(ctx, boxes, r.name.toUpperCase(), { fonts: ['9x18B', '7x14B', '6x13'], x: 4 + side, y: top + 2, w: w - 8 - 2 * side, h: 24, align: 'center', color: r.star ? GOLD : 0xf0f0ff, maxScale: 2 });
        var name = boxes[0];
        if (r.days === 0) {
          fitted(ctx, boxes, '¡HOY!', { fonts: ['10x20', '9x18B'], x: 4, y: top + 28, w: w - 8, h: h - top - 36, align: 'center', valign: 'middle', color: 0x7dffb0, maxScale: 5 });
        } else {
          fitted(ctx, boxes, num, { fonts: ['10x20', '9x18B'], x: 4, y: top + 28, w: w - 8, h: h - top - 56, align: 'center', color: colors[0], maxScale: 5 });
          fitted(ctx, boxes, daysLabel(r.days), { fonts: ['9x18B', '7x14B', '6x13'], x: 4, y: h - 24, w: w - 8, h: 20, align: 'center', color: 0xa0a0b8, maxScale: 2 });
        }
        if (r.star) {
          var sy = Math.max(top, name.y + Math.floor((name.h - 18) / 2));
          drawStar(ctx, boxes, name.x - 22, sy, 2, t, 0);
          drawStar(ctx, boxes, name.x + name.w + 4, sy, 2, t, 1);
          if (party) celebrate(ctx, boxes, area, t);
          sparkles(ctx, boxes, area, ctx.count(14, 5), t, 3);
        }
        return boxes;
      }
      var rowH = Math.floor((h - top) / (listMode ? PER_PAGE : rows.length)); // list pages keep one row height so pages look alike
      rows.forEach(function (r, i) {
        var y0 = top + i * rowH, color = colors[i % colors.length], bg = r.star ? STAR_BG : i % 2 === 0 ? ROW_BG : 0;
        if (bg) fb.fillRect(2, y0, w - 4, rowH - 2, bg);
        var numStr = r.invalid ? '¿?' : r.days === 0 ? '¡HOY!' : String(Math.abs(r.days));
        var nf = ctx.fit(numStr, ['10x20', '9x18B', '7x14B'], Math.floor(w * 0.34), rowH - 4, 3);
        var unit = r.invalid ? 'FECHA INVÁLIDA' : r.days === 0 ? '' : daysLabel(r.days);
        var uw = unit ? ctx.fonts['6x13'].measure(unit) + 4 : 0;
        var nx = w - 6 - uw - nf.width, ny = y0 + Math.floor((rowH - 2 - nf.height) / 2);
        var numColor = r.invalid ? 0xff6a6a : r.days === 0 ? 0x7dffb0 : color;
        fb.drawText(nf.font, numStr, nx, ny, numColor, nf.scale);
        boxes.push({ kind: 'text', x: nx, y: ny, w: nf.width, h: nf.height, color: numColor, background: bg });
        if (unit) {
          var unitColor = r.invalid ? 0xff6a6a : 0xa0a0b8, uy = Math.floor(y0 + Math.floor((rowH - 2) / 2) + nf.height / 2 - 13);
          ctx.drawText('6x13', unit, w - 6 - uw + 4, uy, unitColor, 1);
          boxes.push({ kind: 'text', x: w - 6 - uw + 4, y: uy, w: uw - 4, h: 13, color: unitColor, background: bg });
        }
        var starScale = rowH >= 30 ? 2 : 1, textX = r.star ? 4 + 9 * starScale + 3 : 8;
        fitted(ctx, boxes, r.name.toUpperCase(), { fonts: ['9x18B', '7x14B', '6x13', '5x8'], x: textX, y: y0, w: nx - 6 - textX, h: rowH - 2, align: 'left', valign: 'middle', color: r.star ? GOLD : 0xf0f0ff, maxScale: 2 }, bg);
        if (r.star) drawStar(ctx, boxes, 4, y0 + Math.floor((rowH - 2 - 9 * starScale) / 2), starScale, t, i);
      });
      // effects go last so they can steer clear of every text and star on the page
      rows.forEach(function (r, i) {
        if (r.star) sparkles(ctx, boxes, { x: 2, y: top + i * rowH, w: w - 4, h: rowH - 2 }, ctx.count(6, 2), t, 17 * (i + 1));
      });
      if (party) celebrate(ctx, boxes, area, t);
      return boxes;
    }
  };
  E.widgets.countdown = widget;
  if (typeof module !== 'undefined' && module.exports) module.exports = widget;
})(typeof window !== 'undefined' ? window : global);
