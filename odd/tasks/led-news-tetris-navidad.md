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

- [x] T5 Widgets could not read settings on the Pi (lib dropped root to `daemon`): `--led-no-drop-privs` in runner (d766b82).
- [x] T6 Tetris colon blinks once per second (1d170c3).
- [x] T7 Web panel city picker (user report): Clima can't pick a city. Clima and Reloj mundial need a searchable
  city selector (type → suggestions → chosen list), not free text. Clima picks cities/weather points (lat/lon).
- [x] T8 Cuenta regresiva shows only the first event; must show all of the list.
- [x] T9 Clima vs Pronóstico are confusing: make the difference explicit (names/descriptions) and share the same city picker.
- [x] T10 Noticias says "configure the NAS URL" but the user can't find `nas_url` in the web panel.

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

### T7 city picker (done; route: inline single writer, delegated by the parent)
- Root cause (Clima): there was never a selector. The legacy `src/weather.py` had one free-text "Ciudad" field whose
  text went verbatim to `python-weather` (wttr.in scraping, an extra dependency not even installed in dev). Typos or
  ambiguous names failed and every exception was swallowed (`print` + `return`), so the panel stayed blank with no
  "Sin conexion"/"no encontrada" feedback. With the field empty it picked a random city from `models/cities.py`,
  whose list had a missing comma ("Vinaros" "Barcelona" -> "VinarosBarcelona", never found). Only one city was
  possible. Reloj mundial was a raw `Etiqueta|Zona` list (IANA names typed by hand).
- Fix: new field type `places` (catalog `Field.source`: `tz` | `geo`) rendered by one reusable picker in
  `index.html` (search box -> suggestions listbox with keyboard nav -> chosen list with reorder/remove).
  `GET /api/places?source=tz|geo&q=` (session auth like the rest, 2-80 chars, 400 on bad input, 502 offline):
  `tz` searches a curated offline list of ~250 cities (`src/places.py`, accent-insensitive, Spain/Argentina heavy,
  includes Castellón, Rosario); `geo` calls Open-Meteo geocoding (6 s timeout, 7-day disk cache via `net`).
  Stored values: worldclock `Label|Zone` (unchanged format), weather/forecast `Label|lat|lon` (no re-geocoding).
  Settings validate items (zone must exist, lat/lon in range); on read, invalid stored items are dropped, not the list.
- Clima rewritten as module `src/widgets/weather.py` (Open-Meteo current conditions, one page per city, icon +
  temperature, explicit offline/not-found messages, empty = random curated city, new duration field 10 s).
  Pronóstico shows one page per city. Removed `src/weather.py`, `src/models/cities.py`, `python-weather`.
- Back-compat: key `city` kept; old text values ("Rosario", "") load as `["Rosario"]` / `[]` via list coercion and
  plain names are geocoded once (cached). Old worldclock values are already `Label|Zone`.
- `widget_base.page_plan(count, duration, min_page)`: pages never get cut; the visit grows if needed.
- RED: `python3 -m unittest discover -s tests` -> Ran 81, FAILED (failures=6, errors=41): no module `places`,
  `Field` has no `source`, `cannot import name 'weather'`, list vs text.
- GREEN: same -> Ran 187 tests, OK. Smoke -> 11 widgets, 0 failures (`weather PASS 345 online`).
- Headless panel (port 18080): unauth `/api/places` -> 401; tz `castellón` -> `Castellón de la Plana|Europe/Madrid`;
  geo `Rosario` -> `Rosario|-32.9468|-60.6393` first; `q=a` -> 400; PUT weather city list -> saved; PUT zone
  `X|Mars/Base` -> 400 "zona horaria desconocida"; run weather -> "Clima se mostró bien". Playwright: typed
  "Castell", picked the first suggestion, saved -> config contains `Castellón de la Plana|39.9857|-0.0493`.

### T8 countdown shows every event (done; route: inline)
- Root cause: `page_seconds = max(3, duration / n)` with `play(remaining())`: once n * 3 s exceeded the duration
  (default 8 s -> more than 2 events) the visit ended before the later pages, and every visit restarted at event 0,
  so the last events were never shown. Same bug in Reloj mundial with more than 2 pages (8+ cities at 10 s).
- Fix: `countdown.visit_plan`/`worldclock.visit_plan` (both on `widget_base.page_plan`): the duration is split
  evenly, each page gets at least 3 s, and the visit grows to show all of them; `row_index` clamps to the last one.
  Field help says so. The scheduler has no per-widget timeout, so a longer visit is safe.
- RED: Ran 190, FAILED (errors=3): `countdown` has no `visit_plan`/`row_index`, `worldclock` has no `visit_plan`.
- GREEN: Ran 190 tests, OK. Smoke 11 widgets, 0 failures. Simulator: 5 events at duration 8 -> visit 15.2 s,
  frames at 1/4/7/10/13 s showed Navidad, Ano nuevo, Reyes, Pascua, Verano.

### T9 Clima vs Pronóstico (done; route: inline)
- Finding: they are different widgets. Clima = current conditions (temperature + icon now, was python-weather,
  now Open-Meteo `current`); Pronóstico = 2-3 day daily max/min + icon (Open-Meteo `daily`). Names/descriptions
  ("Clima" / "Pronóstico de los próximos días") did not make that obvious. Both now use the same `geo` city picker (T7).
- Fix: renamed to "Clima actual" and "Pronóstico de varios días"; descriptions say what each shows and point to the
  other; README updated. Widget ids unchanged (settings kept). No widget deleted.
- RED: Ran 191, FAILED (failures=1): `'Clima' != 'Clima actual'`. GREEN: Ran 191 tests, OK.

### T10 Noticias NAS URL (done; route: inline)
- Root cause: the field existed (first field of the Noticias drawer) but was not discoverable: it is only reachable
  through "Configurar" on a card that is off by default, it was labelled "Servidor NAS" while the LEDs say
  "Configura la URL del NAS", and it was an empty box with no placeholder (the help example even used port 8080,
  while the NAS proxy listens on 8099). Nothing on the card said the widget was missing configuration. (If the Pi
  panel was not restarted after pulling T1, its catalog would not list Noticias at all: the catalog loads at start.)
- Fix: `Field.placeholder` and `Field.required` in the catalog; nas_url is now "URL del NAS", required,
  placeholder `http://<IP-del-NAS>:8099`, help points to the TV setting. `/api/catalog` and `PUT /api/widgets/<id>`
  return `missing` (labels of empty required fields); the card shows a clickable "Falta configurar: URL del NAS"
  badge that opens the drawer, the field head shows "Obligatorio"; the badge disappears after saving.
- RED: Ran 193, FAILED (failures=1, errors=1): `'Servidor NAS' != 'URL del NAS'`, `KeyError: 'missing'`.
- GREEN: Ran 193 tests, OK. Playwright on the headless panel: badge visible -> click opens the drawer with the
  placeholder -> fill + Guardar -> badge hidden.

### T4 Panel flicker (done; route: delegated writer)
- Finding: measured refresh 103-154 Hz with dips to 55 Hz on a Pi Zero W. `runner.py` hard-coded
  `--led-slowdown-gpio=4` (max, for fast Pis) and the lib default pwm_bits=11 is also heavy for a Zero.
  Also `--led-scan-mode` was parsed in `base.py` but never applied to the options.
- Fix: global settings `gpio_slowdown` (0-4, default 1) and `pwm_bits` (1-11, default 7), editable in the web
  panel (new fields badged "Solo panel real"); `build_base_args()` reads them on every widget start (no restart);
  CLI extra args still win (argparse, later wins; test added). `--led-scan-mode` now applied via
  `Base.build_options()`; default changed to None so behaviour is unchanged unless the flag is passed.
  `limit_refresh` skipped: bindings expose `limit_refresh_rate_hz` but `base.py` has no flag for it, not trivial.
  README section "Si el panel parpadea o se ven líneas".
- RED: 201 tests, failures=4, errors=4. GREEN: Ran 201 tests, OK; smoke 11 widgets, 0 failures; headless panel:
  catalog lists both fields, PUT 2/6 saved, pwm_bits 12 and gpio_slowdown 5 -> 400; Playwright shows both fields.

### T4b Panel chip type / row addressing (done; route: delegated writer)
- Hypothesis: FM6126A-type driver chip. New global settings `panel_type` (Normal/FM6126A) and `row_addr_type`
  (0 Normal, 1 AB, 2 Fila directa, 3 ABC), badged "Solo panel real"; `build_base_args()` adds
  `--led-panel-type` only when non-empty and `--led-row-addr-type` only when non-zero; CLI still wins.
  README section extended with the order to try (audio off -> FM6126A -> row addressing).
- RED: failures=1, errors=4. GREEN: Ran 206 tests, OK; smoke 11 widgets, 0 failures; headless panel: catalog lists
  both, PUT saved, panel_type "foo" -> 400.

## Next step
T4 on the Pi: pull, restart the service once, then tune in the panel (try slowdown 0-1, bits 5-6) with audio off. On the Pi: pull, restart the service (catalog and settings schema changed),
re-check cities in Clima actual / Pronóstico / Reloj mundial, and set the Noticias URL del NAS.
