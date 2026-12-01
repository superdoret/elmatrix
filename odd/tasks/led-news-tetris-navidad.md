# Feature: led-news-tetris-navidad

## Objective
Port three webOS TV modes to the 64x32 LED panel app (`src/`): `news` (Noticias), a Tetris clock, and `navidad`.

## Problem / why
The TV app gained these modes; the LED panel lacks them. Each must be redesigned for 64x32 (the TV grid is ~192 cols),
not just scaled.

## Scope
- `news`: new widget `src/widgets/news.py`; headlines as a marquee (BDF font, `ascii_fold`). Fetches Google News RSS via
  the NAS proxy (`<nas_url>/news/rss...`, same URL shape as `webos/js/widgets/news.js`: hl/gl/ceid per country, 15 min cache).
  Same default topics as the TV (España, Castellón, Sant Jordi, Argentina, Rosario). Needs a `nas_url` setting.
- Tetris clock: new widget (id `tetrisclock`) reusing the digit data in `src/tetris_led.py` (10 px digits fall into place).
  The existing `tetris` widget (game) stays.
- `navidad`: new widget `src/widgets/navidad.py` with a handful of Christmas scenes redrawn for 64x32 (default: 4 scenes,
  inspired by `webos/js/widgets/navidad/scenes-*.js`), with a fade between scenes.
- Each widget registered in `src/catalog.py`; README section updated.

## Constraints
- Follow `src/widget_base.py` (`Widget`, `play`, `draw_text`, `fit_text`, `ascii_fold`, `run_widget`) and catalog `Field` schema.
- Network via `src/net.py` (cache + offline mode). Stdlib only for RSS parsing (`xml.etree` or regex).
- Code/comments/tests in English; UI strings and README in Spanish. Do not touch `webos/` or `bkp/`.

## TDD
- Mode: strict (source: global config). Runner: `cd src && python3 -m unittest discover -s tests`;
  smoke: `cd src && python3 tests/smoke_widgets.py`.

## Delivery
- Branch `feat/led-news-tetris-navidad`. Strategy: ask-on-risk. Forecast ~700-900 authored lines (may exceed one 400-line slice).

## Tasks
- [x] T1 `news` widget + catalog + tests + README (route: delegated writer, trigger: 2+ non-trivial files).
- [x] T2 Tetris clock colon (route: delegated writer). Revised: the Tetris clock already exists (widget `tetris`,
  `src/tetris.py` + `src/tetris_led.py`); it formats `'%H %M'` so no colon is drawn. Draw the `:` glyph (`a58`) narrow
  in the half-width gap so HH:MM still fits 64 px. Also fix the wrong catalog description ("Tetris jugando solo").
- [x] T3 `navidad` widget + catalog + tests + README (route: delegated writer).
- [ ] T4 Constant flicker on the real panel (user report). Waiting for Pi diagnostics (model, snd_bcm2835, isolcpus,
  refresh rate). Known code bug: `--led-scan-mode` is parsed but never applied to `options` in `src/base.py`.

## Acceptance
- Unit tests green; smoke test renders pixels for each new widget in the simulator.
- `news` shows an offline message when the NAS is unreachable.

## Progress / evidence
### T1 news (done)
- Files: `src/widgets/news.py` (new), `src/net.py` (`get_text` with its own cache key, shared fetch/cache path),
  `src/catalog.py` (`news`, Información, uses_network, off by default; fields nas_url, topics, headlines_per_topic,
  duration 60 s [10-600]), `src/tests/test_widgets_logic.py`, `src/tests/test_catalog.py`,
  `src/tests/smoke_widgets.py` (counts `get_text`, per-widget smoke cfg: news uses an unreachable NAS), `README.md`.
- RED: `python3 -m unittest discover -s tests` -> Ran 82, FAILED (failures=1, errors=2): `cannot import name 'news'`,
  catalog ids missing `news`, `catalog.get("news")` is None.
- GREEN: same command -> Ran 137 tests, OK. Smoke -> 9 widgets, 0 failures (`news PASS 92 offline`).
  Ad-hoc online check with a stubbed feed: 395 lit px, rotation state saved.
- Notes: the BDF fonts do include Latin-1 accents, but `draw_text` always applies `ascii_fold`, so the marquee folds
  too (measured width == drawn text). `nas_url` is a widget setting (the LED app has no global NAS setting).
  Rotation continues across visits via `data/news_state.json`. Feeds are fetched in parallel (6 s timeout, 15 min cache).

### T2 Tetris clock colon (done)
- Files: `src/tetris_led.py` (pure `layout(xpos, text)`; `TetrisString` uses it; ' ' and ':' advance half a cell,
  ':' placed at the midpoint of its neighbours' origins so its glyph is centered in the free columns),
  `src/tetris.py` (`'%H:%M'`), `src/catalog.py` + `README.md` (description: clock built from falling Tetris pieces),
  `src/tests/test_tetris_led.py` (new).
- RED: `python3 -m unittest discover -s tests` -> Ran 142, FAILED (errors=5): `module 'tetris_led' has no attribute 'layout'`.
- GREEN: same command -> Ran 142 tests, OK. Smoke -> 9 widgets, 0 failures (smoke does not cover legacy scripts).
- Headless simulator run of `tetris.py`: lit columns 2..61 of 64; colon at columns 30-33, digits at 2-13, 16-27,
  36-47, 50-61 (no overlap). Digit positions are unchanged vs the old `HH MM` layout.

### T3 navidad (done)
- Files: `src/widgets/navidad.py` (new), `src/catalog.py` (`navidad`, Entretenimiento, no network, on by default;
  fields scene_seconds 12 [4-60], duration 48 s [6-300]), `src/tests/test_widgets_logic.py` (NavidadTest),
  `src/tests/test_catalog.py`, `README.md`.
- Design: 4 scenes redrawn for 64x32 (arbol: tree with twinkling lights, star and presents; muneco: waving snowman
  under the moon; pueblo: village with lit windows and chimney smoke; trineo: Santa's sleigh crossing the moon over
  rooftops), all with falling snow. Scenes draw into a pure `Frame` buffer; the widget cross-fades the last 1.5 s of
  each scene into the next (`timeline`), fades in/out at the edges of the visit, and pushes frames with `SetImage`.
  Scene order is a shuffle-bag without back-to-back repeats. Smoke's catalog-driven list picks it up automatically.
- RED: `python3 -m unittest discover -s tests` -> Ran 88, FAILED (failures=1, errors=2): `cannot import name 'navidad'`,
  catalog ids missing `navidad`, `catalog.get("navidad")` is None.
- GREEN: same command -> Ran 153 tests, OK. Smoke -> 10 widgets, 0 failures (`navidad PASS 2048 n/a 6.0`).
  Visual check of each scene and a 50% cross-fade rendered to PNG; ~2.5 ms per scene frame on the dev machine.

## Next step
T4 (waiting for Pi diagnostics).
