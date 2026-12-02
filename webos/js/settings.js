/* Settings: defaults from the catalog, coercion/merge of untrusted JSON, localStorage store. */
(function (g) {
  'use strict';
  var E = g.ELM = g.ELM || {};
  var STORAGE_KEY = 'elmatrix.settings.v1';
  var SCHEMA = 3; // 2: default background station is Kiss FM; 3: forecast `place` and sports `team` are structured values (old `city`/`team` texts migrate)

  function catalog() { return E.catalog || require('./catalog.js'); }
  function nas() { return E.nas || require('./nas.js'); }
  var MAX_FOLDER = 200;

  function clone(v) { return JSON.parse(JSON.stringify(v)); }
  function isObj(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }

  function str(v, max) { return typeof v === 'string' || typeof v === 'number' ? String(v).trim().slice(0, max || 60) : ''; }

  /* Forecast place: {name, lat, lon, timezone, region, country}. A bare name (migrated text) is kept as pending: the widget
   * geocodes it once and stores the result. */
  function coercePlace(value, def) {
    if (typeof value === 'string') { var nm = str(value); return nm ? { name: nm, pending: true } : clone(def); }
    if (!isObj(value)) return clone(def);
    var name = str(value.name);
    if (!name) return clone(def);
    var lat = Number(value.lat), lon = Number(value.lon);
    if (value.lat === null || value.lon === null || value.lat === '' || value.lon === '' || !isFinite(lat) || !isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return { name: name, pending: true };
    return { name: name, lat: lat, lon: lon, timezone: str(value.timezone), region: str(value.region), country: str(value.country) };
  }

  /* Sports team: {id, name, sport, league, leagueId, country}. A bare name (migrated text) has no id: the widget looks it up. */
  function coerceTeam(value, def) {
    if (typeof value === 'string') { var nm = str(value); return nm ? { name: nm } : clone(def); }
    if (!isObj(value)) return clone(def);
    var name = str(value.name);
    if (!name) return clone(def);
    return { id: str(value.id, 20), name: name, sport: str(value.sport), league: str(value.league), leagueId: str(value.leagueId, 20), country: str(value.country) };
  }

  /* World-clock entries saved by older versions could be a bare label ("Buenos Aires") without a zone: look the zone up in the
   * city list so the entry works again. Entries that cannot be resolved are kept as they are (the widget and the editor flag them). */
  function healCity(entry) {
    var C = E.cities || require('./cities.js'), U = E.util || require('./util.js');
    var r = C.parseEntry(entry, U.zoneValid);
    return r.zone && r.healed ? r.label + '|' + r.zone : entry;
  }

  function coerceField(field, value) {
    var def = field.def;
    switch (field.type) {
      case 'number': {
        var n = typeof value === 'number' ? value : parseFloat(value);
        if (!isFinite(n)) return def;
        if (field.min !== undefined && n < field.min) n = field.min;
        if (field.max !== undefined && n > field.max) n = field.max;
        return n;
      }
      case 'bool':
        if (typeof value === 'boolean') return value;
        if (value === 'true' || value === 1) return true;
        if (value === 'false' || value === 0) return false;
        return def;
      case 'select': {
        var opts = field.options || [];
        for (var i = 0; i < opts.length; i++) {
          if (opts[i].value === value || String(opts[i].value) === String(value)) return opts[i].value;
        }
        return def;
      }
      case 'list': {
        if (typeof value === 'string') value = value.split(/\r?\n/);
        if (!Array.isArray(value)) return clone(def);
        var items = value.map(function (s) { return String(s).trim().slice(0, field.maxLen || 200); }).filter(Boolean).slice(0, field.max || 20);
        return field.itemEditor === 'city' ? items.map(healCity) : items;
      }
      case 'place': return coercePlace(value, def);
      case 'team': return coerceTeam(value, def);
      case 'color':
        return /^#[0-9a-f]{6}$/i.test(String(value)) ? String(value).toLowerCase() : def;
      case 'folder': { // relative NAS folder path
        if (typeof value !== 'string' && typeof value !== 'number') return def;
        return nas().cleanPath(String(value)).slice(0, MAX_FOLDER).replace(/\/+$/, '');
      }
      default: { // text
        if (typeof value !== 'string' && typeof value !== 'number') return def;
        var txt = String(value).trim().slice(0, field.maxLen || 60);
        return field.format === 'url' ? nas().normalizeBase(txt) : txt; // only http(s) server addresses are kept
      }
    }
  }

  function defaultConfig(widget) {
    var cfg = {};
    widget.fields.forEach(function (f) { cfg[f.key] = clone(f.def); });
    return cfg;
  }

  function defaults() {
    var cat = catalog();
    var s = { global: {}, widgets: {} };
    cat.GLOBAL_FIELDS.forEach(function (f) { s.global[f.key] = f.def; });
    s.global.station_levels = {};
    cat.WIDGETS.forEach(function (w) {
      s.widgets[w.id] = { enabled: !!w.def_enabled, config: defaultConfig(w) };
    });
    return s;
  }

  // Per-station user levels (percent 50..100 in steps of 5); unknown ids and junk are dropped.
  function coerceLevels(raw) {
    var out = {}, ST = E.stations || require('./music/stations.js'), valid = ST.levelKeys();
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
    valid.forEach(function (k) {
      if (!(k in raw)) return;
      var n = Number(raw[k]);
      if (!isFinite(n)) return;
      out[k] = Math.max(50, Math.min(100, Math.round(n / 5) * 5));
    });
    return out;
  }

  /* Merge untrusted stored data over the defaults. Unknown keys and widgets are dropped,
   * wrong types fall back to the default, numbers are clamped. */
  function merge(raw) {
    var cat = catalog();
    var out = defaults();
    if (!isObj(raw)) return out;
    if (isObj(raw.global)) {
      out.global.station_levels = coerceLevels(raw.global.station_levels);
      cat.GLOBAL_FIELDS.forEach(function (f) {
        if (f.key in raw.global) out.global[f.key] = coerceField(f, raw.global[f.key]);
      });
    }
    if (isObj(raw.widgets)) {
      cat.WIDGETS.forEach(function (w) {
        var r = raw.widgets[w.id];
        if (!isObj(r)) return;
        if (typeof r.enabled === 'boolean') out.widgets[w.id].enabled = r.enabled;
        if (isObj(r.config)) {
          w.fields.forEach(function (f) {
            if (f.key in r.config) out.widgets[w.id].config[f.key] = coerceField(f, r.config[f.key]);
            else if (f.legacy && f.legacy in r.config) { // value saved by an older version under another key/shape
              var old = r.config[f.legacy];
              out.widgets[w.id].config[f.key] = typeof old === 'string' && old.trim().toLowerCase() === String(f.def.name || '').toLowerCase() ? clone(f.def) : coerceField(f, old);
            }
          });
        }
      });
    }
    return out;
  }

  function getStorage() {
    try { return g.localStorage || null; } catch (e) { return null; }
  }

  /* Store with an injectable storage (defaults to localStorage). Never throws. */
  function Store(storage) {
    this.storage = storage === undefined ? getStorage() : storage;
    this.data = this.load();
  }
  Store.prototype.load = function () {
    try {
      var txt = this.storage && this.storage.getItem(STORAGE_KEY);
      var raw = txt ? JSON.parse(txt) : null;
      // Migration: before schema 2 the whole settings object (including the then-default station) was persisted, so a stored
      // 'dronezone' cannot be told from an explicit pick. Treat it as unset so such users get the new default (Kiss FM).
      if (raw && typeof raw === 'object' && !(raw._v >= 2) && raw.global && raw.global.music_station === 'dronezone') delete raw.global.music_station;
      return merge(raw);
    } catch (e) { return defaults(); }
  };
  Store.prototype.save = function () {
    try { if (!this.storage) return false; this.storage.setItem(STORAGE_KEY, JSON.stringify(Object.assign({ _v: SCHEMA }, this.data))); return true; }
    catch (e) { return false; }
  };
  Store.prototype.reset = function () { this.data = defaults(); this.save(); };

  var api = { coerceLevels: coerceLevels, STORAGE_KEY: STORAGE_KEY, coerceField: coerceField, coercePlace: coercePlace, coerceTeam: coerceTeam, defaults: defaults, merge: merge, Store: Store, defaultConfig: defaultConfig };
  E.settings = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : global);
