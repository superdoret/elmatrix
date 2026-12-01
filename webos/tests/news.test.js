// News mode (Noticias): pure helpers (topics, feed URLs, RSS parsing, dates, layout) and smoke runs with a fake NAS proxy.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const E = require('./load.js');
const { Framebuffer } = require('../js/framebuffer.js');
const { createContext } = require('../js/context.js');
const { Scheduler, Signal, isAbort } = require('../js/scheduler.js');
const { parseBDF } = require('../js/bdf.js');
const S = require('../js/settings.js');
const C = require('../js/catalog.js');
const { FakeClock } = require('./fakeclock.js');

const W = () => E.widgets.news;

const FEED = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/">' +
  '<channel><generator>NFE/5.0</generator><title>"Castellón" - Google News</title><link>https://news.google.com/search?q=Castell%C3%B3n&amp;hl=es</link>' +
  '<item><title>Sant Jordi lleva su aceite al mercado francés - Vive Castellón</title><link>https://news.google.com/rss/articles/A?oc=5</link>' +
  '<guid isPermaLink="false">A</guid><pubDate>Tue, 24 Nov 2026 15:37:37 GMT</pubDate>' +
  '<description>&lt;a href="https://news.google.com/rss/articles/A"&gt;x&lt;/a&gt;</description><source url="https://vivecastellon.com">Vive Castellón</source></item>' +
  '<item><title><![CDATA[El "Villarreal" gana & sigue - líder - Marca]]></title><pubDate>Wed, 25 Nov 2026 09:00:00 GMT</pubDate>' +
  '<source url="https://www.marca.com">Marca</source></item>' +
  '<item><title>Tom &amp; Jerry &lt;3 &quot;ok&quot; &#39;s&#39; &#233;l &#xF1;u - El País</title><source url="https://elpais.com">El País</source></item>' +
  '<item><title>   </title><source url="x">Nada</source></item>' +
  '<item><title>Sin fuente</title></item>' +
  '</channel></rss>';

// ---- topics ------------------------------------------------------------------------------------------------------
test('news: parseTopics reads Etiqueta|búsqueda|país lines, defaults to ES and skips invalid lines', () => {
  assert.deepStrictEqual(W().parseTopics([
    'España||ES', ' Castellón | Castellón | es ', 'Sant Jordi|"Sant Jordi" Castellón|ES', 'Argentina||AR', 'Rosario|Rosario Santa Fe',
    '', '   ', '|solo búsqueda|ES', 'Francia|Paris|FR', 'Solo etiqueta'
  ]), [
    { label: 'España', query: '', country: 'ES' },
    { label: 'Castellón', query: 'Castellón', country: 'ES' },
    { label: 'Sant Jordi', query: '"Sant Jordi" Castellón', country: 'ES' },
    { label: 'Argentina', query: '', country: 'AR' },
    { label: 'Rosario', query: 'Rosario Santa Fe', country: 'ES' },
    { label: 'Solo etiqueta', query: '', country: 'ES' }
  ]);
  assert.deepStrictEqual(W().parseTopics(null), []);
  assert.deepStrictEqual(W().parseTopics('España||ES'), []);
});

test('news: the default topics are the five agreed ones', () => {
  const d = S.defaults().widgets.news;
  assert.strictEqual(d.enabled, false, 'needs the NAS: off by default');
  assert.deepStrictEqual(W().parseTopics(d.config.topics).map(t => t.label + '/' + t.country),
    ['España/ES', 'Castellón/ES', 'Sant Jordi/ES', 'Argentina/AR', 'Rosario/AR']);
  const entry = C.WIDGETS.find(w => w.id === 'news');
  assert.strictEqual(entry.name, 'Noticias');
  assert.strictEqual(entry.network, true);
  const keys = entry.fields.map(f => f.key);
  assert.deepStrictEqual(keys, ['topics', 'headlines_per_topic', 'seconds_per_headline', 'duration']);
});

// ---- feed URLs ---------------------------------------------------------------------------------------------------
test('news: feedUrl builds NAS proxy URLs for country top stories and searches', () => {
  const f = W().feedUrl;
  assert.strictEqual(f('http://nas:8099/', { query: '', country: 'ES' }), 'http://nas:8099/news/rss?hl=es&gl=ES&ceid=ES:es');
  assert.strictEqual(f('http://nas:8099', { query: '', country: 'AR' }), 'http://nas:8099/news/rss?hl=es-419&gl=AR&ceid=AR:es-419');
  assert.strictEqual(f('http://nas:8099/', { query: '"Sant Jordi" Castellón', country: 'ES' }),
    'http://nas:8099/news/rss/search?q=%22Sant%20Jordi%22%20Castell%C3%B3n&hl=es&gl=ES&ceid=ES:es');
  assert.strictEqual(f('http://nas:8099/', { query: 'Rosario & Santa Fe', country: 'AR' }),
    'http://nas:8099/news/rss/search?q=Rosario%20%26%20Santa%20Fe&hl=es-419&gl=AR&ceid=AR:es-419');
  assert.strictEqual(f('http://nas:8099/', { query: '', country: 'XX' }), 'http://nas:8099/news/rss?hl=es&gl=ES&ceid=ES:es');
});

// ---- RSS ---------------------------------------------------------------------------------------------------------
test('news: parseRss extracts title, source and date, strips the " - Source" suffix and decodes entities', () => {
  const items = W().parseRss(FEED);
  assert.deepStrictEqual(items, [
    { title: 'Sant Jordi lleva su aceite al mercado francés', source: 'Vive Castellón', date: Date.UTC(2026, 10, 24, 15, 37, 37) },
    { title: 'El "Villarreal" gana & sigue - líder', source: 'Marca', date: Date.UTC(2026, 10, 25, 9, 0, 0) },
    { title: 'Tom & Jerry <3 "ok" \'s\' él ñu', source: 'El País', date: 0 },
    { title: 'Sin fuente', source: '', date: 0 }
  ]);
});

test('news: parseRss returns [] for empty, broken or non-RSS text', () => {
  const p = W().parseRss;
  assert.deepStrictEqual(p(''), []);
  assert.deepStrictEqual(p(null), []);
  assert.deepStrictEqual(p('<html><body>502 Bad Gateway</body></html>'), []);
  assert.deepStrictEqual(p('<rss><channel><item><title>cut off'), []);
});

test('news: whenText shows minutes, hours or the day', () => {
  const now = Date.UTC(2026, 10, 25, 12, 0, 0);
  const wt = W().whenText;
  assert.strictEqual(wt(now - 30 * 1000, now), 'ahora');
  assert.strictEqual(wt(now - 5 * 60000, now), 'hace 5 min');
  assert.strictEqual(wt(now - 3 * 3600000, now), 'hace 3 h');
  assert.match(wt(now - 3 * 86400000, now), /^22\/11$/);
  assert.strictEqual(wt(0, now), '');
  assert.strictEqual(wt(now + 10 * 60000, now), 'ahora', 'clock skew: future dates read as now');
});

// ---- layout ------------------------------------------------------------------------------------------------------
const fonts = {};
['tom-thumb', '5x8', '6x13', '6x13B', '7x14B', '9x18B', '10x20'].forEach(n => { fonts[n] = parseBDF(fs.readFileSync(path.join(__dirname, '..', 'assets', 'fonts', n + '.bdf'), 'utf8')); });
const NAMES = ['9x18B', '7x14B', '6x13', '5x8'];

test('news: wrapHeadline picks the largest font within maxLines, lets the smallest use the full height, then truncates', () => {
  const short = W().wrapHeadline(fonts, NAMES, 'Hola mundo', 180, 60, 3);
  assert.strictEqual(short.name, '9x18B');
  assert.deepStrictEqual(short.lines, ['Hola mundo']);
  const long = 'Traiguera, Sant Mateu, Sant Jordi o Canet: los municipios de Castellón que tramitan nuevas plantas de biometano';
  const r = W().wrapHeadline(fonts, NAMES, long, 180, 60, 3);
  // big fonts get at most 3 lines; the smallest font may use the whole height before cutting anything
  assert.strictEqual(r.name, '5x8');
  assert.ok(r.lines.length > 3, 'the smallest font uses more lines instead of truncating');
  assert.ok(r.lines.length * r.lineH <= 60, 'fits the height');
  r.lines.forEach(l => assert.ok(r.font.measure(l) <= 180, 'line fits: ' + l));
  assert.strictEqual(r.lines.join(' '), long, 'nothing lost when it fits');
  const huge = W().wrapHeadline(fonts, NAMES, long + ' ' + long + ' ' + long, 120, 30, 3);
  assert.strictEqual(huge.name, '5x8');
  assert.strictEqual(huge.lines.length, 3, 'floor(30 / 9) lines of 5x8');
  assert.match(huge.lines[huge.lines.length - 1], /\.$/, 'truncation marker on the last line');
  huge.lines.forEach(l => assert.ok(huge.font.measure(l) <= 120));
});

// ---- smoke runs --------------------------------------------------------------------------------------------------
const tick = () => new Promise(r => setImmediate(r));
async function run(clock, ms, step) { step = step || 100; for (let t = 0; t < ms; t += step) { clock.advance(step); await tick(); } }
const adapter = clock => ({ now: () => clock.now, setTimeout: clock.setTimeout.bind(clock), clearTimeout: clock.clearTimeout.bind(clock) });
const NOW = Date.UTC(2026, 10, 25, 12, 0, 0);

function harness(opts) {
  opts = opts || {};
  W()._reset();
  const clock = new FakeClock();
  const sch = new Scheduler({ clock: adapter(clock), getEnabled: () => [], getPauseSeconds: () => 0, getOrder: () => 'shuffle', runWidget: async () => {} });
  sch.pinned = !!opts.pinned;
  const signal = new Signal();
  const control = { signal, sleep: ms => sch.sleep(ms, signal), activeNow: () => sch.activeNow(), isPaused: () => false, isPinned: () => sch.pinned };
  const calls = [];
  const net = {
    getText(url, ttl) {
      calls.push([url, ttl]);
      if (opts.hang) return new Promise(() => {});
      if (opts.fail) return Promise.reject(new Error('HTTP 502'));
      return Promise.resolve(opts.body !== undefined ? opts.body : FEED);
    },
    getJson() { return Promise.reject(new Error('unexpected json')); }
  };
  const fb = new Framebuffer(192, 108);
  const cfg = Object.assign({}, S.defaults().widgets.news.config, { duration: 20 }, opts.cfg || {});
  const ctx = createContext({ fb, fonts, cfg, control, net, rng: () => 0.5, nasUrl: opts.nasUrl === undefined ? 'http://nas:8099' : opts.nasUrl, nowMs: () => NOW + clock.now, name: 'Noticias' });
  let done = false, err = null;
  const p = W().run(ctx).then(() => { done = true; }, e => { err = e; done = true; });
  return { clock, sch, fb, signal, calls, p, isDone: () => done, err: () => err };
}
const lit = fb => { let n = 0; for (let i = 0; i < fb.data.length; i++) if (fb.data[i]) n++; return n; };

test('news: fetches every topic through the NAS proxy with a 15 min cache, renders and ends at its duration', async () => {
  const h = harness();
  await run(h.clock, 1000);
  assert.deepStrictEqual(h.calls.map(c => c[0]), S.defaults().widgets.news.config.topics.map(l => W().feedUrl('http://nas:8099/', W().parseTopics([l])[0])));
  assert.ok(h.calls.every(c => c[1] === 15 * 60000));
  assert.ok(lit(h.fb) > 50, 'headline drawn');
  assert.strictEqual(h.isDone(), false);
  await run(h.clock, 20000);
  assert.strictEqual(h.isDone(), true);
  assert.strictEqual(h.err(), null);
});

test('news: rotates headlines every seconds_per_headline and continues on the next visit', async () => {
  const h = harness({ cfg: { seconds_per_headline: 3, headlines_per_topic: 2, duration: 6 } });
  const seen = [];
  const orig = W()._onSlide;
  W()._onSlide = s => seen.push(s.label + ':' + s.title);
  try {
    await run(h.clock, 6500);
    assert.strictEqual(h.isDone(), true);
    assert.deepStrictEqual(seen.filter((s, i) => s !== seen[i - 1]), ['España:Sant Jordi lleva su aceite al mercado francés', 'España:El "Villarreal" gana & sigue - líder']);
    // next visit (module memory kept, no _reset) starts at the next topic
    seen.length = 0;
    const clock = h.clock;
    const signal = new Signal();
    const sch = new Scheduler({ clock: adapter(clock), getEnabled: () => [], getPauseSeconds: () => 0, getOrder: () => 'shuffle', runWidget: async () => {} });
    const control = { signal, sleep: ms => sch.sleep(ms, signal), activeNow: () => sch.activeNow(), isPaused: () => false, isPinned: () => false };
    const cfg = Object.assign({}, S.defaults().widgets.news.config, { seconds_per_headline: 3, headlines_per_topic: 2, duration: 3 });
    const net = { getText: () => Promise.resolve(FEED) };
    const p = W().run(createContext({ fb: new Framebuffer(192, 108), fonts, cfg, control, net, nasUrl: 'http://nas:8099', nowMs: () => NOW }));
    await run(clock, 3500);
    await p;
    assert.strictEqual(seen[0], 'Castellón:Sant Jordi lleva su aceite al mercado francés');
  } finally { W()._onSlide = orig; }
});

test('news: keeps rotating past its duration while pinned', async () => {
  const h = harness({ pinned: true, cfg: { duration: 2 } });
  await run(h.clock, 6000);
  assert.strictEqual(h.isDone(), false);
  h.sch.pinned = false;
  await run(h.clock, 1500);
  assert.strictEqual(h.isDone(), true);
  assert.strictEqual(h.err(), null);
});

test('news: without a NAS URL it asks to configure it and makes no request', async () => {
  const h = harness({ nasUrl: '' });
  await run(h.clock, 8000);
  assert.strictEqual(h.isDone(), true);
  assert.deepStrictEqual(h.calls, []);
  assert.strictEqual(h.err(), null);
});

test('news: when every feed fails it shows the offline screen instead of throwing', async () => {
  const h = harness({ fail: true });
  await run(h.clock, 8000);
  assert.strictEqual(h.isDone(), true);
  assert.strictEqual(h.err(), null);
});

test('news: feeds without headlines show a message and end', async () => {
  const h = harness({ body: '<rss><channel></channel></rss>' });
  await run(h.clock, 8000);
  assert.strictEqual(h.isDone(), true);
  assert.strictEqual(h.err(), null);
});

test('news: a skip while loading rejects with AbortError', async () => {
  const h = harness({ hang: true });
  await run(h.clock, 300);
  h.signal.abort();
  await run(h.clock, 300);
  assert.ok(isAbort(h.err()), 'abort propagates');
});
