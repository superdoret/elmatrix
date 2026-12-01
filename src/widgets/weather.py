"""Current weather (Open-Meteo) for the cities chosen with the panel city picker.

Each city gets its own page: name on top, weather icon and temperature below.
With no city configured a random curated city is shown.
"""
import net
import places
from widget_base import Widget, run_widget, ascii_fold, page_plan, YELLOW, WHITE, RED, GREY
from widgets.forecast import icon_for_code, load_icon

CURRENT = ("https://api.open-meteo.com/v1/forecast?latitude=%.4f&longitude=%.4f"
           "&current=temperature_2m,weather_code&timezone=auto")
CURRENT_CACHE = 600
MIN_PAGE = 4.0


def current_url(lat, lon):
    return CURRENT % (lat, lon)


def parse_current(data):
    """-> {'temp', 'code'} (missing values are None) or None."""
    current = data.get("current") if isinstance(data, dict) else None
    if not isinstance(current, dict):
        return None

    def num(key):
        value = current.get(key)
        return value if isinstance(value, (int, float)) and not isinstance(value, bool) else None

    return {"temp": num("temperature_2m"), "code": num("weather_code")}


def items_to_show(items):
    """The configured places, or one random curated city when there are none."""
    items = [str(i) for i in items if str(i).strip()]
    return items or [places.format_geo_item(*places.random_city())]


def fetch_page(item):
    """-> {'label', 'temp', 'code'} or {'label', 'error'}. Raises net.NetError offline."""
    where = places.locate(item)
    if where is None:
        label = (places.parse_geo_item(item) or (item,))[0]
        return {"label": label, "error": "No encontrada"}
    label, lat, lon = where
    now = parse_current(net.get_json(current_url(lat, lon), cache_seconds=CURRENT_CACHE))
    if now is None:
        return {"label": label, "error": "Sin datos"}
    return {"label": label, "temp": now["temp"], "code": now["code"]}


class Weather(Widget):
    widget_id = "weather"

    def fetch_pages(self, items):
        pages, offline = [], 0
        for item in items:
            try:
                pages.append(fetch_page(item))
            except net.NetError as ex:
                print("weather: %s" % ex)
                offline += 1
        return pages, offline

    def render(self):
        cfg = self.cfg()
        pages, offline = self.fetch_pages(items_to_show(cfg["city"]))
        if not pages:
            self.show_message(["Sin conexion"] if offline else ["Sin ciudades"],
                              seconds=max(2, min(4, self.remaining())))
            return
        for page in pages:
            if "error" not in page:
                page["icon"] = load_icon(icon_for_code(page["code"]))
        page_seconds, total = page_plan(len(pages), self.duration(), MIN_PAGE)
        small = self.load_font("5x8.bdf")
        big = self.load_font("9x15B.bdf")

        def draw(canvas, t):
            page = pages[min(int(t / page_seconds), len(pages) - 1)]
            name = self.fit_text(small, ascii_fold(page["label"]), canvas.width - 2)
            self.draw_text(canvas, small, name, YELLOW, top=0, align="center")
            if "error" in page:
                self.draw_text(canvas, small, page["error"], RED, top=16, align="center")
                return
            canvas.SetImage(page["icon"], 3, 12)
            if page["temp"] is None:
                self.draw_text(canvas, big, "--", GREY, x=22, top=13, align="center", width=40)
                return
            text = "%d" % round(page["temp"])
            unit_w = 8  # degree ring (3 px) + gap + "C" (5 px)
            tw = self.text_width(big, text)
            x = 22 + max(0, (40 - tw - unit_w) // 2)
            self.draw_text(canvas, big, text, WHITE, x=x, top=13)
            ring_x = x + tw + 1
            for dx, dy in ((1, 0), (0, 1), (2, 1), (1, 2)):
                canvas.SetPixel(ring_x + dx, 14 + dy, *WHITE)
            self.draw_text(canvas, small, "C", WHITE, x=ring_x + 4, top=14)

        self.play(total, draw, fps=2)  # every city gets its page, even past the duration


if __name__ == "__main__":
    run_widget(Weather)
