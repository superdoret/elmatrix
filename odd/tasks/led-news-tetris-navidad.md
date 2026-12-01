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
- [ ] T2 `tetrisclock` widget + catalog + tests + README (route: delegated writer).
- [ ] T3 `navidad` widget + catalog + tests + README (route: delegated writer).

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

## Next step
T2.
