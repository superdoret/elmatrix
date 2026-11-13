/* World clock: one row per zone (label | zone). Offline: uses Intl time zones only. */
(function (g) {
  'use strict';
  var E = g.ELM = g.ELM || {};
  E.widgets = E.widgets || {};

  function util() { return E.util || require('../util.js'); }

  /* ['Label|Zone'] -> [{label, zone}] keeping only valid IANA zones (max 6). */
  function parseZones(list) {
    var U = util();
    return U.parsePairs(list).filter(function (p) { return U.zoneValid(p.value); })
      .map(function (p) { return { label: p.label, zone: p.value }; }).slice(0, 6);
  }

  /* Clock reading of `date` in `zone`: {hh, mm, ampm, dayDiff (days vs local date), hour}. */
  function zoneClock(date, zone, h24, localDate) {
    var U = util();
    var p = U.zoneParts(date, zone);
    var local = U.ymdOfDate(localDate || date);
    var dayDiff = U.daysBetween(local, { y: p.y, m: p.m, d: p.d });
    var h = p.h, ampm = '';
    if (!h24) { ampm = h >= 12 ? 'PM' : 'AM'; h = h % 12 || 12; }
    return { hh: h24 ? U.pad2(h) : String(h), mm: U.pad2(p.mi), ampm: ampm, dayDiff: dayDiff, hour: p.h, sec: p.s };
  }

  var day = function (hour) { return hour >= 7 && hour < 19; };

  /* City name in the largest font that fits the box; when even the smallest does not fit, it is shortened with a dot. */
  function fitLabel(ctx, text, x, y, w, h, align) {
    var f = ctx.fit(text, ['9x18B', '7x14B', '6x13', '5x8'], w, h, 1);
    if (!f) return;
    var shown = f.width > w ? ctx.TL.truncate(f.font, text, w, f.scale) : text;
    var tx = align === 'right' ? x + w - f.font.measure(shown) * f.scale : x;
    ctx.fb.drawText(f.font, shown, tx, y + Math.floor((h - f.height) / 2), 0xf0f0ff, f.scale);
  }

  var widget = {
    id: 'worldclock', fitLabel: fitLabel,
    parseZones: parseZones,
    zoneClock: zoneClock,
    run: async function (ctx) {
      var fb = ctx.fb, FB = ctx.FB, w = ctx.w, h = ctx.h, cfg = ctx.cfg;
      var zones = parseZones(cfg.zones);
      var colors = [0x6cd0ff, 0xffc84a, 0xff7ab8, 0x7dffb0, 0xc49cff, 0xffa060];
      await ctx.loop(cfg.duration, 2, function () {
        var d = ctx.date();
        fb.clear(0);
        ctx.drawText('5x8', 'RELOJ MUNDIAL', 4, 2, 0x707088, 1);
        if (!zones.length) {
          ctx.drawFit('Sin zonas válidas', { fonts: ['9x18B', '7x14B'], x: 4, y: 0, w: w - 8, h: h, align: 'center', valign: 'middle', color: 0xffb020, maxScale: 2 });
          return;
        }
        var cols = zones.length > 3 ? 2 : 1;
        var rowsPer = Math.ceil(zones.length / cols);
        var top = 14, cellW = Math.floor(w / cols), cellH = Math.floor((h - top) / rowsPer);
        zones.forEach(function (z, i) {
          var col = Math.floor(i / rowsPer), row = i % rowsPer;
          var x0 = col * cellW, y0 = top + row * cellH, color = colors[i % colors.length];
          var c = zoneClock(d, z.zone, cfg.format24h, d);
          if (row % 2 === 0) fb.fillRect(x0 + 2, y0, cellW - 4, cellH - 2, 0x0c0c14);
          var pad = 6, dayDot = day(c.hour), note = c.dayDiff === 0 ? '' : c.dayDiff > 0 ? 'MAÑANA' : 'AYER';
          var timeStr = c.hh + (Math.floor(d.getTime() / 1000) % 2 ? ':' : ' ') + c.mm;
          fb.fillCircle(x0 + pad + 2, y0 + Math.floor(cellH / 2) - 1, 2, dayDot ? 0xffd23c : 0x6070b0);
          var left = x0 + pad + 10, right = x0 + cellW - pad;
          if (cols === 1) {
            // one column: name on the left, big time on the right
            var tf = ctx.fit('88:88', ['10x20', '9x18B', '7x14B'], Math.floor((right - left) * 0.5), cellH - 4, 3);
            var tx = right - tf.font.measure('88:88') * tf.scale;
            fb.drawText(tf.font, timeStr, tx, y0 + Math.floor((cellH - 2 - tf.height) / 2), color, tf.scale);
            if (c.ampm) ctx.drawText('5x8', c.ampm, tx - 14, y0 + 2, 0x909098, 1);
            fitLabel(ctx, z.label.toUpperCase(), left, y0, tx - left - 8, note ? cellH - 14 : cellH - 2, 'left');
            if (note) ctx.drawText('5x8', note, left, y0 + cellH - 11, 0xff9a40, 1);
          } else {
            // two columns: the name sits above the time so long city names have the whole cell width
            var lh = cellH >= 30 ? 13 : 8; // label line height (6x13 when the cell is tall enough, else 5x8)
            fitLabel(ctx, z.label.toUpperCase(), left, y0, right - left - (note ? 40 : 0), lh + 2, 'left');
            if (note) ctx.drawText('5x8', note, right - 36, y0 + 2, 0xff9a40, 1);
            var tf2 = ctx.fit('88:88', ['10x20', '9x18B', '7x14B', '6x13'], right - left - (c.ampm ? 16 : 0), cellH - lh - 5, 2);
            var ty = y0 + lh + 3 + Math.floor((cellH - lh - 5 - tf2.height) / 2);
            fb.drawText(tf2.font, timeStr, left, ty, color, tf2.scale);
            if (c.ampm) ctx.drawText('5x8', c.ampm, left + tf2.font.measure('88:88') * tf2.scale + 3, ty + 2, 0x909098, 1);
          }
          void FB;
        });
      });
    }
  };
  E.widgets.worldclock = widget;
  if (typeof module !== 'undefined' && module.exports) module.exports = widget;
})(typeof window !== 'undefined' ? window : global);
