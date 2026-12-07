/* Widget catalog for the TV app. Ids, names and fields follow src/catalog.py (Spanish UI copy). */
(function (g) {
  'use strict';
  var E = g.ELM = g.ELM || {};
  var STATIONS = E.stations || require('./music/stations.js');
  var DATA = E.data || require('./data.js'); // default phrases and words
  var PERF = E.perf || require('./perf.js');  // performance levels

  function opts() {
    var out = [];
    for (var i = 0; i < arguments.length; i++) out.push({ value: arguments[i][0], label: arguments[i][1] });
    return out;
  }
  function duration(def, lo, hi) {
    return { key: 'duration', label: 'Duración (segundos)', type: 'number', def: def, min: lo || 3, max: hi || 120, step: 1,
      help: 'Cuánto tiempo se muestra el widget.' };
  }

  // ---- NAS media modes (real photos/videos from the user's NAS, see webos/nas/) ----
  function nasFolder(def) {
    return { key: 'folder', label: 'Carpeta', type: 'folder', def: def || '', help: 'Carpeta del NAS. OK para elegirla navegando por las carpetas.' };
  }
  function nasCommon() {
    return [
      { key: 'include_subfolders', label: 'Incluir subcarpetas', type: 'bool', def: true },
      { key: 'order', label: 'Orden', type: 'select', def: 'random', options: opts(['random', 'Al azar'], ['sequence', 'En orden']) }
    ];
  }
  function visitDuration() {
    return { key: 'duration', label: 'Duración de la visita (segundos)', type: 'number', def: 120, min: 10, max: 3600, step: 10,
      help: 'Cuánto dura cada visita antes de volver a la rotación.' };
  }
  function videoFields(folderDef, soundDef) {
    var c = nasCommon();
    return [nasFolder(folderDef), c[0],
      { key: 'seconds_per_video', label: 'Segundos por video', type: 'number', def: 0, min: 0, max: 600, step: 5, help: '0 = el video completo.' },
      { key: 'sound', label: 'Sonido', type: 'select', def: soundDef, options: opts(['video', 'Audio del video'], ['mute', 'Sin sonido']) },
      c[1], visitDuration()];
  }

  // Default places and teams (structured values; the pickers in the settings screen produce the same shape)
  var DEFAULT_PLACE = { name: 'Barcelona', lat: 41.38879, lon: 2.15899, timezone: 'Europe/Madrid', region: 'Cataluña', country: 'España' };
  var DEFAULT_TEAM = { id: '133739', name: 'Barcelona', sport: 'Soccer', league: 'Spanish La Liga', leagueId: '4335', country: 'Spain' };

  var WIDGETS = [
    { id: 'phrases', name: 'Frases positivas', description: 'Frases positivas con efectos de color.', category: 'Texto', network: false, def_enabled: true,
      fields: [
        { key: 'speed', label: 'Velocidad', type: 'select', def: 90, options: opts([60, 'Lenta'], [90, 'Normal'], [130, 'Rápida']) },
        { key: 'phrases', label: 'Lista de frases', type: 'list', def: DATA.phrases, max: 300, maxLen: 160, restore: true,
          help: 'OK: editar frase  ·  Si la lista queda vacía se usan las originales.' }
      ] },
    { id: 'word', name: 'Palabra', description: 'Una palabra aleatoria que entra deslizándose.', category: 'Texto', network: false, def_enabled: true,
      fields: [duration(8, 3, 60),
        { key: 'words', label: 'Lista de palabras', type: 'list', def: DATA.words, max: 600, maxLen: 24, restore: true,
          help: 'OK: editar palabra  ·  Si la lista queda vacía se usan las originales.' }] },
    { id: 'clock', name: 'Reloj', description: 'Hora y fecha en grande.', category: 'Reloj', network: false, def_enabled: true,
      fields: [
        { key: 'format24h', label: 'Formato 24 horas', type: 'bool', def: true },
        { key: 'show_date', label: 'Mostrar fecha', type: 'bool', def: true },
        duration(10, 3, 120)
      ] },
    { id: 'tetris', name: 'Reloj Tetris', description: 'La hora formada por piezas de Tetris que caen y se acomodan.', category: 'Reloj', network: false, def_enabled: true,
      fields: [
        { key: 'format24h', label: 'Formato 24 horas', type: 'bool', def: true },
        duration(25, 5, 120)
      ] },
    { id: 'worldclock', name: 'Reloj mundial', description: 'Hora actual en varias ciudades.', category: 'Reloj', network: false, def_enabled: true,
      fields: [
        { key: 'zones', label: 'Ciudades', type: 'list', def: ['Barcelona|Europe/Madrid', 'Rosario|America/Argentina/Cordoba', 'Tokyo|Asia/Tokyo'],
          itemEditor: 'city', max: 6, help: 'Se muestran hasta 6 ciudades. Añade con + Añadir y elige de la lista.' },
        { key: 'format24h', label: 'Formato 24 horas', type: 'bool', def: true },
        duration(10)
      ] },
    { id: 'countdown', name: 'Cuenta regresiva', description: 'Días que faltan para tus fechas importantes.', category: 'Reloj', network: false, def_enabled: true,
      fields: [
        { key: 'events', label: 'Eventos', type: 'list', def: ['Año nuevo|2027-01-01'], itemEditor: 'event', max: 60,
          help: 'OK en un evento para editar su nombre y fecha hacer que se repita cada año o destacarlo. En pantalla salen los del próximo mes.' },
        { key: 'show_past', label: 'Mostrar eventos pasados', type: 'bool', def: false },
        duration(8)
      ] },
    { id: 'rates', name: 'Cotizaciones', description: 'Precio de criptomonedas y dólar en Argentina.', category: 'Finanzas', network: true, def_enabled: true,
      fields: [
        { key: 'assets', label: 'Criptomonedas', type: 'list', def: ['bitcoin', 'ethereum'], help: 'Un id de CoinGecko por línea (por ejemplo: bitcoin).' },
        { key: 'vs_currency', label: 'Moneda de referencia', type: 'select', def: 'usd', options: opts(['usd', 'USD'], ['eur', 'EUR']) },
        { key: 'show_dolar', label: 'Mostrar dólar', type: 'bool', def: true },
        { key: 'dolar_type', label: 'Tipo de dólar', type: 'select', def: 'blue',
          options: opts(['blue', 'Blue'], ['oficial', 'Oficial'], ['bolsa', 'Bolsa'], ['contadoconliqui', 'Contado con liqui'], ['tarjeta', 'Tarjeta']) },
        duration(12)
      ] },
    { id: 'forecast', name: 'Pronóstico', description: 'Pronóstico de los próximos días.', category: 'Información', network: true, def_enabled: true,
      fields: [
        { key: 'place', label: 'Ciudad', type: 'place', picker: 'places', legacy: 'city', def: DEFAULT_PLACE, help: 'OK: buscar otra ciudad en el mundo.' },
        { key: 'days', label: 'Días', type: 'select', def: 3, options: opts([2, '2 días'], [3, '3 días'], [4, '4 días'], [5, '5 días']) },
        duration(12)
      ] },
    { id: 'sports', name: 'Deportes', description: 'Últimos resultados, próximos partidos y clasificación de un equipo.', category: 'Información', network: true, def_enabled: true,
      fields: [
        { key: 'team', label: 'Equipo', type: 'team', picker: 'teams', legacy: 'team', def: DEFAULT_TEAM, help: 'OK: elegir deporte y buscar equipo.' },
        { key: 'api_key', label: 'Clave de API', type: 'text', def: '123', help: 'Clave de TheSportsDB (la gratuita actual es 123).' },
        duration(12)
      ] },
    { id: 'news', name: 'Noticias', description: 'Titulares de Google Noticias por tema (necesita el Servidor NAS).', category: 'Información', network: true, def_enabled: false,
      fields: [
        { key: 'topics', label: 'Temas', type: 'list',
          def: ['España||ES', 'Castellón|Castellón|ES', 'Sant Jordi|"Sant Jordi" Castellón|ES', 'Argentina||AR', 'Rosario|Rosario Santa Fe|AR'],
          help: 'Uno por línea con el formato Etiqueta|búsqueda|país (ES o AR). Búsqueda vacía = portada del país.' },
        { key: 'headlines_per_topic', label: 'Titulares por tema', type: 'number', def: 4, min: 1, max: 10, step: 1 },
        { key: 'seconds_per_headline', label: 'Segundos por titular', type: 'number', def: 7, min: 3, max: 30, step: 1 },
        { key: 'duration', label: 'Duración de la visita (segundos)', type: 'number', def: 60, min: 10, max: 600, step: 5,
          help: 'Cuánto dura cada visita; la siguiente sigue con el próximo titular.' }
      ] },
    { id: 'pixelart', name: 'Pixel art', description: 'Escena de día y noche o un Snake que juega solo.', category: 'Entretenimiento', network: false, def_enabled: true,
      fields: [
        { key: 'style', label: 'Estilo', type: 'select', def: 'random', options: opts(['scene', 'Escena'], ['snake', 'Snake'], ['random', 'Al azar']) },
        { key: 'show_clock', label: 'Mostrar hora', type: 'bool', def: true },
        duration(20)
      ] },

    { id: 'navidad', name: 'Navidad', description: 'Galería de escenas navideñas animadas: árbol, belén, Papá Noel, chimenea y muchas más.', category: 'Entretenimiento', network: false, def_enabled: true,
      fields: [
        duration(18, 6, 60),
        { key: 'scenes_per_visit', label: 'Escenas por visita', type: 'number', def: 4, min: 1, max: 15, step: 1, help: 'Cuántas escenas se muestran seguidas antes de volver a la rotación.' },
        { key: 'order', label: 'Orden de las escenas', type: 'select', def: 'aleatorio', options: opts(['aleatorio', 'Aleatorio'], ['secuencial', 'Secuencial']) },
        { key: 'scene_arbol', label: 'Escena: Árbol de Navidad', type: 'bool', def: true },
        { key: 'scene_muneco', label: 'Escena: Muñeco de nieve', type: 'bool', def: true },
        { key: 'scene_santa', label: 'Escena: Papá Noel sobre los tejados', type: 'bool', def: true },
        { key: 'scene_chimenea', label: 'Escena: Chimenea con medias', type: 'bool', def: true },
        { key: 'scene_belen', label: 'Escena: Belén', type: 'bool', def: true },
        { key: 'scene_reyes', label: 'Escena: Reyes Magos', type: 'bool', def: true },
        { key: 'scene_pueblo', label: 'Escena: Pueblo nevado', type: 'bool', def: true },
        { key: 'scene_jengibre', label: 'Escena: Casa de jengibre', type: 'bool', def: true },
        { key: 'scene_globo', label: 'Escena: Globo de nieve', type: 'bool', def: true },
        { key: 'scene_corona', label: 'Escena: Corona de Adviento', type: 'bool', def: true },
        { key: 'scene_aurora', label: 'Escena: Aurora boreal sobre pinos', type: 'bool', def: true },
        { key: 'scene_pinguinos', label: 'Escena: Pingüinos y osos polares', type: 'bool', def: true },
        { key: 'scene_chocolate', label: 'Escena: Chocolate caliente', type: 'bool', def: true },
        { key: 'scene_bolas', label: 'Escena: Bolas del árbol', type: 'bool', def: true },
        { key: 'scene_anonuevo', label: 'Escena: Año Nuevo', type: 'bool', def: true },
      ] },
    { id: 'fotos', name: 'Fotos familiares', description: 'Tus fotos del NAS a pantalla completa, con fundido entre una y otra.', category: 'Entretenimiento', network: true, def_enabled: false,
      fields: (function () {
        var c = nasCommon();
        return [nasFolder(''), c[0], { key: 'seconds_per_photo', label: 'Segundos por foto', type: 'number', def: 8, min: 3, max: 120, step: 1 }, c[1], visitDuration()];
      })() },
    { id: 'videos', name: 'Videos familiares', description: 'Tus videos del NAS a pantalla completa.', category: 'Entretenimiento', network: true, def_enabled: false,
      fields: videoFields('', 'video') },
    { id: 'navidadvideo', name: 'Navidad en video', description: 'Videos navideños guardados en tu NAS (por ejemplo clips 4K gratuitos de Pexels o Pixabay).', category: 'Entretenimiento', network: true, def_enabled: false,
      fields: videoFields('Navidad', 'video') },
    { id: 'matrixrain', name: 'Lluvia Matrix', description: 'Columnas de caracteres verdes cayendo, como en Matrix.', category: 'Entretenimiento', network: false, def_enabled: true,
      fields: [duration(20, 5, 120)] },
    { id: 'fireplace', name: 'Chimenea', description: 'Una chimenea con fuego, troncos y brasas.', category: 'Entretenimiento', network: false, def_enabled: true,
      fields: [duration(25, 5, 180)] },
    { id: 'aquarium', name: 'Acuario', description: 'Peces de píxeles nadando entre burbujas y algas.', category: 'Entretenimiento', network: false, def_enabled: true,
      fields: [duration(25, 5, 180)] },
    { id: 'fireworks', name: 'Fuegos artificiales', description: 'Cohetes y explosiones de partículas sobre una ciudad.', category: 'Entretenimiento', network: false, def_enabled: true,
      fields: [duration(20, 5, 120)] },
    { id: 'plasma', name: 'Plasma', description: 'Campo de colores tipo plasma clásico.', category: 'Entretenimiento', network: false, def_enabled: true,
      fields: [duration(20, 5, 120)] },
    { id: 'life', name: 'Juego de la vida', description: 'Autómata de Conway que se reinicia solo al estancarse.', category: 'Entretenimiento', network: false, def_enabled: true,
      fields: [duration(30, 5, 180)] },
    { id: 'starfield', name: 'Estrellas', description: 'Viaje a través de un campo de estrellas.', category: 'Entretenimiento', network: false, def_enabled: true,
      fields: [duration(20, 5, 120)] },
    { id: 'visualizer', name: 'Visualizador de música', description: 'Barras de espectro que siguen la música (simuladas si no hay sonido).', category: 'Entretenimiento', network: false, def_enabled: true,
      fields: [duration(25, 5, 180)] }
  ];

  var GLOBAL_FIELDS = [
    { key: 'pause_seconds', label: 'Pausa entre widgets (segundos)', type: 'number', def: 2, min: 0, max: 30, step: 1 },
    { key: 'order', label: 'Orden', type: 'select', def: 'shuffle', options: opts(['shuffle', 'Aleatorio'], ['sequence', 'En secuencia']) },
    { key: 'music_enabled', label: 'Música de fondo', type: 'bool', def: true },
    { key: 'music_volume', label: 'Volumen de la música (%)', type: 'number', def: 35, min: 0, max: 100, step: 5 },
    { key: 'music_source', label: 'Fuente de la música', type: 'select', def: 'stream', options: opts(['stream', 'Radio en línea'], ['incluida', 'Música incluida (sin internet)']) },
    { key: 'music_station', label: 'Emisora de fondo', type: 'select', def: 'kissfm',
      options: STATIONS.ofKind('ambient').map(function (s) { return { value: s.id, label: s.label }; }) },
    { key: 'christmas_source', label: 'Música en Navidad', type: 'select', def: 'carols',
      options: opts(['carols', 'Villancicos (incluidos)'], ['radio', 'Radio: Christmas Lounge (lounge navideño)']) },
    { key: 'nas_url', label: 'Servidor NAS', type: 'text', format: 'url', def: '',
      help: 'Dirección del servidor de fotos, por ejemplo http://192.168.18.10:8099' },
    { key: 'perf_mode', label: 'Modo rendimiento', type: 'select', def: 'normal',
      options: PERF.ORDER.map(function (id) { return { value: id, label: PERF.LEVELS[id].label, description: PERF.LEVELS[id].description }; }) },
    { key: 'perf_overlay', label: 'Mostrar rendimiento', type: 'bool', def: false,
      help: 'Muestra abajo, en el centro, los fotogramas por segundo, el coste por fotograma, la carga estimada y la memoria. La tecla INFO también lo activa.' }
  ];

  /* Menu grouping only (the rotation order is WIDGETS). Every widget id must appear in exactly one category; a test enforces it. */
  var CATEGORIES = [
    { name: 'Relojes y tiempo', ids: ['countdown', 'clock', 'worldclock', 'tetris'] },
    { name: 'Información', ids: ['rates', 'sports', 'news', 'forecast'] },
    { name: 'Textos', ids: ['phrases', 'word'] },
    { name: 'Familia y NAS', ids: ['fotos', 'navidadvideo', 'videos'] },
    { name: 'Navidad y arte', ids: ['navidad', 'pixelart'] },
    { name: 'Ambiente y animaciones', ids: ['aquarium', 'fireplace', 'starfield', 'fireworks', 'life', 'matrixrain', 'plasma', 'visualizer'] }
  ];

  function byId(id) {
    for (var i = 0; i < WIDGETS.length; i++) if (WIDGETS[i].id === id) return WIDGETS[i];
    return null;
  }

  var api = { WIDGETS: WIDGETS, CATEGORIES: CATEGORIES, GLOBAL_FIELDS: GLOBAL_FIELDS, byId: byId };
  E.catalog = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : global);
