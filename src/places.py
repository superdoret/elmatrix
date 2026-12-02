"""Cities for the web panel city picker and the weather widgets.

Two sources feed the picker (catalog field type "places"):
  - "tz": a curated offline list of cities with their IANA time zone (world clock).
    Stored value: "Label|Area/Zone" (the format worldclock already reads).
  - "geo": Open-Meteo geocoding, searched by the web panel server (weather widgets).
    Stored value: "Label|lat|lon", so widgets never need to geocode again. A plain
    name (settings saved before the picker existed) is still accepted and geocoded.
"""
import random
import unicodedata
import urllib.parse

import net

GEOCODE_URL = ("https://geocoding-api.open-meteo.com/v1/search?name=%s&count=%d"
               "&language=es&format=json")
GEOCODE_CACHE = 7 * 86400
GEOCODE_TIMEOUT = 6
SEARCH_LIMIT = 8

# (name, country, IANA zone, latitude, longitude); names and countries in Spanish.
CITIES = (
    # España
    ("Madrid", "España", "Europe/Madrid", 40.4168, -3.7038),
    ("Barcelona", "España", "Europe/Madrid", 41.3888, 2.1590),
    ("Valencia", "España", "Europe/Madrid", 39.4699, -0.3763),
    ("Castellón de la Plana", "España", "Europe/Madrid", 39.9864, -0.0513),
    ("Vila-real", "España", "Europe/Madrid", 39.9383, -0.1009),
    ("Benicàssim", "España", "Europe/Madrid", 40.0553, 0.0645),
    ("Vinaròs", "España", "Europe/Madrid", 40.4705, 0.4749),
    ("Peñíscola", "España", "Europe/Madrid", 40.3590, 0.4060),
    ("Alicante", "España", "Europe/Madrid", 38.3452, -0.4810),
    ("Elche", "España", "Europe/Madrid", 38.2669, -0.6983),
    ("Murcia", "España", "Europe/Madrid", 37.9922, -1.1307),
    ("Sevilla", "España", "Europe/Madrid", 37.3891, -5.9845),
    ("Málaga", "España", "Europe/Madrid", 36.7213, -4.4214),
    ("Granada", "España", "Europe/Madrid", 37.1773, -3.5986),
    ("Córdoba", "España", "Europe/Madrid", 37.8882, -4.7794),
    ("Cádiz", "España", "Europe/Madrid", 36.5271, -6.2886),
    ("Almería", "España", "Europe/Madrid", 36.8340, -2.4637),
    ("Zaragoza", "España", "Europe/Madrid", 41.6488, -0.8891),
    ("Teruel", "España", "Europe/Madrid", 40.3456, -1.1065),
    ("Tarragona", "España", "Europe/Madrid", 41.1189, 1.2445),
    ("Lleida", "España", "Europe/Madrid", 41.6176, 0.6200),
    ("Girona", "España", "Europe/Madrid", 41.9794, 2.8214),
    ("Palma", "España", "Europe/Madrid", 39.5696, 2.6502),
    ("Ibiza", "España", "Europe/Madrid", 38.9067, 1.4206),
    ("Bilbao", "España", "Europe/Madrid", 43.2630, -2.9350),
    ("San Sebastián", "España", "Europe/Madrid", 43.3183, -1.9812),
    ("Vitoria-Gasteiz", "España", "Europe/Madrid", 42.8467, -2.6716),
    ("Pamplona", "España", "Europe/Madrid", 42.8125, -1.6458),
    ("Logroño", "España", "Europe/Madrid", 42.4627, -2.4450),
    ("Santander", "España", "Europe/Madrid", 43.4623, -3.8099),
    ("Oviedo", "España", "Europe/Madrid", 43.3619, -5.8494),
    ("Gijón", "España", "Europe/Madrid", 43.5322, -5.6611),
    ("A Coruña", "España", "Europe/Madrid", 43.3623, -8.4115),
    ("Santiago de Compostela", "España", "Europe/Madrid", 42.8782, -8.5448),
    ("Vigo", "España", "Europe/Madrid", 42.2406, -8.7207),
    ("León", "España", "Europe/Madrid", 42.5987, -5.5671),
    ("Valladolid", "España", "Europe/Madrid", 41.6523, -4.7245),
    ("Salamanca", "España", "Europe/Madrid", 40.9701, -5.6635),
    ("Burgos", "España", "Europe/Madrid", 42.3439, -3.6969),
    ("Toledo", "España", "Europe/Madrid", 39.8628, -4.0273),
    ("Albacete", "España", "Europe/Madrid", 38.9943, -1.8585),
    ("Badajoz", "España", "Europe/Madrid", 38.8794, -6.9707),
    ("Cáceres", "España", "Europe/Madrid", 39.4753, -6.3724),
    ("Huelva", "España", "Europe/Madrid", 37.2614, -6.9447),
    ("Jaén", "España", "Europe/Madrid", 37.7796, -3.7849),
    ("Las Palmas de Gran Canaria", "España", "Atlantic/Canary", 28.1235, -15.4363),
    ("Santa Cruz de Tenerife", "España", "Atlantic/Canary", 28.4636, -16.2518),
    ("Ceuta", "España", "Africa/Ceuta", 35.8894, -5.3213),
    # Argentina
    ("Buenos Aires", "Argentina", "America/Argentina/Buenos_Aires", -34.6037, -58.3816),
    ("Rosario", "Argentina", "America/Argentina/Cordoba", -32.9442, -60.6505),
    ("Córdoba", "Argentina", "America/Argentina/Cordoba", -31.4201, -64.1888),
    ("Santa Fe", "Argentina", "America/Argentina/Cordoba", -31.6333, -60.7000),
    ("Mendoza", "Argentina", "America/Argentina/Mendoza", -32.8895, -68.8458),
    ("La Plata", "Argentina", "America/Argentina/Buenos_Aires", -34.9215, -57.9545),
    ("Mar del Plata", "Argentina", "America/Argentina/Buenos_Aires", -38.0055, -57.5426),
    ("Bahía Blanca", "Argentina", "America/Argentina/Buenos_Aires", -38.7183, -62.2663),
    ("San Miguel de Tucumán", "Argentina", "America/Argentina/Tucuman", -26.8083, -65.2176),
    ("Salta", "Argentina", "America/Argentina/Salta", -24.7821, -65.4232),
    ("San Salvador de Jujuy", "Argentina", "America/Argentina/Jujuy", -24.1858, -65.2995),
    ("Paraná", "Argentina", "America/Argentina/Cordoba", -31.7331, -60.5297),
    ("Neuquén", "Argentina", "America/Argentina/Salta", -38.9516, -68.0591),
    ("San Carlos de Bariloche", "Argentina", "America/Argentina/Salta", -41.1335, -71.3103),
    ("Ushuaia", "Argentina", "America/Argentina/Ushuaia", -54.8019, -68.3030),
    ("Corrientes", "Argentina", "America/Argentina/Cordoba", -27.4692, -58.8306),
    ("Posadas", "Argentina", "America/Argentina/Cordoba", -27.3671, -55.8961),
    ("Resistencia", "Argentina", "America/Argentina/Cordoba", -27.4512, -58.9866),
    ("San Juan", "Argentina", "America/Argentina/San_Juan", -31.5375, -68.5364),
    ("San Luis", "Argentina", "America/Argentina/San_Luis", -33.2950, -66.3356),
    ("Santiago del Estero", "Argentina", "America/Argentina/Cordoba", -27.7951, -64.2615),
    ("Río Gallegos", "Argentina", "America/Argentina/Rio_Gallegos", -51.6230, -69.2168),
    ("Comodoro Rivadavia", "Argentina", "America/Argentina/Catamarca", -45.8641, -67.4966),
    ("Venado Tuerto", "Argentina", "America/Argentina/Cordoba", -33.7456, -61.9688),
    ("Rafaela", "Argentina", "America/Argentina/Cordoba", -31.2503, -61.4867),
    # Resto de América
    ("Montevideo", "Uruguay", "America/Montevideo", -34.9011, -56.1645),
    ("Punta del Este", "Uruguay", "America/Montevideo", -34.9620, -54.9451),
    ("Asunción", "Paraguay", "America/Asuncion", -25.2637, -57.5759),
    ("Santiago", "Chile", "America/Santiago", -33.4489, -70.6693),
    ("Valparaíso", "Chile", "America/Santiago", -33.0472, -71.6127),
    ("Lima", "Perú", "America/Lima", -12.0464, -77.0428),
    ("Cusco", "Perú", "America/Lima", -13.5320, -71.9675),
    ("La Paz", "Bolivia", "America/La_Paz", -16.4897, -68.1193),
    ("Santa Cruz de la Sierra", "Bolivia", "America/La_Paz", -17.8146, -63.1561),
    ("Quito", "Ecuador", "America/Guayaquil", -0.1807, -78.4678),
    ("Guayaquil", "Ecuador", "America/Guayaquil", -2.1710, -79.9224),
    ("Bogotá", "Colombia", "America/Bogota", 4.7110, -74.0721),
    ("Medellín", "Colombia", "America/Bogota", 6.2442, -75.5812),
    ("Cartagena de Indias", "Colombia", "America/Bogota", 10.3910, -75.4794),
    ("Caracas", "Venezuela", "America/Caracas", 10.4806, -66.9036),
    ("São Paulo", "Brasil", "America/Sao_Paulo", -23.5505, -46.6333),
    ("Río de Janeiro", "Brasil", "America/Sao_Paulo", -22.9068, -43.1729),
    ("Brasilia", "Brasil", "America/Sao_Paulo", -15.7939, -47.8828),
    ("Florianópolis", "Brasil", "America/Sao_Paulo", -27.5954, -48.5480),
    ("Porto Alegre", "Brasil", "America/Sao_Paulo", -30.0346, -51.2177),
    ("Salvador de Bahía", "Brasil", "America/Bahia", -12.9777, -38.5016),
    ("Manaos", "Brasil", "America/Manaus", -3.1190, -60.0217),
    ("Ciudad de México", "México", "America/Mexico_City", 19.4326, -99.1332),
    ("Guadalajara", "México", "America/Mexico_City", 20.6597, -103.3496),
    ("Monterrey", "México", "America/Monterrey", 25.6866, -100.3161),
    ("Cancún", "México", "America/Cancun", 21.1619, -86.8515),
    ("Tijuana", "México", "America/Tijuana", 32.5149, -117.0382),
    ("La Habana", "Cuba", "America/Havana", 23.1136, -82.3666),
    ("Santo Domingo", "República Dominicana", "America/Santo_Domingo", 18.4861, -69.9312),
    ("San Juan", "Puerto Rico", "America/Puerto_Rico", 18.4655, -66.1057),
    ("Ciudad de Panamá", "Panamá", "America/Panama", 8.9824, -79.5199),
    ("San José", "Costa Rica", "America/Costa_Rica", 9.9281, -84.0907),
    ("Ciudad de Guatemala", "Guatemala", "America/Guatemala", 14.6349, -90.5069),
    ("San Salvador", "El Salvador", "America/El_Salvador", 13.6929, -89.2182),
    ("Tegucigalpa", "Honduras", "America/Tegucigalpa", 14.0723, -87.1921),
    ("Managua", "Nicaragua", "America/Managua", 12.1150, -86.2362),
    ("Nueva York", "Estados Unidos", "America/New_York", 40.7128, -74.0060),
    ("Miami", "Estados Unidos", "America/New_York", 25.7617, -80.1918),
    ("Washington", "Estados Unidos", "America/New_York", 38.9072, -77.0369),
    ("Boston", "Estados Unidos", "America/New_York", 42.3601, -71.0589),
    ("Atlanta", "Estados Unidos", "America/New_York", 33.7490, -84.3880),
    ("Chicago", "Estados Unidos", "America/Chicago", 41.8781, -87.6298),
    ("Houston", "Estados Unidos", "America/Chicago", 29.7604, -95.3698),
    ("Dallas", "Estados Unidos", "America/Chicago", 32.7767, -96.7970),
    ("Denver", "Estados Unidos", "America/Denver", 39.7392, -104.9903),
    ("Phoenix", "Estados Unidos", "America/Phoenix", 33.4484, -112.0740),
    ("Las Vegas", "Estados Unidos", "America/Los_Angeles", 36.1699, -115.1398),
    ("Los Ángeles", "Estados Unidos", "America/Los_Angeles", 34.0522, -118.2437),
    ("San Francisco", "Estados Unidos", "America/Los_Angeles", 37.7749, -122.4194),
    ("Seattle", "Estados Unidos", "America/Los_Angeles", 47.6062, -122.3321),
    ("Anchorage", "Estados Unidos", "America/Anchorage", 61.2181, -149.9003),
    ("Honolulu", "Estados Unidos", "Pacific/Honolulu", 21.3069, -157.8583),
    ("Toronto", "Canadá", "America/Toronto", 43.6532, -79.3832),
    ("Montreal", "Canadá", "America/Toronto", 45.5017, -73.5673),
    ("Vancouver", "Canadá", "America/Vancouver", 49.2827, -123.1207),
    ("Calgary", "Canadá", "America/Edmonton", 51.0447, -114.0719),
    # Europa
    ("Lisboa", "Portugal", "Europe/Lisbon", 38.7223, -9.1393),
    ("Oporto", "Portugal", "Europe/Lisbon", 41.1579, -8.6291),
    ("Funchal", "Portugal", "Atlantic/Madeira", 32.6669, -16.9241),
    ("Andorra la Vella", "Andorra", "Europe/Andorra", 42.5063, 1.5218),
    ("París", "Francia", "Europe/Paris", 48.8566, 2.3522),
    ("Marsella", "Francia", "Europe/Paris", 43.2965, 5.3698),
    ("Lyon", "Francia", "Europe/Paris", 45.7640, 4.8357),
    ("Toulouse", "Francia", "Europe/Paris", 43.6047, 1.4442),
    ("Niza", "Francia", "Europe/Paris", 43.7102, 7.2620),
    ("Burdeos", "Francia", "Europe/Paris", 44.8378, -0.5792),
    ("Estrasburgo", "Francia", "Europe/Paris", 48.5734, 7.7521),
    ("Mónaco", "Mónaco", "Europe/Monaco", 43.7384, 7.4246),
    ("Londres", "Reino Unido", "Europe/London", 51.5074, -0.1278),
    ("Mánchester", "Reino Unido", "Europe/London", 53.4808, -2.2426),
    ("Edimburgo", "Reino Unido", "Europe/London", 55.9533, -3.1883),
    ("Dublín", "Irlanda", "Europe/Dublin", 53.3498, -6.2603),
    ("Ámsterdam", "Países Bajos", "Europe/Amsterdam", 52.3676, 4.9041),
    ("Róterdam", "Países Bajos", "Europe/Amsterdam", 51.9244, 4.4777),
    ("Bruselas", "Bélgica", "Europe/Brussels", 50.8503, 4.3517),
    ("Luxemburgo", "Luxemburgo", "Europe/Luxembourg", 49.6116, 6.1319),
    ("Berlín", "Alemania", "Europe/Berlin", 52.5200, 13.4050),
    ("Múnich", "Alemania", "Europe/Berlin", 48.1351, 11.5820),
    ("Hamburgo", "Alemania", "Europe/Berlin", 53.5511, 9.9937),
    ("Fráncfort", "Alemania", "Europe/Berlin", 50.1109, 8.6821),
    ("Colonia", "Alemania", "Europe/Berlin", 50.9375, 6.9603),
    ("Zúrich", "Suiza", "Europe/Zurich", 47.3769, 8.5417),
    ("Ginebra", "Suiza", "Europe/Zurich", 46.2044, 6.1432),
    ("Viena", "Austria", "Europe/Vienna", 48.2082, 16.3738),
    ("Roma", "Italia", "Europe/Rome", 41.9028, 12.4964),
    ("Milán", "Italia", "Europe/Rome", 45.4642, 9.1900),
    ("Bolonia", "Italia", "Europe/Rome", 44.4949, 11.3426),
    ("Florencia", "Italia", "Europe/Rome", 43.7696, 11.2558),
    ("Venecia", "Italia", "Europe/Rome", 45.4408, 12.3155),
    ("Nápoles", "Italia", "Europe/Rome", 40.8518, 14.2681),
    ("Turín", "Italia", "Europe/Rome", 45.0703, 7.6869),
    ("Palermo", "Italia", "Europe/Rome", 38.1157, 13.3615),
    ("La Valeta", "Malta", "Europe/Malta", 35.8989, 14.5146),
    ("Copenhague", "Dinamarca", "Europe/Copenhagen", 55.6761, 12.5683),
    ("Oslo", "Noruega", "Europe/Oslo", 59.9139, 10.7522),
    ("Estocolmo", "Suecia", "Europe/Stockholm", 59.3293, 18.0686),
    ("Helsinki", "Finlandia", "Europe/Helsinki", 60.1699, 24.9384),
    ("Reikiavik", "Islandia", "Atlantic/Reykjavik", 64.1466, -21.9426),
    ("Varsovia", "Polonia", "Europe/Warsaw", 52.2297, 21.0122),
    ("Cracovia", "Polonia", "Europe/Warsaw", 50.0647, 19.9450),
    ("Praga", "República Checa", "Europe/Prague", 50.0755, 14.4378),
    ("Budapest", "Hungría", "Europe/Budapest", 47.4979, 19.0402),
    ("Bratislava", "Eslovaquia", "Europe/Bratislava", 48.1486, 17.1077),
    ("Liubliana", "Eslovenia", "Europe/Ljubljana", 46.0569, 14.5058),
    ("Zagreb", "Croacia", "Europe/Zagreb", 45.8150, 15.9819),
    ("Belgrado", "Serbia", "Europe/Belgrade", 44.7866, 20.4489),
    ("Bucarest", "Rumanía", "Europe/Bucharest", 44.4268, 26.1025),
    ("Sofía", "Bulgaria", "Europe/Sofia", 42.6977, 23.3219),
    ("Atenas", "Grecia", "Europe/Athens", 37.9838, 23.7275),
    ("Estambul", "Turquía", "Europe/Istanbul", 41.0082, 28.9784),
    ("Kiev", "Ucrania", "Europe/Kyiv", 50.4501, 30.5234),
    ("Moscú", "Rusia", "Europe/Moscow", 55.7558, 37.6173),
    ("Riga", "Letonia", "Europe/Riga", 56.9496, 24.1052),
    ("Vilna", "Lituania", "Europe/Vilnius", 54.6872, 25.2797),
    ("Tallin", "Estonia", "Europe/Tallinn", 59.4370, 24.7536),
    # África y Oriente Medio
    ("Marrakech", "Marruecos", "Africa/Casablanca", 31.6295, -7.9811),
    ("Casablanca", "Marruecos", "Africa/Casablanca", 33.5731, -7.5898),
    ("Argel", "Argelia", "Africa/Algiers", 36.7538, 3.0588),
    ("Túnez", "Túnez", "Africa/Tunis", 36.8065, 10.1815),
    ("El Cairo", "Egipto", "Africa/Cairo", 30.0444, 31.2357),
    ("Lagos", "Nigeria", "Africa/Lagos", 6.5244, 3.3792),
    ("Dakar", "Senegal", "Africa/Dakar", 14.7167, -17.4677),
    ("Nairobi", "Kenia", "Africa/Nairobi", -1.2921, 36.8219),
    ("Addis Abeba", "Etiopía", "Africa/Addis_Ababa", 9.0300, 38.7400),
    ("Johannesburgo", "Sudáfrica", "Africa/Johannesburg", -26.2041, 28.0473),
    ("Ciudad del Cabo", "Sudáfrica", "Africa/Johannesburg", -33.9249, 18.4241),
    ("Jerusalén", "Israel", "Asia/Jerusalem", 31.7683, 35.2137),
    ("Tel Aviv", "Israel", "Asia/Jerusalem", 32.0853, 34.7818),
    ("Beirut", "Líbano", "Asia/Beirut", 33.8938, 35.5018),
    ("Amán", "Jordania", "Asia/Amman", 31.9454, 35.9284),
    ("Riad", "Arabia Saudita", "Asia/Riyadh", 24.7136, 46.6753),
    ("Doha", "Catar", "Asia/Qatar", 25.2854, 51.5310),
    ("Dubái", "Emiratos Árabes Unidos", "Asia/Dubai", 25.2048, 55.2708),
    ("Teherán", "Irán", "Asia/Tehran", 35.6892, 51.3890),
    # Asia y Oceanía
    ("Karachi", "Pakistán", "Asia/Karachi", 24.8607, 67.0011),
    ("Nueva Delhi", "India", "Asia/Kolkata", 28.6139, 77.2090),
    ("Bombay", "India", "Asia/Kolkata", 19.0760, 72.8777),
    ("Bangalore", "India", "Asia/Kolkata", 12.9716, 77.5946),
    ("Katmandú", "Nepal", "Asia/Kathmandu", 27.7172, 85.3240),
    ("Daca", "Bangladés", "Asia/Dhaka", 23.8103, 90.4125),
    ("Bangkok", "Tailandia", "Asia/Bangkok", 13.7563, 100.5018),
    ("Hanói", "Vietnam", "Asia/Ho_Chi_Minh", 21.0278, 105.8342),
    ("Ciudad Ho Chi Minh", "Vietnam", "Asia/Ho_Chi_Minh", 10.8231, 106.6297),
    ("Kuala Lumpur", "Malasia", "Asia/Kuala_Lumpur", 3.1390, 101.6869),
    ("Singapur", "Singapur", "Asia/Singapore", 1.3521, 103.8198),
    ("Yakarta", "Indonesia", "Asia/Jakarta", -6.2088, 106.8456),
    ("Bali", "Indonesia", "Asia/Makassar", -8.3405, 115.0920),
    ("Manila", "Filipinas", "Asia/Manila", 14.5995, 120.9842),
    ("Hong Kong", "China", "Asia/Hong_Kong", 22.3193, 114.1694),
    ("Shanghái", "China", "Asia/Shanghai", 31.2304, 121.4737),
    ("Pekín", "China", "Asia/Shanghai", 39.9042, 116.4074),
    ("Taipéi", "Taiwán", "Asia/Taipei", 25.0330, 121.5654),
    ("Seúl", "Corea del Sur", "Asia/Seoul", 37.5665, 126.9780),
    ("Tokio", "Japón", "Asia/Tokyo", 35.6762, 139.6503),
    ("Osaka", "Japón", "Asia/Tokyo", 34.6937, 135.5023),
    ("Kioto", "Japón", "Asia/Tokyo", 35.0116, 135.7681),
    ("Sídney", "Australia", "Australia/Sydney", -33.8688, 151.2093),
    ("Melbourne", "Australia", "Australia/Melbourne", -37.8136, 144.9631),
    ("Brisbane", "Australia", "Australia/Brisbane", -27.4698, 153.0251),
    ("Perth", "Australia", "Australia/Perth", -31.9505, 115.8605),
    ("Adelaida", "Australia", "Australia/Adelaide", -34.9285, 138.6007),
    ("Auckland", "Nueva Zelanda", "Pacific/Auckland", -36.8485, 174.7633),
    ("Wellington", "Nueva Zelanda", "Pacific/Auckland", -41.2865, 174.7762),
    # Sin ciudad
    ("UTC", "Hora universal", "UTC", 51.4779, -0.0015),
)


def fold(text):
    """Lowercase without accents, for accent-insensitive matching."""
    decomposed = unicodedata.normalize("NFKD", str(text))
    return "".join(ch for ch in decomposed if not unicodedata.combining(ch)).lower().strip()


def format_geo_item(label, lat, lon):
    return "%s|%.4f|%.4f" % (label, lat, lon)


def parse_geo_item(text):
    """'Label|lat|lon' -> (label, lat, lon); a plain name -> (name, None, None); bad -> None."""
    parts = [p.strip() for p in str(text).split("|")]
    if not parts[0]:
        return None
    if len(parts) == 1:
        return parts[0], None, None
    if len(parts) != 3:
        return None
    try:
        lat, lon = float(parts[1]), float(parts[2])
    except ValueError:
        return None
    if not (-90 <= lat <= 90 and -180 <= lon <= 180):
        return None
    return parts[0], lat, lon


def _city_result(city):
    name, country, tz, lat, lon = city
    return {"name": name, "label": "%s, %s" % (name, country), "country": country, "tz": tz,
            "lat": lat, "lon": lon, "value": "%s|%s" % (name, tz),
            "geo_value": format_geo_item(name, lat, lon)}


def search_cities(query, limit=SEARCH_LIMIT):
    """Curated cities whose name (or country) matches `query`; name prefixes first."""
    q = fold(query)
    if not q:
        return []
    prefix, inside, country = [], [], []
    for city in CITIES:
        name = fold(city[0])
        if name.startswith(q):
            prefix.append(city)
        elif q in name:
            inside.append(city)
        elif fold(city[1]).startswith(q):
            country.append(city)
    return [_city_result(c) for c in (prefix + inside + country)[:limit]]


def random_city():
    """(label, lat, lon) of a curated city (the weather widget with no city set)."""
    name, _, _, lat, lon = random.choice([c for c in CITIES if c[2] != "UTC"])
    return name, float(lat), float(lon)


def parse_geocode_results(data):
    """Open-Meteo geocoding answer -> picker results (entries without coordinates skipped)."""
    results = data.get("results") if isinstance(data, dict) else None
    if not isinstance(results, list):
        return []
    out = []
    for r in results:
        if not isinstance(r, dict):
            continue
        lat, lon, name = r.get("latitude"), r.get("longitude"), str(r.get("name") or "").strip()
        if not name or isinstance(lat, bool) or not isinstance(lat, (int, float)) \
                or isinstance(lon, bool) or not isinstance(lon, (int, float)):
            continue
        name = name.replace("|", " ")
        where = [str(r.get(k)).strip() for k in ("admin1", "country") if r.get(k)]
        out.append({"name": name, "label": ", ".join([name] + where),
                    "region": str(r.get("admin1") or ""), "country": str(r.get("country") or ""),
                    "lat": float(lat), "lon": float(lon),
                    "value": format_geo_item(name, lat, lon)})
    return out


def _geocode(query, count, opener=None):
    url = GEOCODE_URL % (urllib.parse.quote(query.strip()), count)
    return net.get_json(url, timeout=GEOCODE_TIMEOUT, cache_seconds=GEOCODE_CACHE, opener=opener)


def geo_search(query, limit=SEARCH_LIMIT, opener=None):
    """Search places with Open-Meteo geocoding (cached 7 days). Raises net.NetError offline."""
    return parse_geocode_results(_geocode(query, limit, opener))


def locate(item, opener=None):
    """A stored weather place -> (label, lat, lon); None if invalid or not found.

    'Label|lat|lon' needs no network. A plain name (saved before the picker) is
    geocoded once and cached. Raises net.NetError when that lookup is offline.
    """
    parsed = parse_geo_item(item)
    if parsed is None:
        return None
    if parsed[1] is not None:
        return parsed
    found = parse_geocode_results(_geocode(parsed[0], 1, opener))
    if not found:
        return None
    return found[0]["name"], found[0]["lat"], found[0]["lon"]
