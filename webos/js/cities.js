/* Built-in city list for the world clock picker: Spanish names grouped by region, IANA zone ids.
 * Every zone used here must be covered by the fallback table in zones.js (checked by tests against Intl over two years),
 * because Chromium 38 (webOS 3) cannot be trusted with Intl time zones. Cities whose zone has rules zones.js cannot model
 * (Morocco's Ramadan clock change, Cuba, Lebanon, Moldova...) are deliberately left out. */
(function (g) {
  'use strict';
  var E = g.ELM = g.ELM || {};

  var DATA = [
    ['Europa', [
      ['Londres', 'Europe/London'], ['Mánchester', 'Europe/London'], ['Edimburgo', 'Europe/London'], ['Liverpool', 'Europe/London'], ['Dublín', 'Europe/Dublin'],
      ['Lisboa', 'Europe/Lisbon'], ['Oporto', 'Europe/Lisbon'], ['Madrid', 'Europe/Madrid'], ['Barcelona', 'Europe/Madrid'], ['Valencia', 'Europe/Madrid'],
      ['Sevilla', 'Europe/Madrid'], ['Zaragoza', 'Europe/Madrid'], ['Málaga', 'Europe/Madrid'], ['Bilbao', 'Europe/Madrid'], ['Palma de Mallorca', 'Europe/Madrid'],
      ['Granada', 'Europe/Madrid'], ['Alicante', 'Europe/Madrid'], ['Murcia', 'Europe/Madrid'], ['Vigo', 'Europe/Madrid'], ['Valladolid', 'Europe/Madrid'],
      ['San Sebastián', 'Europe/Madrid'], ['Santander', 'Europe/Madrid'], ['Córdoba (España)', 'Europe/Madrid'], ['Las Palmas de Gran Canaria', 'Atlantic/Canary'],
      ['Santa Cruz de Tenerife', 'Atlantic/Canary'], ['París', 'Europe/Paris'], ['Marsella', 'Europe/Paris'], ['Lyon', 'Europe/Paris'], ['Niza', 'Europe/Paris'],
      ['Berlín', 'Europe/Berlin'], ['Múnich', 'Europe/Berlin'], ['Hamburgo', 'Europe/Berlin'], ['Fráncfort', 'Europe/Berlin'], ['Colonia', 'Europe/Berlin'],
      ['Roma', 'Europe/Rome'], ['Milán', 'Europe/Rome'], ['Nápoles', 'Europe/Rome'], ['Turín', 'Europe/Rome'], ['Venecia', 'Europe/Rome'], ['Florencia', 'Europe/Rome'],
      ['Ámsterdam', 'Europe/Amsterdam'], ['Róterdam', 'Europe/Amsterdam'], ['Bruselas', 'Europe/Brussels'], ['Viena', 'Europe/Vienna'], ['Zúrich', 'Europe/Zurich'],
      ['Ginebra', 'Europe/Zurich'], ['Estocolmo', 'Europe/Stockholm'], ['Oslo', 'Europe/Oslo'], ['Copenhague', 'Europe/Copenhagen'], ['Praga', 'Europe/Prague'],
      ['Varsovia', 'Europe/Warsaw'], ['Cracovia', 'Europe/Warsaw'], ['Budapest', 'Europe/Budapest'], ['Belgrado', 'Europe/Belgrade'], ['Zagreb', 'Europe/Zagreb'],
      ['Luxemburgo', 'Europe/Luxembourg'], ['Mónaco', 'Europe/Monaco'], ['La Valeta', 'Europe/Malta'], ['Andorra la Vieja', 'Europe/Andorra'], ['Atenas', 'Europe/Athens'],
      ['Helsinki', 'Europe/Helsinki'], ['Kiev', 'Europe/Kiev'], ['Bucarest', 'Europe/Bucharest'], ['Sofía', 'Europe/Sofia'], ['Riga', 'Europe/Riga'], ['Tallin', 'Europe/Tallinn'],
      ['Vilna', 'Europe/Vilnius'], ['Estambul', 'Europe/Istanbul'], ['Ankara', 'Europe/Istanbul'], ['Moscú', 'Europe/Moscow'], ['San Petersburgo', 'Europe/Moscow'],
      ['Minsk', 'Europe/Minsk'], ['Reikiavik', 'Atlantic/Reykjavik'], ['Tirana', 'Europe/Tirane'], ['Sarajevo', 'Europe/Sarajevo'], ['Skopie', 'Europe/Skopje'],
      ['Liubliana', 'Europe/Ljubljana'], ['Bratislava', 'Europe/Bratislava'], ['Gibraltar', 'Europe/Gibraltar']
    ]],
    ['América del Norte', [
      ['Nueva York', 'America/New_York'], ['Washington D. C.', 'America/New_York'], ['Boston', 'America/New_York'], ['Miami', 'America/New_York'], ['Atlanta', 'America/New_York'],
      ['Filadelfia', 'America/New_York'], ['Detroit', 'America/Detroit'], ['Toronto', 'America/Toronto'], ['Montreal', 'America/Toronto'], ['Ottawa', 'America/Toronto'],
      ['Chicago', 'America/Chicago'], ['Dallas', 'America/Chicago'], ['Houston', 'America/Chicago'], ['Nueva Orleans', 'America/Chicago'], ['Mineápolis', 'America/Chicago'],
      ['Winnipeg', 'America/Winnipeg'], ['Denver', 'America/Denver'], ['Salt Lake City', 'America/Denver'], ['Edmonton', 'America/Edmonton'], ['Calgary', 'America/Edmonton'],
      ['Phoenix', 'America/Phoenix'], ['Los Ángeles', 'America/Los_Angeles'], ['San Francisco', 'America/Los_Angeles'], ['San Diego', 'America/Los_Angeles'],
      ['Las Vegas', 'America/Los_Angeles'], ['Seattle', 'America/Los_Angeles'], ['Portland', 'America/Los_Angeles'], ['Vancouver', 'America/Vancouver'],
      ['Anchorage', 'America/Anchorage'], ['Honolulu', 'Pacific/Honolulu'], ['Halifax', 'America/Halifax'], ['San Juan de Terranova', 'America/St_Johns'],
      ['Ciudad de México', 'America/Mexico_City'], ['Guadalajara', 'America/Mexico_City'], ['Monterrey', 'America/Monterrey'], ['Puebla', 'America/Mexico_City'],
      ['Mérida', 'America/Merida'], ['Cancún', 'America/Cancun'], ['Tijuana', 'America/Tijuana'], ['León (México)', 'America/Mexico_City']
    ]],
    ['Centroamérica y Caribe', [
      ['Ciudad de Guatemala', 'America/Guatemala'], ['San Salvador', 'America/El_Salvador'], ['Tegucigalpa', 'America/Tegucigalpa'], ['Managua', 'America/Managua'],
      ['San José (Costa Rica)', 'America/Costa_Rica'], ['Ciudad de Panamá', 'America/Panama'], ['Belmopán', 'America/Belize'], ['Santo Domingo', 'America/Santo_Domingo'],
      ['San Juan (Puerto Rico)', 'America/Puerto_Rico'], ['Kingston', 'America/Jamaica'], ['Nasáu', 'America/Nassau'], ['Bridgetown', 'America/Barbados'],
      ['Puerto España', 'America/Port_of_Spain']
    ]],
    ['América del Sur', [
      ['Buenos Aires', 'America/Argentina/Buenos_Aires'], ['Córdoba (Argentina)', 'America/Argentina/Cordoba'], ['Rosario', 'America/Argentina/Cordoba'],
      ['Mendoza', 'America/Argentina/Mendoza'], ['La Plata', 'America/Argentina/Buenos_Aires'], ['Tucumán', 'America/Argentina/Tucuman'], ['Salta', 'America/Argentina/Salta'],
      ['Mar del Plata', 'America/Argentina/Buenos_Aires'], ['Santa Fe', 'America/Argentina/Cordoba'], ['Neuquén', 'America/Argentina/Salta'], ['Ushuaia', 'America/Argentina/Ushuaia'],
      ['Santiago de Chile', 'America/Santiago'], ['Valparaíso', 'America/Santiago'], ['Concepción', 'America/Santiago'], ['Montevideo', 'America/Montevideo'],
      ['São Paulo', 'America/Sao_Paulo'], ['Río de Janeiro', 'America/Sao_Paulo'], ['Brasilia', 'America/Sao_Paulo'], ['Belo Horizonte', 'America/Sao_Paulo'],
      ['Porto Alegre', 'America/Sao_Paulo'], ['Curitiba', 'America/Sao_Paulo'], ['Salvador de Bahía', 'America/Bahia'], ['Fortaleza', 'America/Fortaleza'],
      ['Recife', 'America/Recife'], ['Manaos', 'America/Manaus'], ['Asunción', 'America/Asuncion'], ['La Paz', 'America/La_Paz'], ['Santa Cruz de la Sierra', 'America/La_Paz'],
      ['Lima', 'America/Lima'], ['Cuzco', 'America/Lima'], ['Quito', 'America/Guayaquil'], ['Guayaquil', 'America/Guayaquil'], ['Bogotá', 'America/Bogota'],
      ['Medellín', 'America/Bogota'], ['Cali', 'America/Bogota'], ['Cartagena', 'America/Bogota'], ['Caracas', 'America/Caracas'], ['Georgetown', 'America/Guyana'],
      ['Paramaribo', 'America/Paramaribo'], ['Cayena', 'America/Cayenne']
    ]],
    ['Asia', [
      ['Tokio', 'Asia/Tokyo'], ['Osaka', 'Asia/Tokyo'], ['Kioto', 'Asia/Tokyo'], ['Seúl', 'Asia/Seoul'], ['Busan', 'Asia/Seoul'], ['Shanghái', 'Asia/Shanghai'],
      ['Pekín', 'Asia/Shanghai'], ['Cantón', 'Asia/Shanghai'], ['Shenzhen', 'Asia/Shanghai'], ['Hong Kong', 'Asia/Hong_Kong'], ['Macao', 'Asia/Macau'], ['Taipéi', 'Asia/Taipei'],
      ['Singapur', 'Asia/Singapore'], ['Kuala Lumpur', 'Asia/Kuala_Lumpur'], ['Manila', 'Asia/Manila'], ['Yakarta', 'Asia/Jakarta'], ['Bangkok', 'Asia/Bangkok'],
      ['Ciudad Ho Chi Minh', 'Asia/Ho_Chi_Minh'], ['Hanói', 'Asia/Bangkok'], ['Nom Pen', 'Asia/Phnom_Penh'], ['Rangún', 'Asia/Yangon'], ['Daca', 'Asia/Dhaka'],
      ['Calcuta', 'Asia/Kolkata'], ['Bombay', 'Asia/Kolkata'], ['Nueva Delhi', 'Asia/Kolkata'], ['Bangalore', 'Asia/Kolkata'], ['Colombo', 'Asia/Colombo'],
      ['Katmandú', 'Asia/Kathmandu'], ['Karachi', 'Asia/Karachi'], ['Lahore', 'Asia/Karachi'], ['Islamabad', 'Asia/Karachi'], ['Taskent', 'Asia/Tashkent'],
      ['Almaty', 'Asia/Almaty'], ['Kabul', 'Asia/Kabul'], ['Ulán Bator', 'Asia/Ulaanbaatar'], ['Vladivostok', 'Asia/Vladivostok'], ['Novosibirsk', 'Asia/Novosibirsk'],
      ['Ekaterimburgo', 'Asia/Yekaterinburg'], ['Irkutsk', 'Asia/Irkutsk']
    ]],
    ['Oriente Medio', [
      ['Dubái', 'Asia/Dubai'], ['Abu Dabi', 'Asia/Dubai'], ['Doha', 'Asia/Qatar'], ['Riad', 'Asia/Riyadh'], ['Yeda', 'Asia/Riyadh'], ['La Meca', 'Asia/Riyadh'],
      ['Kuwait', 'Asia/Kuwait'], ['Mascate', 'Asia/Muscat'], ['Bagdad', 'Asia/Baghdad'], ['Teherán', 'Asia/Tehran'], ['Ammán', 'Asia/Amman'], ['Damasco', 'Asia/Damascus'],
      ['Jerusalén', 'Asia/Jerusalem'], ['Tel Aviv', 'Asia/Jerusalem'], ['Bakú', 'Asia/Baku'], ['Ereván', 'Asia/Yerevan'], ['Tiflis', 'Asia/Tbilisi']
    ]],
    ['África', [
      ['El Cairo', 'Africa/Cairo'], ['Alejandría', 'Africa/Cairo'], ['Lagos', 'Africa/Lagos'], ['Abuya', 'Africa/Lagos'], ['Acra', 'Africa/Accra'], ['Abiyán', 'Africa/Abidjan'],
      ['Dakar', 'Africa/Dakar'], ['Nairobi', 'Africa/Nairobi'], ['Adís Abeba', 'Africa/Addis_Ababa'], ['Dar es Salaam', 'Africa/Dar_es_Salaam'], ['Kampala', 'Africa/Kampala'],
      ['Johannesburgo', 'Africa/Johannesburg'], ['Ciudad del Cabo', 'Africa/Johannesburg'], ['Maputo', 'Africa/Maputo'], ['Harare', 'Africa/Harare'], ['Lusaka', 'Africa/Lusaka'],
      ['Kinshasa', 'Africa/Kinshasa'], ['Luanda', 'Africa/Luanda'], ['Argel', 'Africa/Algiers'], ['Túnez', 'Africa/Tunis'], ['Trípoli', 'Africa/Tripoli'], ['Jartum', 'Africa/Khartoum']
    ]],
    ['Oceanía', [
      ['Sídney', 'Australia/Sydney'], ['Melbourne', 'Australia/Melbourne'], ['Canberra', 'Australia/Sydney'], ['Hobart', 'Australia/Hobart'], ['Brisbane', 'Australia/Brisbane'],
      ['Perth', 'Australia/Perth'], ['Adelaida', 'Australia/Adelaide'], ['Darwin', 'Australia/Darwin'], ['Auckland', 'Pacific/Auckland'], ['Wellington', 'Pacific/Auckland'],
      ['Suva', 'Pacific/Fiji'], ['Port Moresby', 'Pacific/Port_Moresby'], ['Guam', 'Pacific/Guam'], ['Papeete', 'Pacific/Tahiti'], ['Apia', 'Pacific/Apia']
    ]],
    ['Universal', [['Hora universal (UTC)', 'UTC']]]
  ];

  var FOLD = { 'á': 'a', 'à': 'a', 'ã': 'a', 'é': 'e', 'è': 'e', 'í': 'i', 'ì': 'i', 'ó': 'o', 'ò': 'o', 'õ': 'o', 'ú': 'u', 'ù': 'u', 'ü': 'u', 'ñ': 'n', 'ç': 'c' };
  // lower case without accents: used for sorting and for the type-to-filter search
  function norm(s) { return String(s).toLowerCase().replace(/[áàãéèíìóòõúùüñç]/g, function (c) { return FOLD[c]; }); }

  var REGIONS = [], CITIES = [];
  DATA.forEach(function (r) {
    REGIONS.push(r[0]);
    r[1].map(function (c) { return { name: c[0], zone: c[1], region: r[0] }; })
      .sort(function (a, b) { var x = norm(a.name), y = norm(b.name); return x < y ? -1 : x > y ? 1 : 0; })
      .forEach(function (c) { CITIES.push(c); });
  });

  // Distinct IANA zones the list relies on
  function zones() { var seen = {}, out = []; CITIES.forEach(function (c) { if (!seen[c.zone]) { seen[c.zone] = 1; out.push(c.zone); } }); return out; }

  /* Cities matching `query` (accent/case-insensitive substring of the name) inside a region ('' = all regions).
   * Names that start with the query come first; every group keeps the region/alphabetical order. */
  function filter(query, region) {
    var q = norm(query || '').trim(), starts = [], inside = [];
    CITIES.forEach(function (c) {
      if (region && c.region !== region) return;
      var i = q ? norm(c.name).indexOf(q) : 0;
      if (i === 0) starts.push(c); else if (i > 0) inside.push(c);
    });
    return starts.concat(inside);
  }

  // English / alternative names people used to type -> the Spanish name in the list
  var ALIASES = { 'new york': 'Nueva York', 'london': 'Londres', 'moscow': 'Moscú', 'vienna': 'Viena', 'munich': 'Múnich', 'cologne': 'Colonia', 'rome': 'Roma', 'athens': 'Atenas',
    'lisbon': 'Lisboa', 'brussels': 'Bruselas', 'copenhagen': 'Copenhague', 'prague': 'Praga', 'warsaw': 'Varsovia', 'tokyo': 'Tokio', 'seoul': 'Seúl', 'beijing': 'Pekín', 'peking': 'Pekín',
    'cairo': 'El Cairo', 'sydney': 'Sídney', 'rio de janeiro': 'Río de Janeiro', 'mexico city': 'Ciudad de México', 'mexico': 'Ciudad de México', 'cdmx': 'Ciudad de México',
    'los angeles': 'Los Ángeles', 'washington': 'Washington D. C.', 'cape town': 'Ciudad del Cabo', 'johannesburg': 'Johannesburgo', 'new delhi': 'Nueva Delhi', 'istanbul': 'Estambul',
    'saint petersburg': 'San Petersburgo', 'st petersburg': 'San Petersburgo', 'geneva': 'Ginebra', 'zurich': 'Zúrich', 'florence': 'Florencia', 'venice': 'Venecia', 'milan': 'Milán',
    'naples': 'Nápoles', 'turin': 'Turín', 'hamburg': 'Hamburgo', 'frankfurt': 'Fráncfort', 'santiago': 'Santiago de Chile', 'panama': 'Ciudad de Panamá', 'guatemala': 'Ciudad de Guatemala',
    'san juan': 'San Juan (Puerto Rico)', 'san jose': 'San José (Costa Rica)', 'utc': 'Hora universal (UTC)', 'gmt': 'Hora universal (UTC)' };

  /* Zone id for a free-text city label, or null when it matches nothing or is ambiguous (several different zones).
   * Case, accents and surrounding spaces are ignored; also matches the city part of an IANA id ("Buenos Aires" for
   * America/Argentina/Buenos_Aires) and common English names. */
  function resolve(label) {
    var q = norm(label || '').replace(/\s+/g, ' ').trim();
    if (!q) return null;
    if (ALIASES[q]) q = norm(ALIASES[q]);
    var zonesFound = [], seen = {};
    CITIES.forEach(function (c) {
      var n = norm(c.name), bare = n.replace(/\s*\(.*\)\s*$/, ''), idCity = norm(c.zone.split('/').pop().replace(/_/g, ' '));
      if ((n === q || bare === q || idCity === q) && !seen[c.zone]) { seen[c.zone] = 1; zonesFound.push(c.zone); }
    });
    return zonesFound.length === 1 ? zonesFound[0] : null;
  }

  /* Normalise one stored world-clock entry ("Label|Zone", or only "Label" from older versions) to {label, zone|null, healed}.
   * A usable zone is kept as it is; a missing or unknown one is looked up from the label. */
  function parseEntry(entry, zoneOk) {
    var s = String(entry), i = s.indexOf('|'), label = (i < 0 ? s : s.slice(0, i)).trim(), zone = i < 0 ? '' : s.slice(i + 1).trim();
    if (zone && zoneOk(zone)) return { label: label, zone: zone, healed: false };
    var z = resolve(label);
    return { label: label, zone: z && zoneOk(z) ? z : null, healed: !!(z && zoneOk(z)) };
  }

  var api = { resolve: resolve, parseEntry: parseEntry, CITIES: CITIES, REGIONS: REGIONS, zones: zones, filter: filter, norm: norm };
  E.cities = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : global);
