/* Noticias: rotating Google News headlines per topic. Google News RSS sends no CORS headers, so the feeds are read
 * through the NAS nginx proxy (`<nas>/news/rss...`, see webos/nas/nginx.conf). Parsing is regex based (no DOMParser):
 * same behaviour on Chromium 38 and in node tests, and broken XML simply yields no items. */
(function (g) {
  'use strict';
  var E = g.ELM = g.ELM || {};
  E.widgets = E.widgets || {};

  var FEED_TTL = 15 * 60000;   // each feed is fetched at most every 15 minutes (stale copy on failure)
  var LOCALES = {
    ES: 'hl=es&gl=ES&ceid=ES:es',
    AR: 'hl=es-419&gl=AR&ceid=AR:es-419'
  };
  var memory = {};             // topics key -> index of the next slide (the rotation continues on the next visit)

  function TL() { return E.textlayout || require('../textlayout.js'); }

  /* Lines "Etiqueta|búsqueda|país" -> [{label, query, country}]. Country ES or AR (default ES); empty search = the
   * country's top stories. Lines without a label are skipped. */
  function parseTopics(lines) {
    if (!Array.isArray(lines)) return [];
    var out = [];
    lines.forEach(function (line) {
      var parts = String(line === null || line === undefined ? '' : line).split('|');
      var label = parts[0].trim();
      if (!label) return;
      var country = String(parts[2] || '').trim().toUpperCase();
      if (country && !LOCALES[country]) return;
      out.push({ label: label, query: String(parts[1] || '').trim(), country: country || 'ES' });
    });
    return out;
  }

  /* NAS proxy URL of a topic's feed: top stories (`/news/rss?...`) or a search (`/news/rss/search?q=...&...`). */
  function feedUrl(nasUrl, topic) {
    var base = String(nasUrl || '').replace(/\/+$/, '');
    var locale = LOCALES[topic.country] || LOCALES.ES;
    if (!topic.query) return base + '/news/rss?' + locale;
    return base + '/news/rss/search?q=' + encodeURIComponent(topic.query) + '&' + locale;
  }

  function codePoint(n) {
    if (!(n > 0) || n > 0x10ffff) return '';
    if (n <= 0xffff) return String.fromCharCode(n);
    n -= 0x10000;
    return String.fromCharCode(0xd800 + (n >> 10), 0xdc00 + (n & 0x3ff));
  }
  var NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
  function decodeEntities(s) {
    return s.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, function (all, e) {
      if (e.charAt(0) === '#') return codePoint(e.charAt(1) === 'x' || e.charAt(1) === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) || all;
      var v = NAMED[e.toLowerCase()];
      return v === undefined ? all : v;
    });
  }

  // Text content of the first <tag> in an XML fragment: CDATA kept verbatim, entities decoded, whitespace collapsed.
  function tagText(xml, tag) {
    var m = new RegExp('<' + tag + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + tag + '>').exec(xml);
    if (!m) return '';
    var raw = m[1], out = '', re = /<!\[CDATA\[([\s\S]*?)\]\]>/g, last = 0, c;
    while ((c = re.exec(raw))) { out += decodeEntities(raw.slice(last, c.index)) + c[1]; last = re.lastIndex; }
    out += decodeEntities(raw.slice(last));
    return out.replace(/\s+/g, ' ').trim();
  }

  /* RSS text -> [{title, source, date}] (date in ms, 0 when unknown). Google appends " - <source>" to every title; it
   * is removed because the source is shown on its own line. Empty or broken text -> []. */
  function parseRss(text) {
    var xml = String(text === null || text === undefined ? '' : text), items = [], re = /<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/g, m;
    while ((m = re.exec(xml))) {
      var title = tagText(m[1], 'title'), source = tagText(m[1], 'source');
      var suffix = ' - ' + source;
      if (source && title.length > suffix.length && title.slice(-suffix.length) === suffix) title = title.slice(0, -suffix.length);
      if (!title) continue;
      var date = Date.parse(tagText(m[1], 'pubDate'));
      items.push({ title: title, source: source, date: isNaN(date) ? 0 : date });
    }
    return items;
  }

  /* Short age of a headline: "ahora", "hace 5 min", "hace 3 h", else the day "dd/mm". */
  function whenText(ms, nowMs) {
    if (!ms) return '';
    var diff = nowMs - ms;
    if (diff < 60000) return 'ahora';
    if (diff < 3600000) return 'hace ' + Math.floor(diff / 60000) + ' min';
    if (diff < 86400000) return 'hace ' + Math.floor(diff / 3600000) + ' h';
    var d = new Date(ms), p = function (n) { return (n < 10 ? '0' : '') + n; };
    return p(d.getDate()) + '/' + p(d.getMonth() + 1);
  }

  /* Wrap a headline in maxW x maxH with the largest font that fits all of it in at most maxLines lines. The smallest
   * font may use every line the height allows (long headlines stay complete); only beyond that the last line is cut
   * with the "." marker. -> {font, name, lines, lineH}. */
  function wrapHeadline(fonts, names, text, maxW, maxH, maxLines) {
    var T = TL(), avail = names.filter(function (n) { return fonts[n]; });
    for (var i = 0; i < avail.length; i++) {
      var f = fonts[avail[i]], lineH = f.height + 1, lines = T.wrapText(f, text, maxW, 1);
      var limit = i === avail.length - 1 ? Infinity : maxLines;
      var fits = lines.length <= limit && lines.length * lineH <= maxH &&
        lines.every(function (l) { return f.measure(l) <= maxW; });
      if (fits) return { font: f, name: avail[i], lines: lines, lineH: lineH };
    }
    var name = avail[avail.length - 1], font = fonts[name], lh = font.height + 1;
    var all = T.wrapText(font, text, maxW, 1), n = Math.max(1, Math.floor(maxH / lh));
    var out = all.slice(0, n).map(function (l) { return T.truncate(font, l, maxW, 1); });
    if (all.length > n) out[n - 1] = T.truncate(font, all.slice(n - 1).join(' '), maxW, 1);
    return { font: font, name: name, lines: out, lineH: lh };
  }

  function clampInt(v, lo, hi, def) {
    var n = Math.round(Number(v));
    if (!isFinite(n)) return def;
    return Math.max(lo, Math.min(hi, n));
  }

  var HEADLINE_FONTS = ['9x18B', '7x14B', '6x13', '5x8'];
  var ACCENT = 0x6cd0ff, TEXT = 0xf0f0ff, DIM = 0x8080a0, RULE = 0x242436;

  var widget = {
    id: 'news',
    parseTopics: parseTopics, feedUrl: feedUrl, parseRss: parseRss, whenText: whenText, wrapHeadline: wrapHeadline,
    FEED_TTL: FEED_TTL,
    _onSlide: null,   // test hook: called with each slide when it is first shown
    _reset: function () { Object.keys(memory).forEach(function (k) { delete memory[k]; }); },
    run: async function (ctx) {
      var K = E.nasMedia, nas = E.nas, cfg = ctx.cfg, fb = ctx.fb, w = ctx.w, h = ctx.h, T = ctx.TL;
      var base = nas.normalizeBase(ctx.nasUrl);
      if (!base) { await K.message(ctx, 'Configurá el Servidor NAS', 'En Ajustes: Servidor NAS', 6); return; }
      var topics = parseTopics(cfg.topics);
      if (!topics.length) { await K.message(ctx, 'Sin temas', 'Agregalos en las opciones del modo', 6); return; }
      fb.clear(0);
      ctx.drawFit('Cargando noticias…', { fonts: ['9x18B', '7x14B'], x: 4, y: 0, w: w - 8, h: h, align: 'center', valign: 'middle', color: DIM, maxScale: 2 });
      ctx.present();

      // Every topic at once; one failing feed does not hide the others. Only an abort (skip) propagates.
      var results = await ctx.abortable(Promise.all(topics.map(function (t) {
        return ctx.getText(feedUrl(base, t), FEED_TTL).then(function (txt) { return parseRss(txt); }, function () { return null; });
      })));
      if (results.every(function (r) { return r === null; })) { await ctx.offline('NOTICIAS', Math.min(cfg.duration || 60, 6)); return; }

      var per = clampInt(cfg.headlines_per_topic, 1, 10, 4), slides = [];
      results.forEach(function (items, i) {
        (items || []).slice(0, per).forEach(function (it, k) {
          slides.push({ label: topics[i].label, title: it.title, source: it.source, date: it.date, n: k + 1, of: Math.min(per, items.length) });
        });
      });
      if (!slides.length) { await K.message(ctx, 'Sin noticias', 'Probá con otras búsquedas', 6); return; }

      var key = topics.map(function (t) { return t.label + '|' + t.query + '|' + t.country; }).join('\n');
      var first = (memory[key] || 0) % slides.length, holdS = clampInt(cfg.seconds_per_headline, 3, 30, 7);
      var shown = -1, layout = null, footer = '';
      var headY = 22, footH = 9, areaH = h - headY - footH - 3, small = ctx.fonts['5x8'];
      try {
        await ctx.loop(cfg.duration || 60, 2, function (t) {
          var idx = (first + Math.floor(t / holdS)) % slides.length, s = slides[idx];
          if (idx !== shown) {
            shown = idx;
            layout = wrapHeadline(ctx.fonts, HEADLINE_FONTS, s.title, w - 8, areaH, 3);
            var when = whenText(s.date, ctx.date().getTime());
            footer = s.source && when ? s.source + ' · ' + when : (s.source || when);
            if (widget._onSlide) widget._onSlide(s);
          }
          fb.clear(0);
          var counter = s.n + '/' + s.of, cw = small ? small.measure(counter) : 0;
          ctx.drawFit(s.label.toUpperCase(), { fonts: ['7x14B', '6x13B', '5x8'], x: 4, y: 3, w: w - 12 - cw, h: 14, align: 'left', color: ACCENT, maxScale: 1 });
          if (small) fb.drawText(small, counter, w - 4 - cw, 6, DIM, 1);
          fb.fillRect(4, 18, w - 8, 1, RULE);
          var y = headY + Math.floor((areaH - layout.lines.length * layout.lineH) / 2);
          layout.lines.forEach(function (line, i) {
            fb.drawText(layout.font, line, T.alignX(4, w - 8, layout.font.measure(line), 'left'), y + i * layout.lineH, TEXT, 1);
          });
          if (small && footer) fb.drawText(small, T.truncate(small, footer, w - 8, 1), 4, h - footH, DIM, 1);
        });
      } finally {
        if (shown >= 0) memory[key] = shown + 1;
      }
    }
  };
  E.widgets.news = widget;
  if (typeof module !== 'undefined' && module.exports) module.exports = widget;
})(typeof window !== 'undefined' ? window : global);
