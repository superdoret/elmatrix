"""Multi-day forecast (Open-Meteo daily forecast) with weather icons, one page per city.

Cities come from the panel city picker as "Label|lat|lon" (see places.py); plain
names saved before the picker are geocoded once and cached.
"""
import os

from PIL import Image

import net
import paths
import places
from widget_base import Widget, run_widget, ascii_fold, page_plan, YELLOW

FORECAST = ("https://api.open-meteo.com/v1/forecast?latitude=%s&longitude=%s"
            "&daily=weather_code,temperature_2m_max,temperature_2m_min"
            "&timezone=auto&forecast_days=%d")
FORECAST_CACHE = 1800
ICON_SIZE = 15
TITLE_SECONDS = 1.5
MIN_PAGE = 5.0
FALLBACK_ICON = "NONE"

# WMO weather interpretation codes -> icon file names in assets/img/weather (without .PNG)
WMO_ICONS = {
    0: "SUNNY", 1: "SUNNY", 2: "PARTLY_CLOUDY", 3: "VERY_CLOUDY",
    45: "FOG", 48: "FOG",
    51: "LIGHT_RAIN", 53: "LIGHT_RAIN", 55: "LIGHT_RAIN",
    56: "LIGHT_FREEZING_RAIN", 57: "LIGHT_FREEZING_RAIN",
    61: "LIGHT_RAIN", 63: "HEAVY_RAIN_AT_TIMES", 65: "HEAVY_RAIN",
    66: "LIGHT_FREEZING_RAIN", 67: "MODERATE_OR_HEAVY_FREEZING_RAIN",
    71: "MODERATE_SNOW", 73: "MODERATE_SNOW", 75: "HEAVY_SNOW", 77: "MODERATE_SNOW",
    80: "LIGHT_RAIN", 81: "HEAVY_RAIN_AT_TIMES", 82: "HEAVY_RAIN",
    85: "MODERATE_SNOW", 86: "HEAVY_SNOW",
    95: "THUNDERY_OUTBREAKS_POSSIBLE", 96: "PATCHY_LIGHT_RAIN_WITH_THUNDER",
    99: "MODERATE_OR_HEAVY_RAIN_WITH_THUNDER",
}


def icon_for_code(code):
    try:
        return WMO_ICONS.get(int(code), FALLBACK_ICON)
    except (TypeError, ValueError):
        return FALLBACK_ICON


def parse_daily(data, days):
    """-> [{'date', 'code', 'tmax', 'tmin'}] for up to `days` days; missing values are None."""
    daily = data.get("daily") if isinstance(data, dict) else None
    if not isinstance(daily, dict):
        return []
    dates = daily.get("time") or []
    codes = daily.get("weather_code") or []
    tmax = daily.get("temperature_2m_max") or []
    tmin = daily.get("temperature_2m_min") or []

    def at(seq, i):
        return seq[i] if i < len(seq) and isinstance(seq[i], (int, float)) else None

    return [{"date": dates[i], "code": at(codes, i), "tmax": at(tmax, i), "tmin": at(tmin, i)}
            for i in range(min(days, len(dates)))]


def fmt_temp(value):
    return "--" if value is None else "%d" % round(value)


def load_icon(name):
    path = os.path.join(paths.WEATHER_DIR, name + ".PNG")
    if not os.path.exists(path):
        path = os.path.join(paths.WEATHER_DIR, FALLBACK_ICON + ".PNG")
    image = Image.open(path)
    resample = getattr(Image, "LANCZOS", None) or Image.Resampling.LANCZOS
    image.thumbnail((ICON_SIZE, ICON_SIZE), resample)
    return image.convert("RGB")


def fetch_city(item, days):
    """-> {'label', 'days'} or {'label', 'error'}. Raises net.NetError offline."""
    where = places.locate(item)
    if where is None:
        return {"label": (places.parse_geo_item(item) or (item,))[0], "error": "No encontrada"}
    label, lat, lon = where
    daily = parse_daily(net.get_json(FORECAST % (lat, lon, days), cache_seconds=FORECAST_CACHE), days)
    if not daily:
        return {"label": label, "error": "Sin datos"}
    return {"label": label, "days": daily}


class Forecast(Widget):
    widget_id = "forecast"

    def fetch_pages(self, items, days):
        pages, offline = [], 0
        for item in items:
            try:
                pages.append(fetch_city(item, days))
            except net.NetError as ex:
                print("forecast: %s" % ex)
                offline += 1
        return pages, offline

    def render(self):
        cfg = self.cfg()
        if not cfg["city"]:
            self.show_message(["Sin ciudades"], seconds=3)
            return
        pages, offline = self.fetch_pages(cfg["city"], int(cfg["days"]))
        if not pages:
            self.show_message(["Sin conexion"] if offline else ["Sin datos"],
                              seconds=max(2, min(4, self.remaining())))
            return
        for page in pages:
            page["icons"] = [load_icon(icon_for_code(d["code"])) for d in page.get("days", [])]
        page_seconds, total = page_plan(len(pages), self.duration(), MIN_PAGE)
        font = self.load_font("5x8.bdf")
        hot, cold = (255, 160, 60), (90, 170, 255)

        def draw(canvas, t):
            index = min(int(t / page_seconds), len(pages) - 1)
            page = pages[index]
            # the city name first, then its forecast for the rest of the page
            if t - index * page_seconds < TITLE_SECONDS or "error" in page:
                title = self.fit_text(font, ascii_fold(page["label"]), canvas.width - 2)
                self.draw_text(canvas, font, title, YELLOW, top=8 if "error" in page else 12,
                               align="center")
                if "error" in page:
                    self.draw_text(canvas, font, page["error"], (240, 70, 70), top=18, align="center")
                return
            col_w = canvas.width // len(page["days"])
            for i, day in enumerate(page["days"]):
                x0 = i * col_w
                icon = page["icons"][i]
                canvas.SetImage(icon, x0 + (col_w - icon.width) // 2, 0)
                self.draw_text(canvas, font, fmt_temp(day["tmax"]), hot, x=x0, top=16,
                               align="center", width=col_w)
                self.draw_text(canvas, font, fmt_temp(day["tmin"]), cold, x=x0, top=24,
                               align="center", width=col_w)

        self.play(total, draw, fps=2)  # every city gets its page, even past the duration


if __name__ == "__main__":
    run_widget(Forecast)
