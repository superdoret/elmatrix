# Feature: webos-fixes

## Objective
Fix and extend the webOS TV app (`webos/`) after the user's first round of real use. webOS only: the LED app (`src/`) is NOT touched.

## User-reported items (verbatim intent, Spanish -> English)
1. Frases positivas: the phrase list must be editable.
2. Palabra: the word list must be editable.
3. Reloj mundial: show me a list of cities/time zones and let me add them; NOT free text.
4. Cuenta regresiva: show EVERYTHING in the list, leave nothing out.
5. Pronostico: a city search (type to search cities), not a fixed list.
6. Deportes: a team search, sport type selection, and more data.
7. Pixel art must NOT contain the Christmas scenes (Navidad is its own mode now).
8. Navidad: when the user "pauses" in this mode, the scenes inside Navidad must KEEP changing between themselves; only the mode stays.
9. Acuario: fish swim tail-first (backwards); they must swim head-first.
10. A GENERAL option to show memory and CPU usage at the bottom centre, to see which modes consume more.
11. A performance mode.

## Decisions / interpretations (orchestrator, user may correct)
- Item 8: "pause" is interpreted as the green key (pin = keep the current MODE). With the pin on Navidad the scenes keep rotating; the yellow key (pause) still freezes everything.
- Item 10: web apps cannot read real CPU %. Show: current mode, FPS, frame time (avg/max), JS heap MB (`performance.memory` where available) and an estimated "load %" = busy ms per frame interval / event-loop lag. Honest label in the UI.
- Item 11: global setting "Modo rendimiento" (Normal / Ahorro / Minimo): lower frame rate, coarser LED grid (fewer cells), no glow, fewer particles/lighter scenes.
- All remote-only (no keyboard/mouse): lists editable with an on-screen keyboard and pickers; searches use the on-screen keyboard.
- Branch `feat/webos-fixes` from origin/main (4017654). Writer does NOT commit; the orchestrator commits. TDD disabled. Checks: `cd webos && node --test`, `npm run build`, headless Chrome screenshots, API probes with canned JSON in tests.
- NOT verifiable here: real TV look/performance/sound, remote key behaviour; live APIs only partially (CoinGecko/SomaFM blocked from the dev machine).

## Tasks
- [x] T21 Editable lists: phrases, words (items 1, 2).
- [x] T22 Reloj mundial picker (item 3).
- [x] T23 Cuenta regresiva shows all events (item 4).
- [x] T24 Forecast city search (item 5).
- [x] T25 Sports: team search, sport type, more data (item 6).
- [ ] T26 Pixel art without Christmas (item 7).
- [ ] T27 Navidad scenes keep rotating under the pin (item 8).
- [ ] T28 Aquarium fish orientation (item 9).
- [ ] T29 Performance overlay (item 10).
- [ ] T30 Performance mode (item 11).
- [ ] T31 Tests, README, verification pass.

## Route declaration
Delegated writer (agent a0e6ac3, full context of `webos/`), two batches: A = T21-T25 (settings editors/search), B = T26-T31.

## Progress
- Branch created from origin/main (4017654). Engram mirror: skipped (user declined the memory tool).
- Batch A (T21-T25) implemented, uncommitted. Observed: `cd webos && node --test` green (all tests, including new `tests/pickers.test.js` and `tests/fixes.test.js`), `npm run build` clean (ES5 guard tests green), headless Chrome 1920x1080 screenshots of: phrase list + keyboard, city picker (region filter + type-to-filter), place search with live Open-Meteo results, team search, sport filter, date picker, countdown with 9 events (pages 1/2 and 2/2 incl. invalid date), world clock with 6 cities, sports widget pages (results, fixtures, table, info) using canned live-shaped fixtures.
- Shared pieces: one list editor, one search picker (cities / places / teams providers in `js/pickers.js`) and one date picker, all in `js/settingsmodel.js` (pure logic, unit-tested with remote keys).
- Settings schema bumped to `_v: 3` (forecast `place`, sports `team` are structured; old `city`/`team` texts migrate).
- Free-tier limits of TheSportsDB (key 123) measured live and documented in the README; live checks were partial because of the Cloudflare rate limit (HTTP 429, ~30 req/min).
- NOT verified: the real TV (remote keys, Chromium 38 rendering, performance), sports widget with live data after the rate limit hit (only canned fixtures were rendered), the time-zone fallback on a real Chromium 38 (only compared against Node's Intl).
