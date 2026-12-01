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
- [ ] T2 nginx `/news/rss/` proxy + deploy.test.sh + NAS README (route: delegated writer).
- [ ] T3 news widget + catalog + wiring + tests + README + version 1.5.0 (route: delegated writer).

## Acceptance
- `cd webos && npm test` green; `npm run build` OK; `bash webos/nas/deploy.test.sh` green; `nginx -t` on the new config if docker available.
- `?only=news` renders headlines when `nas_url` points to a NAS with the new config; offline message otherwise.

## Progress / evidence
- T1: RED `node --test tests/app.test.js` -> 2 fail (`net.getText is not a function`), then 1 fail (`ctx.getText is not a function`);
  GREEN `npm test` -> 368/368 pass.

## Next step
- T2.
