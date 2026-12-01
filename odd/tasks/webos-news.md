# Feature: webos-news

## Objective
New `news` mode (Noticias) in the LG webOS TV app: rotating headlines for configurable topics. Defaults: España,
Castellón, Sant Jordi, Argentina, Rosario. Version bump to 1.5.0.

## Problem / why
Google News RSS covers every topic with one source, but it sends no CORS headers and the TV app (file:// origin)
enforces CORS. The NAS nginx already serves the app with CORS, so it proxies Google News RSS only (`/news/rss/`).

## Scope
- `webos/nas/nginx.conf`: `location /news/rss/` -> `https://news.google.com/rss/` (fixed host, GET only, lazy DNS via
  `resolver` + variable so nginx still starts offline, SNI, no cookies, inherits server-level CORS) + deploy.test.sh case + NAS README note.
- `webos/js/net.js`: `getText(url, ttl)` shared core; `getJson` built on it (same timeout, TTL cache, stale fallback).
- `webos/js/widgets/news.js`: pure `parseRss(xml)`, `parseTopics(lines)`, `feedUrl(nasUrl, topic)`; render headlines per topic.
- `webos/js/catalog.js` entry `news`, wiring (index.html, build, context `getText`), README, version 1.5.0 (appinfo, package, lock).

## Constraints
- Work only inside `webos/` plus this document. Chromium 38 / ES5 guards (tests/dist.test.js).
- Code/comments/tests in English; UI strings and README in Spanish.

## TDD
- Mode: strict (source: global config). Runner: `cd webos && node --test`.

## Delivery
- Branch `feat/webos-news`. Strategy: ask-on-risk. Forecast ~400-500 authored lines (single PR expected).

## Tasks
- [x] T1 net.js `getText` + tests (route: delegated writer, trigger: 2+ non-trivial files).
  Shape: private shared core `Net.prototype.request(url, ttl, kind, read)`; `getText`/`getJson` call it with `res.text()`/`res.json()`
  (keeps the json-only test fakes valid); cache key `<kind> <url>` so text/JSON entries never collide. `ctx.getText` in context.js.
- [x] T2 nginx news proxy + deploy.test.sh + NAS README (route: delegated writer).
  Deviation: `location ~ ^/news(/rss(/.*)?)$` + `rewrite ^/news(/rss.*)$ $1 break` instead of the prefix `/news/rss/`,
  so `/news/rss?...` (country top stories) is covered too; host still fixed. Template safety: the image's envsubst only
  replaces names matching `^ELMATRIX_`; `$news_host`/`$1` stay intact (verified in the rendered default.conf).
- [x] T3 news widget + catalog + wiring + tests + README + version 1.5.0 (route: delegated writer).
  `js/widgets/news.js` (pure `parseTopics`, `feedUrl`, regex `parseRss` with CDATA/entity decoding, `whenText`,
  `wrapHeadline`), catalog entry `news` (Información, network, off by default), `tests/news.test.js` (14 tests),
  index.html + tests/load.js + settings.test.js id list, README section + `?only=news`, version 1.5.0 (appinfo, package, lock x2).
  Deviation: `wrapHeadline` gives big fonts at most 3 lines, but the smallest font (5x8) may use the full height before
  truncating: a typical ~110-char Google headline does not fit 3 lines of 5x8 on the 192x108 grid.
  Unknown topic countries (not ES/AR) skip the line instead of falling back to ES.

## Acceptance
- `cd webos && npm test` green; `npm run build` OK; `bash webos/nas/deploy.test.sh` green; `nginx -t` on the new config if docker available.
- `?only=news` renders headlines when `nas_url` points to a NAS with the new config; offline message otherwise.

## Progress / evidence
- T1: RED `node --test tests/app.test.js` -> 2 fail (`net.getText is not a function`), then 1 fail (`ctx.getText is not a function`);
  GREEN `npm test` -> 368/368 pass.

- T2: RED `bash webos/nas/deploy.test.sh` -> 25/26 (new case `nginx: el proxy de noticias...` fails: no location);
  GREEN 26/26; `shellcheck -x deploy.test.sh` clean. Docker `nginx:1.27-alpine` with the rendered template: `nginx -t` OK.
  Host-network container (bridge had no outbound TCP in this sandbox): `/news/rss/search?q=Castell%C3%B3n&hl=es&gl=ES&ceid=ES:es`
  and `/news/rss?hl=es-419&gl=AR&ceid=AR:es-419` -> 200 `application/xml` + `Access-Control-Allow-Origin: *`, no Set-Cookie;
  `/news/rssx`, `/news/other` -> 404; POST -> 403. `--network none`: nginx still starts, news -> 502. Containers removed.

- T3: RED `node --test tests/news.test.js` -> 14/14 fail (module + catalog missing); GREEN 14/14 after news.js + catalog.
  Layout change RED (1 fail: smallest font must use more lines) -> GREEN. Full `npm test` RED once (widget id list) -> GREEN
  382/382. `npm run build`: 51 scripts, version 1.5.0 injected; dist ES5 guards pass. ASCII render of a frame with a real
  Google News feed (captured through the proxy) checked header/counter/headline/footer layout.

- Commits: T1 `e4518db`, T2 `ba9652a`, T3 = the `feat(webos): Noticias mode ...` commit that carries this line.

## Next step
- User: redeploy the NAS (`webos/nas/release.sh`, tag 1.5.0), then try `?only=news` with Ajustes -> Servidor NAS set.
- Not verified: Chromium 38 on the real TV (XHR text over the compat fetch), real NAS outbound HTTPS.
