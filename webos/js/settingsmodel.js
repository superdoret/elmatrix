/* Settings screen model: remote-only navigation as a pure state machine.
 * The DOM layer renders view() and forwards logical keys to handleKey(). */
(function (g) {
  'use strict';
  var E = g.ELM = g.ELM || {};

  function catalog() { return E.catalog || require('./catalog.js'); }
  function settingsApi() { return E.settings || require('./settings.js'); }
  function nasApi() { return E.nas || require('./nas.js'); }
  function folderText(path) { return path ? '/' + path : '/'; }

  var KB_LOWER = ['1234567890', 'qwertyuiop', 'asdfghjklñ', 'zxcvbnm,.-'];
  var KB_UPPER = ['1234567890', 'QWERTYUIOP', 'ASDFGHJKLÑ', 'ZXCVBNM;:_'];
  var KB_SYMBOLS = ['!?¿¡@#$%&*', '()[]{}<>/\\', '|+=:;\'"~^_', 'áéíóúüñÁÉÍÓÚ'];
  var KB_SPECIAL = [
    { act: 'shift', label: 'Aa' }, { act: 'sym', label: '#@' }, { act: 'space', label: 'Espacio' },
    { act: 'del', label: 'Borrar' }, { act: 'ok', label: 'Listo' }, { act: 'cancel', label: 'Cancelar' }
  ];
  var MAX_TEXT = 60;
  var PAGE = 10;                 // rows moved by Left/Right in long lists and result lists
  var MIN_YEAR = 1900, MAX_YEAR = 2100; // from 1900 so birth dates fit
  var MONTHS_ES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  var STATUS_TEXT = { loading: 'Buscando…', empty: 'Sin resultados', offline: 'Sin conexión', idle: '' };

  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function daysInMonth(y, m) { return new Date(Date.UTC(y, m, 0)).getUTCDate(); }
  function ymdString(y, m, d) { return y + '-' + pad2(m) + '-' + pad2(d); }
  function plain(v) { return JSON.parse(JSON.stringify(v)); }

  function keyboardRows(mode) {
    var src = mode === 1 ? KB_UPPER : mode === 2 ? KB_SYMBOLS : KB_LOWER;
    var rows = src.map(function (s) { return s.split('').map(function (ch) { return { ch: ch, label: ch }; }); });
    rows.push(KB_SPECIAL);
    return rows;
  }

  function SettingsModel(settings, opts) {
    this.settings = settings;       // live settings object {global, widgets}
    this.onChange = (opts && opts.onChange) || function () {};
    this.getPin = (opts && opts.getPin) || function () { return false; };   // session pin (not persisted)
    this.setPin = (opts && opts.setPin) || function () {};
    // folder browser: loadListing(url) -> Promise<nginx JSON listing>; onUpdate() asks the view to redraw (async results)
    this.loadListing = (opts && opts.loadListing) || null;
    this.onUpdate = (opts && opts.onUpdate) || function () {};
    this.providers = (opts && opts.providers) || {};                  // search pickers: {cities, places, teams} (see pickers.js)
    this.onAsync = (opts && opts.onAsync) || function () {};          // a search finished later: the view must be redrawn
    this.timers = { set: (opts && opts.setTimeout) || function (f, ms) { return setTimeout(f, ms); }, clear: (opts && opts.clearTimeout) || function (t) { clearTimeout(t); } };
    this.debounceMs = opts && opts.debounceMs !== undefined ? opts.debounceMs : 350;
    this.getPerfSummary = (opts && opts.getPerfSummary) || function () { return []; };   // [{id, name, avg, max, samples}] heaviest first
    this.resetPerf = (opts && opts.resetPerf) || function () {};                      // resetPerf(id) or resetPerf() for all
    this.today = (opts && opts.today) || function () { return new Date(); };
    this.stack = [{ type: 'main', cursor: 0 }];
  }

  SettingsModel.prototype.top = function () { return this.stack[this.stack.length - 1]; };

  SettingsModel.prototype.valueText = function (field, value) {
    switch (field.type) {
      case 'bool': return value ? 'Sí' : 'No';
      case 'select':
        for (var i = 0; i < field.options.length; i++) if (field.options[i].value === value) return field.options[i].label;
        return String(value);
      case 'list': return value.length + (value.length === 1 ? ' elemento' : ' elementos');
      case 'number': return String(value);
      case 'folder': return value ? '/' + value : '/ (raíz)';
      case 'place': return value && value.name ? value.name + (value.country ? ' (' + value.country + ')' : '') : '(sin elegir)';
      case 'team': return value && value.name ? value.name : '(sin elegir)';
      default: return value === '' ? '(vacío)' : String(value);
    }
  };

  /* The music level row edits the station that is playing (or "bundled" for the included music). */
  SettingsModel.prototype.levelKey = function () {
    var g = this.settings.global;
    return g.music_source === 'stream' ? g.music_station : 'bundled';
  };
  SettingsModel.prototype.levelPct = function () {
    var v = this.settings.global.station_levels && this.settings.global.station_levels[this.levelKey()];
    return typeof v === 'number' ? v : 100;
  };
  SettingsModel.prototype._setLevel = function (delta, wrap) {
    var g = this.settings.global, cur = this.levelPct(), next = cur + delta;
    if (next > 100) next = wrap ? 50 : 100;
    if (next < 50) next = wrap ? 100 : 50;
    g.station_levels = g.station_levels || {};
    g.station_levels[this.levelKey()] = next;
    this._changed();
    return { type: 'redraw', toast: 'Nivel: ' + next + '%' };
  };

  SettingsModel.prototype._store = function (row) {
    return row.scope === 'global' ? this.settings.global : this.settings.widgets[row.widgetId].config;
  };

  /* Text of one list entry as the list editor shows it. */
  SettingsModel.prototype.itemLabel = function (field, v) {
    if (field.itemEditor === 'city') {
      var C = E.cities || require('./cities.js'), U0 = E.util || require('./util.js'), pe = C.parseEntry(v, U0.zoneValid);
      return pe.label + (pe.zone ? '' : '  (sin zona: elige una ciudad)'); // OK on it opens the city picker to fix it
    }
    if (field.itemEditor === 'event') {
      var ev = (E.util || require('./util.js')).parseEvent(v), d = ev.date;
      return ev.name + '  ·  ' + (d ? pad2(d.d) + '/' + pad2(d.m) + '/' + d.y : 'fecha inválida') + (ev.yearly ? '  ·  cada año' : '') + (ev.star ? '  ·  destacado' : '');
    }
    return String(v);
  };

  /* Stored indexes in the order the list editor shows them. Events follow the countdown screen order; the stored list is
   * never rewritten for it, so edit and delete work on the stored index. */
  SettingsModel.prototype._listOrder = function (field, list) {
    if (field.itemEditor !== 'event') return list.map(function (v, i) { return i; });
    var U = E.util || require('./util.js');
    return U.orderEvents(list.map(U.parseEvent), U.ymdOfDate(this.today())).map(function (r) { return r.i; });
  };

  /* Alphabetical by display name, ignoring case and accents (independent of the TV's locale data). */
  function nameKey(s) {
    s = String(s).toLowerCase();
    return s.normalize ? s.normalize('NFD').replace(/[̀-ͯ]/g, '') : s;
  }
  function byName(a, b) {
    var x = nameKey(a.name), y = nameKey(b.name);
    return x < y ? -1 : x > y ? 1 : 0;
  }

  /* Next cursor position in a direction, wrapping around and skipping non-selectable category headers. */
  function step(rows, cursor, dir) {
    var n = rows.length, i = cursor;
    do { i = (i + dir + n) % n; } while (rows[i].kind === 'header' && i !== cursor);
    return i;
  }

  SettingsModel.prototype.rows = function (screen) {
    var cat = catalog(), self = this, rows = [];
    if (screen.type === 'main') {
      rows.push({ kind: 'pin' });
      cat.GLOBAL_FIELDS.forEach(function (f) { rows.push({ kind: 'field', scope: 'global', field: f }); });
      rows.push({ kind: 'level' });
      cat.CATEGORIES.forEach(function (c) { // menu order only; the catalog (rotation) order is untouched
        rows.push({ kind: 'header', label: c.name });
        c.ids.map(cat.byId).sort(byName).forEach(function (w) { rows.push({ kind: 'widget', widget: w }); });
      });
      rows.push({ kind: 'perf' });
      rows.push({ kind: 'action', action: 'reset', label: 'Restablecer valores' });
      rows.push({ kind: 'action', action: 'close', label: 'Cerrar' });
    } else if (screen.type === 'widget') {
      var w = cat.byId(screen.id);
      rows.push({ kind: 'enabled', widgetId: w.id });
      w.fields.forEach(function (f) { rows.push({ kind: 'field', scope: 'widget', widgetId: w.id, field: f }); });
      rows.push({ kind: 'action', action: 'runnow', label: 'Mostrar ahora', widgetId: w.id });
      rows.push({ kind: 'action', action: 'back', label: 'Volver' });
    } else if (screen.type === 'list') {
      var f = this._field(screen.id, screen.key), list = this.settings.widgets[screen.id].config[screen.key];
      this._listOrder(f, list).forEach(function (i) { rows.push({ kind: 'item', index: i, label: self.itemLabel(f, list[i]) }); });
      if (list.length < (f.max || 20)) rows.push({ kind: 'action', action: 'add', label: '+ Añadir' });
      if (f.restore) rows.push({ kind: 'action', action: 'restore', label: screen.confirmRestore ? '¿Seguro? OK para restaurar la lista original' : 'Restaurar lista original' });
      rows.push({ kind: 'action', action: 'back', label: 'Volver' });
    } else if (screen.type === 'perf') {
      var sum = this.getPerfSummary();
      sum.forEach(function (m) { rows.push({ kind: 'perfitem', id: m.id, label: m.name, m: m }); });
      if (!sum.length) rows.push({ kind: 'info', label: 'Aún no hay medidas: deja pasar los modos un rato' });
      rows.push({ kind: 'action', action: 'perfreset', label: 'Reiniciar todas las medidas' });
      rows.push({ kind: 'action', action: 'back', label: 'Volver' });
    } else if (screen.type === 'picker') {
      screen.filters.forEach(function (f, i) { rows.push({ kind: 'filter', index: i, filter: f }); });
      rows.push({ kind: 'query' });
      screen.items.forEach(function (it, i) { rows.push({ kind: 'result', index: i, item: it }); });
      rows.push({ kind: 'action', action: 'back', label: 'Volver' });
    } else if (screen.type === 'folder') {
      if (screen.state === 'ready') rows.push({ kind: 'action', action: 'choose', label: '▸ Elegir esta carpeta (' + folderText(screen.path) + ')' });
      if (screen.path && screen.state !== 'nourl') rows.push({ kind: 'action', action: 'up', label: '.. (subir)' });
      if (screen.state === 'ready') screen.dirs.forEach(function (d) { rows.push({ kind: 'dir', name: d, label: d }); });
      else rows.push({ kind: 'status', label: screen.state === 'nourl' ? 'Configurá primero el Servidor NAS' : screen.state === 'error' ? 'No se pudo leer el NAS' : 'Cargando…' });
    }
    void self;
    return rows;
  };

  SettingsModel.prototype.view = function () {
    var s = this.top(), self = this;
    if (s.type === 'keyboard') {
      return {
        mode: 'keyboard', title: s.title, text: s.text, rows: keyboardRows(s.mode).map(function (r) {
          return r.map(function (k) { return { label: k.label }; });
        }), r: s.r, c: s.c, kbMode: s.mode,
        preview: s.preview ? s.preview() : null,
        hint: 'OK: tecla  ·  Verde: borrar  ·  Amarillo: mayúsculas  ·  Azul: símbolos  ·  Atrás: cancelar'
      };
    }
    if (s.type === 'date') return this._dateView(s);
    var rows = this.rows(s), cat = catalog();
    var out = rows.map(function (row, i) {
      var o = { label: '', value: '', focus: i === s.cursor, kind: row.kind, more: false };
      if (row.kind === 'field') {
        var val = self._store(row)[row.field.key];
        o.label = row.field.label; o.value = self.valueText(row.field, val);
        o.more = row.field.type === 'list' || row.field.type === 'text' || row.field.type === 'place' || row.field.type === 'team' || row.field.type === 'folder';
        o.adjustable = !o.more && row.field.type !== 'list';
      } else if (row.kind === 'widget') {
        var st = self.settings.widgets[row.widget.id];
        o.label = row.widget.name; o.value = st.enabled ? 'Activado' : 'Desactivado'; o.on = st.enabled; o.more = true;
      } else if (row.kind === 'level') {
        o.label = 'Nivel de esta estación'; o.value = self.levelPct() + '%'; o.adjustable = true;
      } else if (row.kind === 'pin') {
        o.label = 'Fijar modo actual'; o.value = self.getPin() ? 'Sí' : 'No'; o.adjustable = true; o.on = self.getPin();
      } else if (row.kind === 'enabled') {
        o.label = 'Activado'; o.value = self.settings.widgets[row.widgetId].enabled ? 'Sí' : 'No';
        o.adjustable = true;
      } else if (row.kind === 'perf') {
        var nm = self.getPerfSummary().length;
        o.label = 'Rendimiento por modo'; o.value = nm ? nm + (nm === 1 ? ' modo medido' : ' modos medidos') : 'sin medidas'; o.more = true;
      } else if (row.kind === 'perfitem') {
        o.label = row.label; o.value = row.m.avg.toFixed(1) + ' ms · máx ' + Math.round(row.m.max) + ' · ' + row.m.samples + ' fotogramas';
      } else if (row.kind === 'filter') {
        o.label = row.filter.label; o.value = self._filterLabel(row.filter); o.adjustable = true;
      } else if (row.kind === 'query') {
        o.label = 'Buscar'; o.value = s.query === '' ? '(pulsa OK para escribir)' : s.query; o.more = true;
      } else if (row.kind === 'result') {
        o.label = row.item.label; o.value = row.item.sub || '';
      } else o.label = row.label;
      return o;
    });
    var title = 'Ajustes', hint = '', counter = '';
    var cur = rows[s.cursor];
    if (s.type === 'main') {
      title = 'Ajustes de eLMaTrIx';
      hint = cur && cur.kind === 'widget'
        ? 'OK: activar o desactivar  ·  Derecha: opciones  ·  Atrás: cerrar'
        : 'Arriba/Abajo: mover  ·  Izquierda/Derecha: cambiar  ·  Atrás: cerrar';
      if (cur && cur.kind === 'perf') hint = 'OK o Derecha: ver el coste medio de cada modo  ·  Atrás: cerrar';
      else if (cur && cur.kind === 'field') {
        var fo = cur.field.type === 'select' ? this._optionOf(cur.field, this._store(cur)[cur.field.key]) : null;
        if (fo && fo.description) hint = fo.description; else if (cur.field.help) hint = cur.field.help;
      }
    } else if (s.type === 'widget') {
      title = cat.byId(s.id).name;
      hint = 'OK o Izquierda/Derecha: cambiar  ·  Atrás: volver';
      if (cur && cur.kind === 'field' && cur.field.help) hint = cur.field.help + '  ·  Atrás: volver';
    } else if (s.type === 'list') {
      var f = this._field(s.id, s.key), n = this.settings.widgets[s.id].config[s.key].length;
      title = cat.byId(s.id).name + ': ' + f.label;
      hint = 'OK: editar  ·  Amarillo: borrar  ·  Izquierda/Derecha: saltar de página  ·  Atrás: volver';
      if (f.help) hint = f.help + '  ·  Amarillo: borrar';
      counter = n + (n === 1 ? ' elemento' : ' elementos') + (cur && cur.kind === 'item' ? '  ·  ' + (s.cursor + 1) + '/' + n : '');
    } else if (s.type === 'folder') {
      title = cat.byId(s.widgetId).name + ': ' + this._field(s.widgetId, s.key).label + ' ' + folderText(s.path);
      hint = 'OK: entrar o elegir  ·  Atrás: subir o salir';
    } else if (s.type === 'perf') {
      title = 'Rendimiento por modo';
      hint = 'Ordenado de más a menos coste (ms por fotograma: dibujo + pantalla)  ·  OK en un modo: reiniciar su medida  ·  Atrás: volver';
      counter = 'estimación, no es CPU real';
    } else if (s.type === 'picker') {
      title = s.title;
      hint = 'OK: elegir  ·  Izquierda/Derecha: cambiar filtro o saltar de página  ·  Atrás: volver';
      var nres = s.items.length;
      counter = STATUS_TEXT[s.status] || (nres ? nres + (nres === 1 ? ' resultado' : ' resultados') : '');
      if (s.status === 'idle' && s.provider.minChars) counter = 'Escribe al menos ' + s.provider.minChars + ' letras';
    }
    return { mode: 'menu', title: title, rows: out, cursor: s.cursor, hint: hint, type: s.type, counter: counter, status: s.type === 'picker' ? s.status : '' };
  };

  SettingsModel.prototype._optionOf = function (field, value) {
    for (var i = 0; i < field.options.length; i++) if (field.options[i].value === value) return field.options[i];
    return null;
  };

  SettingsModel.prototype._filterLabel = function (filter) {
    var o = filter.options[filter.idx || 0];
    return o ? o.label : '';
  };

  SettingsModel.prototype._dateView = function (s) {
    var dow = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'][new Date(Date.UTC(s.y, s.m - 1, s.d)).getUTCDay()];
    return {
      mode: 'date', title: s.title, col: s.col,
      cols: [{ label: 'Día', value: pad2(s.d) }, { label: 'Mes', value: MONTHS_ES[s.m - 1] }, { label: 'Año', value: String(s.y) },
        { label: 'Repetir', value: s.yearly ? 'Cada año' : 'Una sola vez', wide: true },
        { label: 'Destacado', value: s.star ? 'Sí' : 'No', wide: true }],
      summary: dow + ' ' + s.d + ' de ' + MONTHS_ES[s.m - 1] + ' de ' + s.y + (s.yearly ? '  ·  se repite cada año' : '') + (s.star ? '  ·  destacado' : ''),
      hint: 'Izquierda/Derecha: día, mes, año, repetir o destacar  ·  Arriba/Abajo: cambiar  ·  OK: aceptar  ·  Atrás: cancelar'
    };
  };

  SettingsModel.prototype._field = function (widgetId, key) {
    var w = catalog().byId(widgetId);
    for (var i = 0; i < w.fields.length; i++) if (w.fields[i].key === key) return w.fields[i];
    return null;
  };

  SettingsModel.prototype._changed = function () { this.onChange(this.settings); };

  // Change a field with left/right (dir = -1/+1) or OK (dir = +1).
  SettingsModel.prototype._adjust = function (store, field, dir) {
    var S = settingsApi(), cur = store[field.key], next = cur;
    if (field.type === 'bool') next = !cur;
    else if (field.type === 'number') {
      var step = field.step || 1;
      next = cur + dir * step;
      if (field.max !== undefined && next > field.max) next = dir > 0 && cur === field.max ? field.min : field.max;
      if (field.min !== undefined && next < field.min) next = dir < 0 && cur === field.min ? field.max : field.min;
    } else if (field.type === 'select') {
      var idx = 0;
      field.options.forEach(function (o, i) { if (o.value === cur) idx = i; });
      next = field.options[(idx + dir + field.options.length) % field.options.length].value;
    } else if (field.type === 'text' && field.presets) {
      var pi = field.presets.indexOf(cur);
      next = field.presets[(pi + dir + field.presets.length) % field.presets.length];
    } else return false;
    store[field.key] = S.coerceField(field, next);
    this._changed();
    return true;
  };

  /* opts: {maxLen, onText(text) called after every edit, preview() -> {status, lines} shown under the text} */
  SettingsModel.prototype._openKeyboard = function (title, text, done, opts) {
    this.stack.push({ type: 'keyboard', title: title, text: text, mode: 0, r: 1, c: 0, done: done,
      maxLen: (opts && opts.maxLen) || MAX_TEXT, onText: opts && opts.onText, preview: opts && opts.preview });
  };

  SettingsModel.prototype._pop = function () {
    if (this.stack.length > 1) {
      var s = this.stack.pop();
      if (s.type === 'picker') { s.seq++; if (s.timer) this.timers.clear(s.timer); }
    }
  };

  SettingsModel.prototype.isKeyboard = function () { return this.top().type === 'keyboard'; };

  /* Insert a physical keyboard character while the on-screen keyboard is open. */
  SettingsModel.prototype.typeChar = function (ch) {
    var s = this.top();
    if (s.type === 'keyboard' && ch.length === 1 && s.text.length < s.maxLen) { s.text += ch; if (s.onText) s.onText(s.text); }
  };
  SettingsModel.prototype.backspace = function () {
    var s = this.top();
    if (s.type === 'keyboard') { s.text = s.text.slice(0, -1); if (s.onText) s.onText(s.text); }
  };
  SettingsModel.prototype.finishKeyboard = function () {
    var s = this.stack.pop();
    s.done(s.text.trim());
    this._changed();
  };

  SettingsModel.prototype._keyboardKey = function (name) {
    var s = this.top();
    var rows = keyboardRows(s.mode);
    switch (name) {
      case 'up': s.r = (s.r + rows.length - 1) % rows.length; break;
      case 'down': s.r = (s.r + 1) % rows.length; break;
      case 'left': s.c = (s.c + rows[s.r].length - 1) % rows[s.r].length; break;
      case 'right': s.c = (s.c + 1) % rows[s.r].length; break;
      case 'green': this.backspace(); break;
      case 'yellow': s.mode = s.mode === 1 ? 0 : 1; break;
      case 'blue': s.mode = s.mode === 2 ? 0 : 2; break;
      case 'back': this._pop(); return { type: 'redraw' };
      case 'ok': {
        var key = rows[s.r][Math.min(s.c, rows[s.r].length - 1)];
        if (key.ch !== undefined) { this.typeChar(key.ch); if (s.mode === 1) s.mode = 0; }
        else if (key.act === 'shift') s.mode = s.mode === 1 ? 0 : 1;
        else if (key.act === 'sym') s.mode = s.mode === 2 ? 0 : 2;
        else if (key.act === 'space') this.typeChar(' ');
        else if (key.act === 'del') this.backspace();
        else if (key.act === 'cancel') this._pop();
        else if (key.act === 'ok') this.finishKeyboard();
        break;
      }
      default: return null;
    }
    // keep the column valid after a row or mode change
    var nr = keyboardRows(s.mode);
    s.c = Math.min(s.c, nr[s.r].length - 1);
    return { type: 'redraw' };
  };

  /* ---- generic list editor ---- */

  SettingsModel.prototype._listOf = function (s) { return this.settings.widgets[s.id].config[s.key]; };

  // Keep the cursor inside the rows after the list changed length.
  SettingsModel.prototype._clampCursor = function (s) { s.cursor = Math.max(0, Math.min(s.cursor, this.rows(s).length - 1)); };

  // Move the cursor of list screen `s` to the row of the stored entry `index` (it may have changed place).
  SettingsModel.prototype._focusItem = function (s, index) {
    this.rows(s).forEach(function (row, i) { if (row.kind === 'item' && row.index === index) s.cursor = i; });
  };

  /* Add (index === -1) or edit the entry `index` of the list screen `s` with the editor its field asks for. */
  SettingsModel.prototype._editItem = function (s, index) {
    var self = this, f = this._field(s.id, s.key), list = this._listOf(s), cur = index >= 0 ? list[index] : '';
    var put = function (v) { if (index >= 0) list[index] = v; else if (list.indexOf(v) < 0) list.push(v); };
    if (f.itemEditor === 'city') {
      this._openPicker('cities', 'Elegir ciudad', function (item) { put(item.value); });
    } else if (f.itemEditor === 'event') {
      var ev = (E.util || require('./util.js')).parseEvent(cur), today = this.today();
      this._openKeyboard('Nombre del evento', ev.name, function (name) {
        name = name.replace(/\|/g, ' ').trim();
        if (!name) { if (index >= 0) { list.splice(index, 1); self._clampCursor(s); } return; }
        var d = ev.date || { y: today.getFullYear(), m: today.getMonth() + 1, d: today.getDate() };
        self._openDate('Fecha de «' + name + '»', d, ev, function (picked) {
          var line = name + '|' + ymdString(picked.y, picked.m, picked.d) + (picked.yearly ? '|yearly' : '') + (picked.star ? '|star' : '');
          put(line);
          self._focusItem(s, index >= 0 ? index : list.indexOf(line));
          self._changed();
        });
      }, { maxLen: 40 });
    } else {
      this._openKeyboard(f.label, cur, function (v) {
        if (v) put(v); else if (index >= 0) { list.splice(index, 1); self._clampCursor(s); }
      }, { maxLen: f.maxLen || MAX_TEXT });
    }
  };

  /* ---- date picker ---- */

  SettingsModel.prototype._openDate = function (title, ymd, flags, done) {
    var y = Math.max(MIN_YEAR, Math.min(MAX_YEAR, ymd.y));
    this.stack.push({ type: 'date', title: title, y: y, m: ymd.m, d: Math.min(ymd.d, daysInMonth(y, ymd.m)), yearly: flags.yearly, star: flags.star, col: 0, done: done });
  };

  SettingsModel.prototype._dateKey = function (name) {
    var s = this.top();
    switch (name) {
      case 'left': s.col = (s.col + 4) % 5; break;
      case 'right': s.col = (s.col + 1) % 5; break;
      case 'up': case 'down': {
        var dir = name === 'up' ? 1 : -1;
        if (s.col === 0) { var dim = daysInMonth(s.y, s.m); s.d = ((s.d - 1 + dir + dim) % dim) + 1; }
        else if (s.col === 1) s.m = ((s.m - 1 + dir + 12) % 12) + 1;
        else if (s.col === 2) s.y = Math.max(MIN_YEAR, Math.min(MAX_YEAR, s.y + dir));
        else if (s.col === 3) s.yearly = !s.yearly;
        else s.star = !s.star;
        s.d = Math.min(s.d, daysInMonth(s.y, s.m)); // changing month or year never leaves an impossible day
        break;
      }
      case 'ok': { this.stack.pop(); s.done({ y: s.y, m: s.m, d: s.d, yearly: s.yearly, star: s.star }); this._changed(); break; }
      case 'back': this.stack.pop(); break;
      default: return null;
    }
    return { type: 'redraw' };
  };

  /* ---- search picker ---- */

  /* provider: key in this.providers. done(item) receives the chosen {label, sub, value}. */
  SettingsModel.prototype._openPicker = function (providerName, title, done) {
    var provider = this.providers[providerName];
    if (!provider) return null;
    var self = this;
    var s = { type: 'picker', title: title, provider: provider, providerName: providerName, query: '', items: [], status: 'idle', cursor: 0, seq: 0, timer: null, done: done,
      filters: provider.filters.map(function (f) { return { label: f.label, options: f.options, idx: 0 }; }) };
    this.stack.push(s);
    if (provider.refreshFilters) {
      provider.refreshFilters().then(function (fresh) {
        if (self.stack.indexOf(s) < 0) return;
        fresh.forEach(function (f, i) { if (s.filters[i]) { var keep = s.filters[i].options[s.filters[i].idx].value; s.filters[i].options = f.options; s.filters[i].idx = 0; f.options.forEach(function (o, k) { if (o.value === keep) s.filters[i].idx = k; }); } });
        self.onAsync();
      }, function () { /* keep the built-in options */ });
    }
    this._pickerSearch(s, true);
    s.cursor = this._queryRow(s);
    if (provider.remote) this._openPickerKeyboard(s); // typing is the first thing needed
    return { type: 'redraw' };
  };

  SettingsModel.prototype._queryRow = function (s) { return s.filters.length; };

  SettingsModel.prototype._openPickerKeyboard = function (s) {
    var self = this;
    this._openKeyboard(s.title, s.query, function () { s.cursor = self._queryRow(s) + (s.items.length ? 1 : 0); /* the query is already live; land on the first result */ }, {
      maxLen: 40,
      onText: function (text) { s.query = text; s.cursor = self._queryRow(s); self._pickerSearch(s, false); },
      preview: function () {
        var lines = s.items.slice(0, 4).map(function (it) { return it.label + (it.sub ? '  ·  ' + it.sub : ''); });
        var info = s.status === 'ok' ? s.items.length + (s.items.length === 1 ? ' resultado' : ' resultados') : (STATUS_TEXT[s.status] || (s.provider.minChars ? 'Escribe al menos ' + s.provider.minChars + ' letras' : ''));
        return { status: info, lines: lines };
      }
    });
  };

  /* Run the provider search for the current query and filters. Remote searches are debounced while typing and
   * an answer for an outdated query is ignored (seq). */
  SettingsModel.prototype._pickerSearch = function (s, immediate) {
    var self = this, p = s.provider, seq = ++s.seq, q = s.query.trim();
    if (s.timer) { this.timers.clear(s.timer); s.timer = null; }
    var run = function () {
      s.timer = null;
      var res = p.search(q, s.filters.map(function (f) { return f.options[f.idx].value; }));
      if (res && typeof res.then === 'function') {
        s.status = 'loading';
        res.then(function (items) {
          if (seq !== s.seq) return;
          s.items = items; s.status = items.length ? 'ok' : 'empty'; self._clampCursor(s); self.onAsync();
        }, function () {
          if (seq !== s.seq) return;
          s.items = []; s.status = 'offline'; self._clampCursor(s); self.onAsync();
        });
      } else { s.items = res; s.status = res.length ? 'ok' : 'empty'; self._clampCursor(s); }
    };
    if (q.length < (p.minChars || 0)) { s.items = []; s.status = 'idle'; return; }
    if (immediate || !p.remote) run();
    else { s.items = []; s.status = 'loading'; s.timer = this.timers.set(run, this.debounceMs); }
  };

  /* name: up/down/left/right/ok/back/red/green/yellow/blue.
   * Returns null or an effect: {type:'close'|'runNow'|'redraw'|'reset', id?} */
  SettingsModel.prototype.handleKey = function (name) {
    var s = this.top();
    if (s.type === 'keyboard') return this._keyboardKey(name);
    if (s.type === 'date') return this._dateKey(name);
    var rows = this.rows(s), row = rows[s.cursor];
    if (s.confirmRestore && name !== 'ok') s.confirmRestore = false; // any other key cancels the "are you sure"
    switch (name) {
      case 'up': s.cursor = step(rows, s.cursor, -1); return { type: 'redraw' };
      case 'down': s.cursor = step(rows, s.cursor, 1); return { type: 'redraw' };
      case 'back':
        if (s.type === 'folder' && s.path && s.state !== 'nourl') { this._folderUp(s); return { type: 'redraw' }; }
        if (this.stack.length > 1) { this._pop(); return { type: 'redraw' }; }
        return { type: 'close' };
      case 'red': return { type: 'close' };
      case 'left': case 'right': {
        var dir = name === 'right' ? 1 : -1;
        if (s.type === 'list' || (s.type === 'picker' && row.kind !== 'filter')) { // page through long lists
          s.cursor = Math.max(0, Math.min(rows.length - 1, s.cursor + dir * PAGE));
          return { type: 'redraw' };
        }
        if (row.kind === 'filter') {
          var fl = row.filter; fl.idx = (fl.idx + dir + fl.options.length) % fl.options.length;
          this._pickerSearch(s, true);
          return { type: 'redraw' };
        }
        if (row.kind === 'field') {
          var st = this._store(row), ft = row.field.type;
          if ((ft === 'list' || ft === 'place' || ft === 'team' || ft === 'folder') && dir > 0) return this._open(row);
          if (this._adjust(st, row.field, dir)) return { type: 'redraw' };
        } else if (row.kind === 'level') {
          return this._setLevel(dir * 5, false);
        } else if (row.kind === 'pin') {
          this.setPin(!this.getPin()); return { type: 'redraw' };
        } else if (row.kind === 'enabled') {
          var ws = this.settings.widgets[row.widgetId]; ws.enabled = !ws.enabled; this._changed(); return { type: 'redraw' };
        } else if (row.kind === 'perf' && dir > 0) {
          return this._ok(row, s);
        } else if (row.kind === 'widget' && dir > 0) {
          this.stack.push({ type: 'widget', id: row.widget.id, cursor: 0 }); return { type: 'redraw' };
        }
        return null;
      }
      case 'yellow':
        if (s.type === 'list' && row.kind === 'item') {
          this._listOf(s).splice(row.index, 1);
          this._clampCursor(s);
          this._changed();
          return { type: 'redraw' };
        }
        return null;
      case 'ok': return this._ok(row, s);
      default: return null;
    }
  };

  /* Open the editor of a list / place / team field. */
  SettingsModel.prototype._open = function (row) {
    var f = row.field, st = this._store(row);
    if (f.type === 'list') { this.stack.push({ type: 'list', id: row.widgetId, key: f.key, cursor: 0 }); return { type: 'redraw' }; }
    if (f.type === 'folder') {
      var scr = { type: 'folder', widgetId: row.widgetId, key: f.key, path: nasApi().cleanPath(this._store(row)[f.key]), state: 'loading', dirs: [], cursor: 0, seq: 0 };
      this.stack.push(scr);
      this._loadFolder(scr);
      return { type: 'redraw' };
    }
    if (f.type === 'place' || f.type === 'team') {
      var self = this;
      if (!this._openPicker(f.picker, f.type === 'place' ? 'Buscar ciudad' : 'Buscar equipo', function (item) { st[f.key] = settingsApi().coerceField(f, plain(item.value)); self._changed(); })) return null;
      return { type: 'redraw' };
    }
    return null;
  };

  /* Folder browser: list the subfolders of screen.path on the NAS (nginx JSON listing). Late answers for a folder the
   * user already left are ignored. */
  SettingsModel.prototype._loadFolder = function (scr) {
    var N = nasApi(), base = N.normalizeBase(this.settings.global.nas_url), self = this, seq = ++scr.seq;
    scr.cursor = 0; scr.dirs = [];
    if (!base) { scr.state = 'nourl'; return; }
    if (!this.loadListing) { scr.state = 'error'; return; }
    scr.state = 'loading';
    var url = N.dirUrl(base, scr.path);
    Promise.resolve().then(function () { return self.loadListing(url); }).then(function (json) {
      if (seq !== scr.seq || self.top() !== scr) return;
      scr.dirs = N.parseListing(json).dirs; scr.state = 'ready'; scr.cursor = 0;
      self.onUpdate();
    }, function () {
      if (seq !== scr.seq || self.top() !== scr) return;
      scr.state = 'error';
      self.onUpdate();
    });
  };
  SettingsModel.prototype._folderUp = function (scr) {
    scr.path = scr.path.split('/').slice(0, -1).join('/');
    this._loadFolder(scr);
  };

  SettingsModel.prototype._ok = function (row, s) {
    var self = this;
    if (row.kind === 'pin') { this.setPin(!this.getPin()); return { type: 'redraw' }; }
    if (row.kind === 'level') return this._setLevel(5, true);
    if (row.kind === 'perf') { this.stack.push({ type: 'perf', cursor: 0 }); return { type: 'redraw' }; }
    if (row.kind === 'perfitem') { this.resetPerf(row.id); this._clampCursor(s); return { type: 'redraw', toast: 'Medida de «' + row.label + '» reiniciada' }; }
    if (row.kind === 'widget') {
      var ws = this.settings.widgets[row.widget.id]; ws.enabled = !ws.enabled; this._changed(); return { type: 'redraw' };
    }
    if (row.kind === 'enabled') {
      var w2 = this.settings.widgets[row.widgetId]; w2.enabled = !w2.enabled; this._changed(); return { type: 'redraw' };
    }
    if (row.kind === 'field') {
      var st = this._store(row), f = row.field;
      if (f.type === 'list' || f.type === 'place' || f.type === 'team' || f.type === 'folder') return this._open(row);
      if (f.type === 'text') {
        var start = st[f.key] === '' && f.format === 'url' ? 'http://' : st[f.key];
        this._openKeyboard(f.label, start, function (v) { st[f.key] = settingsApi().coerceField(f, v); }, { maxLen: f.maxLen || MAX_TEXT });
        return { type: 'redraw' };
      }
      this._adjust(st, f, 1);
      return { type: 'redraw' };
    }
    if (row.kind === 'item') { this._editItem(s, row.index); return { type: 'redraw' }; }
    if (row.kind === 'filter') return this.handleKey('right');
    if (row.kind === 'query') { this._openPickerKeyboard(s); return { type: 'redraw' }; }
    if (row.kind === 'result') {
      this.stack.pop();
      s.seq++; if (s.timer) this.timers.clear(s.timer);
      s.done(row.item);
      this._changed();
      return { type: 'redraw' };
    }
    if (row.kind === 'dir') {
      s.path = s.path ? s.path + '/' + row.name : row.name;
      this._loadFolder(s);
      return { type: 'redraw' };
    }
    if (row.kind === 'action') {
      switch (row.action) {
        case 'up': this._folderUp(s); return { type: 'redraw' };
        case 'choose': {
          var fs = this.settings.widgets[s.widgetId].config, ff = this._field(s.widgetId, s.key);
          fs[s.key] = settingsApi().coerceField(ff, s.path);
          this._pop();
          this._changed();
          return { type: 'redraw', toast: ff.label + ': ' + folderText(fs[s.key]) };
        }
        case 'add':
          if (s.type === 'list') { this._editItem(s, -1); return { type: 'redraw' }; }
          break;
        case 'restore': {
          if (!s.confirmRestore) { s.confirmRestore = true; return { type: 'redraw' }; }
          var fld = this._field(s.id, s.key);
          this.settings.widgets[s.id].config[s.key] = plain(fld.def);
          s.confirmRestore = false; s.cursor = 0;
          this._changed();
          return { type: 'redraw', toast: 'Lista original restaurada' };
        }
        case 'perfreset': this.resetPerf(); s.cursor = 0; return { type: 'redraw', toast: 'Medidas reiniciadas' };
        case 'back': this._pop(); return { type: 'redraw' };
        case 'close': return { type: 'close' };
        case 'runnow': return { type: 'runNow', id: row.widgetId };
        case 'reset': {
          var fresh = settingsApi().defaults();
          this.settings.global = fresh.global; this.settings.widgets = fresh.widgets;
          this._changed();
          return { type: 'redraw' };
        }
        default: break;
      }
    }
    void self;
    return null;
  };

  var api = { SettingsModel: SettingsModel, keyboardRows: keyboardRows };
  E.settingsmodel = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : global);
