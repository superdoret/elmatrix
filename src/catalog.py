"""Widget catalog: every display mode the scheduler can run.

Pure data (no imports from the rest of the app) so that settings, scheduler,
runner and the web panel can all depend on it. User-facing texts are Spanish.

Field types: text, number, bool, select, list, color, places, events.
A "places" field is a list picked with the web panel city picker; `source` says
where suggestions come from ("tz": offline cities with a time zone, stored as
"Label|Zone"; "geo": geocoding, stored as "Label|lat|lon"). See places.py.
An "events" field is a list of dated entries with its own panel editor, stored as
"Name|YYYY-MM-DD" with optional "|yearly" and "|star" flags. See events.py.
"""
from dataclasses import dataclass, asdict
from typing import Any, Optional, Tuple

FIELD_TYPES = ("text", "number", "bool", "select", "list", "color", "places", "events")
PLACE_SOURCES = ("tz", "geo")


@dataclass(frozen=True)
class Field:
    key: str
    label: str
    type: str
    default: Any
    help: str = ""
    min: Optional[float] = None
    max: Optional[float] = None
    step: Optional[float] = None
    # select only: [{"value": ..., "label": "..."}]
    options: Tuple[dict, ...] = ()
    # places only: "tz" or "geo" (see PLACE_SOURCES)
    source: str = ""
    # example shown inside an empty input (text/list fields)
    placeholder: str = ""
    # the widget cannot work while this field is empty; the panel flags it on the card
    required: bool = False

    def to_dict(self):
        d = asdict(self)
        d["options"] = [dict(o) for o in self.options]
        if isinstance(self.default, list):
            d["default"] = list(self.default)
        return d


@dataclass(frozen=True)
class Widget:
    id: str
    name: str
    description: str
    category: str
    script: str = ""            # legacy: python file under src/
    module: str = ""            # new widgets: python module run with -m
    args: Tuple[str, ...] = ()  # fixed extra CLI args for this widget
    default_enabled: bool = True
    rotation: bool = True       # False: only run when triggered through the API
    uses_network: bool = False
    settings: Tuple[Field, ...] = ()

    def to_dict(self):
        return {
            "id": self.id,
            "name": self.name,
            "description": self.description,
            "category": self.category,
            "default_enabled": self.default_enabled,
            "rotation": self.rotation,
            "uses_network": self.uses_network,
            "settings": [f.to_dict() for f in self.settings],
        }

    def defaults(self):
        out = {}
        for f in self.settings:
            out[f.key] = list(f.default) if isinstance(f.default, list) else f.default
        return out


def _opts(*pairs):
    return tuple({"value": v, "label": l} for v, l in pairs)


def _duration(default, lo=3, hi=120):
    return Field("duration", "Duración (segundos)", "number", default,
                 "Cuánto tiempo se muestra el widget.", min=lo, max=hi, step=1)


WIDGETS: Tuple[Widget, ...] = (
    # ---- legacy modes -------------------------------------------------
    Widget("phrases", "Frases positivas", "Frases positivas con efectos de color.",
           "Texto", script="positive-phrases.py"),
    Widget("word", "Palabra", "Una palabra aleatoria que entra deslizándose.",
           "Texto", script="text.py"),
    Widget("clock", "Reloj", "Palabra aleatoria con la hora.",
           "Reloj", script="text.py", args=("--show-clock=True",)),
    # The key stays "city" for weather/forecast: values saved when it was a single
    # free-text name load as a one-item list through the list coercion.
    Widget("weather", "Clima actual",
           "El tiempo de ahora mismo: temperatura y estado del cielo en tus ciudades, una por página. "
           "Para los próximos días usa Pronóstico.",
           "Información", module="widgets.weather", uses_network=True,
           settings=(
               Field("city", "Ciudades", "places", [],
                     "Busca y elige ciudades; se muestran una tras otra. "
                     "Sin ciudades, se elige una al azar.", source="geo"),
               _duration(10),
           )),
    Widget("commands", "Comandos", "Comandos de terminal parpadeando.",
           "Texto", script="commands.py"),
    Widget("images", "Imágenes", "Un GIF animado al azar.",
           "Entretenimiento", script="images.py",
           settings=(
               Field("duration", "Duración (segundos)", "number", 30,
                     "Cuánto tiempo se muestra el GIF.", min=5, max=300, step=1),
           )),
    Widget("tetris", "Tetris", "Reloj con la hora (HH:MM) formada por piezas de Tetris que caen.",
           "Entretenimiento", script="tetris.py"),
    # ---- new widgets --------------------------------------------------
    Widget("rates", "Cotizaciones", "Precio de criptomonedas y dólar en Argentina.",
           "Finanzas", module="widgets.rates", uses_network=True,
           settings=(
               Field("assets", "Criptomonedas", "list", ["bitcoin", "ethereum"],
                     "Un id de CoinGecko por línea (por ejemplo: bitcoin)."),
               Field("vs_currency", "Moneda de referencia", "select", "usd",
                     "Moneda en la que se muestran los precios.",
                     options=_opts(("usd", "USD"), ("eur", "EUR"))),
               Field("show_dolar", "Mostrar dólar", "bool", True,
                     "Muestra también la cotización del dólar argentino."),
               Field("dolar_type", "Tipo de dólar", "select", "blue",
                     "Cotización de dolarapi.com.",
                     options=_opts(("blue", "Blue"), ("oficial", "Oficial"),
                                   ("bolsa", "Bolsa"),
                                   ("contadoconliqui", "Contado con liqui"),
                                   ("tarjeta", "Tarjeta"))),
               _duration(12),
           )),
    Widget("sysinfo", "Sistema", "Uso de CPU, temperatura, memoria, disco y ping.",
           "Sistema", module="widgets.sysinfo",
           settings=(
               Field("show_cpu", "Mostrar CPU", "bool", True),
               Field("show_temp", "Mostrar temperatura", "bool", True),
               Field("show_ram", "Mostrar memoria", "bool", True),
               Field("show_disk", "Mostrar disco", "bool", True),
               Field("ping_host", "Host para ping", "text", "",
                     "Formato host o host:puerto (conexión TCP). Vacío para omitir."),
               _duration(10),
           )),
    Widget("sports", "Deportes", "Último resultado y próximo partido de un equipo.",
           "Información", module="widgets.sports", uses_network=True,
           settings=(
               Field("team", "Equipo", "text", "Barcelona",
                     "Nombre del equipo en TheSportsDB."),
               Field("api_key", "Clave de API", "text", "123",
                     "Clave de TheSportsDB (la gratuita actual es 123)."),
               _duration(12),
           )),
    Widget("worldclock", "Reloj mundial", "Hora actual en varias ciudades.",
           "Reloj", module="widgets.worldclock",
           settings=(
               Field("zones", "Ciudades", "places",
                     ["Barcelona|Europe/Madrid",
                      "Rosario|America/Argentina/Cordoba",
                      "Tokyo|Asia/Tokyo"],
                     "Busca una ciudad y elígela de la lista; se usa su zona horaria.",
                     source="tz"),
               Field("format24h", "Formato 24 horas", "bool", True),
               _duration(10),
           )),
    Widget("countdown", "Cuenta regresiva", "Días que faltan para tus fechas importantes.",
           "Reloj", module="widgets.countdown",
           settings=(
               Field("events", "Eventos", "events", ["Ano nuevo|2027-01-01"],
                     "Marca «Cada año» para que un evento se repita cada año y «Destacado» para que brille en pantalla. La lista se ordena por fecha "
                     "al abrirla y al guardar. En el panel salen, uno tras otro, los del próximo mes: de hoy al "
                     "mismo día del mes siguiente (si no caben en la duración, la visita se alarga)."),
               Field("show_past", "Mostrar eventos pasados", "bool", False),
               _duration(8),
           )),
    Widget("forecast", "Pronóstico de varios días",
           "Máximas, mínimas y estado del cielo de los próximos 2 o 3 días en tus ciudades, una por página. "
           "Para la temperatura de ahora usa Clima actual.",
           "Información", module="widgets.forecast", uses_network=True,
           settings=(
               Field("city", "Ciudades", "places", ["Barcelona|41.3888|2.1590"],
                     "Busca y elige ciudades; se muestran una tras otra.", source="geo"),
               Field("days", "Días", "select", 3, "Cantidad de días a mostrar.",
                     options=_opts((2, "2 días"), (3, "3 días"))),
               _duration(12),
           )),
    Widget("notifications", "Notificaciones", "Mensajes enviados por la API o el panel web.",
           "Sistema", module="widgets.notify", default_enabled=False, rotation=False,
           settings=(
               Field("default_color", "Color por defecto", "color", "#ffffff"),
               Field("default_seconds", "Duración por defecto (segundos)", "number", 10,
                     min=1, max=120, step=1),
               Field("max_queue", "Máximo de mensajes en cola", "number", 5,
                     min=1, max=50, step=1),
           )),
    Widget("pixelart", "Pixel art", "Escena de día y noche o un Snake que juega solo.",
           "Entretenimiento", module="widgets.pixelart",
           settings=(
               Field("style", "Estilo", "select", "random",
                     options=_opts(("scene", "Escena"), ("snake", "Snake"),
                                   ("random", "Al azar"))),
               Field("show_clock", "Mostrar hora", "bool", True),
               _duration(20),
           )),
    Widget("news", "Noticias", "Titulares de Google Noticias por tema. Necesita la URL del NAS: "
           "pulsa Configurar.",
           "Información", module="widgets.news", uses_network=True, default_enabled=False,
           settings=(
               Field("nas_url", "URL del NAS", "text", "",
                     "Dirección del NAS con el proxy de noticias (la misma que usa la app de la TV en "
                     "Ajustes → Servidor NAS). Sin ella no se muestran noticias.",
                     placeholder="http://<IP-del-NAS>:8099", required=True),
               Field("topics", "Temas", "list",
                     ["España||ES", "Castellón|Castellón|ES", 'Sant Jordi|"Sant Jordi" Castellón|ES',
                      "Argentina||AR", "Rosario|Rosario Santa Fe|AR"],
                     "Uno por línea con el formato Etiqueta|búsqueda|país (ES o AR). "
                     "Búsqueda vacía = portada del país."),
               Field("headlines_per_topic", "Titulares por tema", "number", 4,
                     min=1, max=10, step=1),
               _duration(60, 10, 600),
           )),
    Widget("navidad", "Navidad", "Escenas navideñas animadas: árbol, muñeco de nieve, pueblo nevado "
           "y el trineo de Papá Noel.",
           "Entretenimiento", module="widgets.navidad",
           settings=(
               Field("scene_seconds", "Segundos por escena", "number", 12,
                     "Cuánto dura cada escena antes del fundido a la siguiente.", min=4, max=60, step=1),
               _duration(48, 6, 300),
           )),
)

_BY_ID = {w.id: w for w in WIDGETS}


def get(widget_id) -> Optional[Widget]:
    return _BY_ID.get(widget_id)


def to_dict():
    return {"widgets": [w.to_dict() for w in WIDGETS]}
