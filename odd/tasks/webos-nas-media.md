# Feature: webos-nas-media

## Objective
Three new modes in the LG webOS TV app that show REAL full-resolution family photos and videos stored on the user's
TerraMaster NAS (not the LED grid): `fotos` (Fotos familiares), `videos` (Videos familiares) and `navidadvideo`
(Navidad en video).

## Problem / why
The NAS shares folders over SMB, which a web app cannot read. A tiny read-only nginx container on the NAS serves the
folders over HTTP with JSON directory listings (CORS + Range), and the TV app browses/plays them.

## Scope
- `webos/nas/`: compose.yml, nginx.conf, build-bundle.sh, deploy.sh, release.sh, deploy.test.sh, README.md (Spanish) for the NAS side.
- App: global setting `nas_url`, pure `js/nas.js` (URLs, listing parse, recursive collect, order), pure `js/exif.js`
  (JPEG orientation), `js/media.js` (full-screen media layer over the canvas), audio `suspend()/resume()`,
  new field type `folder` with a folder browser in the settings screen, the three widgets, docs and version 1.4.0.

## Constraints
- Work only inside `webos/` (never `src/`) plus this document. NO commits (user instruction).
- Chromium 38 / ES5 guards (tests/dist.test.js): no URLSearchParams, `new URL(`, Object.entries/values, `.finally(`,
  `?.`, `??`, modern CSS (var(), grid, inset, gap, clamp/min/max(), ...).
- Single shared `<audio>` element invariant for the music engine; the `<video>` lives in the media layer.
- Code/comments/tests in English; UI strings and README in Spanish.

## TDD
- Mode: strict (source: orchestrator brief / global config). Runner: `cd webos && node --test`.

## Tasks
- [x] T1 NAS server files (`webos/nas/`: docker-compose.yml, nginx.conf, README.md).
  Evidence: `nginx -t` OK in `nginx:1.27-alpine`; curl against the running container: JSON listing, 301 `/Fotos` -> `/Fotos/`
  (relative), OPTIONS 204 with CORS headers, `Range: bytes=0-3` -> 206 + Content-Range, POST -> 403, dotfile -> 404.
  Deviation: root `/srv/media` instead of `/media` (the alpine image already has cdrom/floppy/usb in /media; they showed up).
- [x] T2 `js/nas.js` + `tests/nas.test.js` (RED: module missing -> GREEN 9/9).
- [x] T3 `js/exif.js` + `tests/exif.test.js` (RED -> GREEN 4/4; also parsed a real PIL-written JPEG with orientation 6 -> 90).
- [x] T4 audio `suspend()/resume()` + 4 tests in `tests/audio.test.js` (RED 4 failing -> GREEN; musicsettings still green).
- [x] T5 `js/media.js` + index.html/app.css + `ctx.media/nasUrl/isPaused/isPinned/activeMs/wait` + `tests/media.test.js`
  (RED -> GREEN 11/11) and `control.wait` test in `tests/scheduler.test.js`.
  Found in e2e: modern Chrome applies EXIF itself (double rotation) -> RED test -> `media.autoOrients` detection
  (`'imageOrientation' in style`; absent on Chromium 38) -> GREEN.
- [x] T6 `folder` field + `nas_url` (format url) + folder browser in settingsmodel/app.js + `tests/folder.test.js` (RED 6 -> GREEN 6).
- [x] T7 widgets `fotos`, `videos`, `navidadvideo` (`js/widgets/{nasmedia,fotos,videos}.js`) + `tests/nasmedia.test.js`
  (RED: module missing -> GREEN 10/10).
- [x] T8 README (modes, NAS link, video formats, limitations), version 1.4.0 (appinfo, package.json, package-lock), registrations
  (index.html, tests/load.js, sorted id list).

- [x] T9 NAS deployment with the padelfy mechanism (ADR-0024 there), scaled to one nginx service: `webos/nas/`
  `compose.yml` (renamed from docker-compose.yml; `network_mode: host`, image from bundle.env, nginx.conf as envsubst
  template with `NGINX_ENVSUBST_FILTER=^ELMATRIX_`), `build-bundle.sh` (nginx:1.27.5-alpine linux/amd64 pinned by tag +
  digest, `docker save`, SHA256SUMS + .sha256, tag from appinfo.json), `deploy.sh` (init, install-compose with pinned
  Compose v2.29.7 SHA-256, deploy with auto-rollback, apply, rollback, status), `release.sh` (build, `ssh cat >` copy,
  `ssh -t sudo deploy.sh deploy`, `--init`, no password options), `deploy.test.sh`, README runbook (Spanish), TOS paths
  `/mnt/md0/...` (not /Volume1), root `.gitignore` += `webos/nas/dist/`.
  Decisions: host networking instead of padelfy's netfix/autostart (no Docker bridge, so the TOS `br-*` link-local issue
  does not apply; the TV must reach the port from the LAN); media mounts as `MEDIA_<n>=<path>:<name>` lines in DATA/.env,
  validated and rendered to DATA/state/media.compose.yml (always read_only); Compose binary checked against the pinned
  SHA-256 (fatal with the default path, warning with explicit `--compose-bin`; padelfy's binary reusable via `install-compose`).
  Evidence: `bash webos/nas/deploy.test.sh` RED (16/22 failing, script missing) -> GREEN 25/25; `bash -n` and `shellcheck -x`
  clean on all four scripts; `build-bundle.sh` built `elmatrix-media-1.4.0.tar.gz` (21 MB, digest verified, `sha256sum -c` OK,
  6 entries); nginx template renders `listen 8099` and passes `nginx -t`; `docker compose config` merges the generated mounts
  (path with spaces OK); `probe_listing`/`check_listing` against a real nginx container returned the JSON listing and
  rejected a missing folder name.
  Not verifiable without the NAS: `docker load` on Docker 20.10, host networking + TOS firewall, restart after NAS reboot,
  `release.sh` end to end over SSH. A local host-network deploy run was blocked by the session's permission classifier.

## Route declaration
T1-T8: delegated single writer (this agent), sequential. Trigger: writer trigger (2+ non-trivial files).
T9: delegated single writer, sequential. Trigger: writer trigger (4 new scripts + docs) and preparation trigger (padelfy reading).

## Verification evidence
- `cd webos && node --test`: 364 tests, 364 pass, 0 fail (baseline before the feature: 319).
- `cd webos && npm run build`: clean, version 1.4.0 injected, 50 scripts compiled; dist ES5/API/CSS guards pass (tests/dist.test.js).
- `git status --short`: only `webos/` and `odd/tasks/` changed; `src/` untouched. No commits made (user instruction).
- Headless desktop Chrome e2e against `dist/` + the real nginx container: photos crossfade, portrait EXIF photo upright and
  pillarboxed, subfolder photo shown, muted video plays, Yellow pauses/resumes the video, next clip follows, settings folder
  browser renders above the playing video.

## Not verifiable here (needs the real TV)
Video + background music at the same time on webOS 3 (single media pipeline), HEVC/.mov/MKV/4K decoding, XHR `Range` +
`arraybuffer` for EXIF on Chromium 38, CSS rotation/object-fit rendering on Chromium 38, performance with thousands of files.

## Next step
User review; first real NAS install (`webos/nas/release.sh --init`, install-compose, MEDIA_<n>, `release.sh`). Commit/PR remain the user's decision (no commits made).
