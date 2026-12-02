/* Countdown: days left to important dates. Calendar-day maths, no network. */
(function (g) {
  'use strict';
  var E = g.ELM = g.ELM || {};
  E.widgets = E.widgets || {};

  function util() { return E.util || require('../util.js'); }

  var PAGE_SECS = 6, PER_PAGE = 5, BIG_MAX = 4;

  /* ['Name|YYYY-MM-DD'] -> [{name, date:{y,m,d}|null}]. An entry without a usable date is kept (date null) so it can be
   * listed as invalid instead of silently disappearing; entries without a name are dropped. */
  function parseEvents(list) {
    var U = util(), out = [];
    (list || []).forEach(function (line) {
      var i = String(line).indexOf('|');
      var name = (i < 0 ? String(line) : String(line).slice(0, i)).trim();
      if (!name) return;
      out.push({ name: name, date: i < 0 ? null : U.parseYMD(String(line).slice(i + 1)) });
    });
    return out;
  }

  /* -> {rows:[{name, days, invalid}], hiddenPast}. Sorted by date: today and upcoming first (ascending), then past ones
   * when `showPast` (most recent first), then events with an invalid date. Events on the same day keep their list order.
   * Every event is listed; only past ones are hidden, and only when showPast is off. */
  function buildCountdown(events, today, showPast) {
    var U = util();
    var rows = events.map(function (e, i) { return { name: e.name, days: e.date ? U.daysBetween(today, e.date) : null, invalid: !e.date, i: i }; });
    var byIndex = function (a, b) { return a.i - b.i; };
    var future = rows.filter(function (r) { return !r.invalid && r.days >= 0; }).sort(function (a, b) { return a.days - b.days || byIndex(a, b); });
    var pastAll = rows.filter(function (r) { return !r.invalid && r.days < 0; }).sort(function (a, b) { return b.days - a.days || byIndex(a, b); });
    var invalid = rows.filter(function (r) { return r.invalid; });
    var out = future.concat(showPast ? pastAll : [], invalid);
    return { rows: out.map(function (r) { return { name: r.name, days: r.days, invalid: r.invalid }; }), hiddenPast: showPast ? 0 : pastAll.length };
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

  var widget = {
    id: 'countdown',
    PAGE_SECS: PAGE_SECS, PER_PAGE: PER_PAGE,
    parseEvents: parseEvents,
    buildCountdown: buildCountdown,
    paginate: paginate, totalSeconds: totalSeconds, pageAt: pageAt,
    daysLabel: daysLabel,
    run: async function (ctx) {
      var w = ctx.w, h = ctx.h, cfg = ctx.cfg, U = E.util;
      var build = function () { return buildCountdown(parseEvents(cfg.events), U.ymdOfDate(ctx.date()), cfg.show_past); };
      var first = build(), pageCount = paginate(first.rows).length;
      await ctx.loop(totalSeconds(cfg.duration, pageCount), 2, function (t) {
        var b = build(), pages = paginate(b.rows), n = pages.length;
        ctx.fb.clear(0);
        ctx.drawText('5x8', 'CUENTA REGRESIVA', 4, 2, 0x707088, 1);
        if (!n) {
          ctx.drawFit(b.hiddenPast ? 'Sin eventos próximos' : 'Sin eventos', { fonts: ['9x18B', '7x14B'], x: 4, y: 0, w: w - 8, h: h, align: 'center', valign: 'middle', color: 0xffb020, maxScale: 3 });
          if (b.hiddenPast) ctx.drawText('5x8', b.hiddenPast + (b.hiddenPast === 1 ? ' evento pasado oculto' : ' eventos pasados ocultos'), 4, h - 12, 0x808098, 1);
          return;
        }
        var idx = pageAt(t, n);
        if (n > 1) ctx.drawText('5x8', (idx + 1) + '/' + n, w - 4 - 5 * String((idx + 1) + '/' + n).length, 2, 0xffd23c, 1); // page indicator
        if (b.hiddenPast) ctx.drawText('5x8', '+' + b.hiddenPast + ' ocultos', 108, 2, 0x606078, 1);
        widget.drawPage(ctx, pages[idx], n > 1 || b.rows.length > BIG_MAX);
      });
    },
    drawPage: function (ctx, rows, listMode) {
      var fb = ctx.fb, w = ctx.w, h = ctx.h, top = 14, colors = [0xffc84a, 0x6cd0ff, 0xff7ab8, 0x7dffb0];
      if (rows.length === 1 && !listMode && !rows[0].invalid) {
        var r = rows[0], num = String(Math.abs(r.days));
        ctx.drawFit(r.name.toUpperCase(), { fonts: ['9x18B', '7x14B', '6x13'], x: 4, y: top + 2, w: w - 8, h: 24, align: 'center', color: 0xf0f0ff, maxScale: 2 });
        if (r.days === 0) {
          ctx.drawFit('¡HOY!', { fonts: ['10x20', '9x18B'], x: 4, y: top + 28, w: w - 8, h: h - top - 36, align: 'center', valign: 'middle', color: 0x7dffb0, maxScale: 5 });
        } else {
          ctx.drawFit(num, { fonts: ['10x20', '9x18B'], x: 4, y: top + 28, w: w - 8, h: h - top - 56, align: 'center', color: colors[0], maxScale: 5 });
          ctx.drawFit(daysLabel(r.days), { fonts: ['9x18B', '7x14B', '6x13'], x: 4, y: h - 24, w: w - 8, h: 20, align: 'center', color: 0xa0a0b8, maxScale: 2 });
        }
        return;
      }
      var rowH = Math.floor((h - top) / (listMode ? PER_PAGE : rows.length)); // list pages keep one row height so pages look alike
      rows.forEach(function (r, i) {
        var y0 = top + i * rowH, color = colors[i % colors.length];
        if (i % 2 === 0) fb.fillRect(2, y0, w - 4, rowH - 2, 0x0c0c14);
        var numStr = r.invalid ? '¿?' : r.days === 0 ? '¡HOY!' : String(Math.abs(r.days));
        var nf = ctx.fit(numStr, ['10x20', '9x18B', '7x14B'], Math.floor(w * 0.34), rowH - 4, 3);
        var unit = r.invalid ? 'FECHA INVÁLIDA' : r.days === 0 ? '' : daysLabel(r.days);
        var uw = unit ? ctx.fonts['6x13'].measure(unit) + 4 : 0;
        var nx = w - 6 - uw - nf.width;
        fb.drawText(nf.font, numStr, nx, y0 + Math.floor((rowH - 2 - nf.height) / 2), r.invalid ? 0xff6a6a : r.days === 0 ? 0x7dffb0 : color, nf.scale);
        if (unit) ctx.drawText('6x13', unit, w - 6 - uw + 4, y0 + Math.floor((rowH - 2) / 2) + nf.height / 2 - 13, r.invalid ? 0xff6a6a : 0xa0a0b8, 1);
        ctx.drawFit(r.name.toUpperCase(), { fonts: ['9x18B', '7x14B', '6x13', '5x8'], x: 8, y: y0, w: nx - 14, h: rowH - 2, align: 'left', valign: 'middle', color: 0xf0f0ff, maxScale: 2 });
      });
    }
  };
  E.widgets.countdown = widget;
  if (typeof module !== 'undefined' && module.exports) module.exports = widget;
})(typeof window !== 'undefined' ? window : global);
