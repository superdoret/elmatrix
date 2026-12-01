"""Google News headlines per topic, read through the NAS proxy, as a marquee.

Google News RSS is fetched through the NAS nginx proxy (`<nas>/news/rss...`,
see webos/nas/nginx.conf), the same URLs the TV app uses. Parsing is regex
based (stdlib only): broken XML simply yields no items.

Layout (64x32): topic label + counter on top, a rule, then the headline
scrolling once from right to left (short ones stay centred).
"""
import concurrent.futures
import html
import json
import os
import re
import urllib.parse

import net
import paths
from widget_base import Widget, run_widget, ascii_fold, CYAN, GREY, RED, WHITE, YELLOW

FEED_TTL = 15 * 60          # each feed is fetched at most every 15 minutes (stale copy on failure)
FETCH_TIMEOUT = 6
LOCALES = {
    "ES": "hl=es&gl=ES&ceid=ES:es",
    "AR": "hl=es-419&gl=AR&ceid=AR:es-419",
}
LABEL_FONT = "5x8.bdf"
HEADLINE_FONT = "7x13B.bdf"
SPEED = 35.0                # marquee speed, pixels per second
MIN_SLIDE_SECONDS = 4.0
RULE = (40, 40, 70)

_ITEM_RE = re.compile(r"<item(?:\s[^>]*)?>(.*?)</item>", re.S)
_CDATA_RE = re.compile(r"<!\[CDATA\[(.*?)\]\]>", re.S)
_BASE_RE = re.compile(r"^(https?)://([^/?#]*)(/[^?#]*)?$", re.I)


def parse_topics(lines):
    """Lines "Label|search|country" -> [{label, query, country}].

    Country ES or AR (default ES); an empty search means the country's top
    stories. Lines without a label or with an unknown country are skipped.
    """
    if not isinstance(lines, (list, tuple)):
        return []
    out = []
    for line in lines:
        parts = str("" if line is None else line).split("|")
        label = parts[0].strip()
        if not label:
            continue
        country = (parts[2] if len(parts) > 2 else "").strip().upper()
        if country and country not in LOCALES:
            continue
        query = (parts[1] if len(parts) > 1 else "").strip()
        out.append({"label": label, "query": query, "country": country or "ES"})
    return out


def normalize_base(raw):
    """'192.168.1.10:8080/' -> 'http://192.168.1.10:8080' ('' when unusable)."""
    s = str(raw or "").strip()
    if not s:
        return ""
    if not re.match(r"^[a-z][a-z0-9+.-]*:", s, re.I) or re.match(r"^[a-z0-9.-]+:\d+(/|$)", s, re.I):
        s = "http://" + s
    m = _BASE_RE.match(s)
    if not m or not re.fullmatch(r"[a-z0-9.\-\[\]:]+", m.group(2), re.I) or m.group(2)[0] in ":.":
        return ""
    path = re.sub(r"/+", "/", m.group(3) or "").rstrip("/")
    return "%s://%s%s" % (m.group(1).lower(), m.group(2), path)


def feed_url(base, topic):
    """NAS proxy URL of a topic: top stories or a search (same shape as the TV app)."""
    locale = LOCALES.get(topic["country"], LOCALES["ES"])
    if not topic["query"]:
        return "%s/news/rss?%s" % (base, locale)
    # safe= mirrors JavaScript's encodeURIComponent.
    query = urllib.parse.quote(topic["query"], safe="!~*'()")
    return "%s/news/rss/search?q=%s&%s" % (base, query, locale)


def _tag_text(xml, tag):
    """Text of the first <tag>: CDATA verbatim, entities decoded, whitespace collapsed."""
    m = re.search(r"<%s(?:\s[^>]*)?>(.*?)</%s>" % (tag, tag), xml, re.S)
    if not m:
        return ""
    raw, out, last = m.group(1), [], 0
    for c in _CDATA_RE.finditer(raw):
        out.append(html.unescape(raw[last:c.start()]))
        out.append(c.group(1))
        last = c.end()
    out.append(html.unescape(raw[last:]))
    return " ".join("".join(out).split())


def parse_rss(text):
    """RSS text -> [{title, source}]. Google's " - <source>" title suffix is removed."""
    items = []
    for m in _ITEM_RE.finditer(str(text or "")):
        title = _tag_text(m.group(1), "title")
        source = _tag_text(m.group(1), "source")
        suffix = " - " + source
        if source and len(title) > len(suffix) and title.endswith(suffix):
            title = title[:-len(suffix)]
        if title:
            items.append({"title": title, "source": source})
    return items


def build_slides(topics, results, per_topic):
    """Feeds (None = failed) -> flat list of slides, at most `per_topic` per topic."""
    slides = []
    for topic, items in zip(topics, results):
        items = (items or [])[:per_topic]
        for k, item in enumerate(items):
            slides.append({"label": topic["label"], "title": item["title"],
                           "source": item.get("source", ""), "n": k + 1, "of": len(items)})
    return slides


def marquee_text(slide):
    """Headline + source, folded to ASCII (what draw_text renders, so widths match)."""
    text = slide["title"]
    if slide.get("source"):
        text += " - " + slide["source"]
    return ascii_fold(text)


def slide_seconds(text_width, panel_width, speed=SPEED, minimum=MIN_SLIDE_SECONDS):
    """Time on screen: long headlines scroll fully once, short ones stay `minimum`."""
    if text_width <= panel_width:
        return minimum
    return max(minimum, (text_width + panel_width) / float(speed))


def marquee_x(text_width, panel_width, t, speed=SPEED):
    """X of the text at time t: centred when it fits, else scrolling right to left."""
    if text_width <= panel_width:
        return (panel_width - text_width) // 2
    return max(-text_width, panel_width - int(t * speed))


def slide_at(durations, t):
    """(index, seconds into that slide) at time t; the playlist loops."""
    total = sum(durations)
    t = t % total if total > 0 else 0.0
    for i, d in enumerate(durations):
        if t < d:
            return i, t
        t -= d
    return len(durations) - 1, 0.0


def start_index(previous, count):
    """Slide to start with: the rotation continues where the last visit stopped."""
    if count <= 0 or isinstance(previous, bool) or not isinstance(previous, int):
        return 0
    return previous % count


def _state_path():
    return os.path.join(paths.data_dir(), "news_state.json")


def load_next():
    try:
        with open(_state_path(), "r", encoding="utf-8") as fh:
            return json.load(fh).get("next")
    except (OSError, ValueError, AttributeError):
        return None


def save_next(value):
    try:
        with open(_state_path(), "w", encoding="utf-8") as fh:
            json.dump({"next": int(value)}, fh)
    except OSError:
        pass  # only affects where the next visit starts


def fetch_all(base, topics):
    """Every topic in parallel; a failing feed is None and does not hide the others."""
    def one(topic):
        try:
            return parse_rss(net.get_text(feed_url(base, topic), timeout=FETCH_TIMEOUT,
                                          cache_seconds=FEED_TTL))
        except net.NetError as ex:
            print("news: %s: %s" % (topic["label"], ex))
            return None

    with concurrent.futures.ThreadPoolExecutor(max_workers=min(4, len(topics))) as pool:
        return list(pool.map(one, topics))


class News(Widget):
    widget_id = "news"

    def _int_cfg(self, cfg, key, lo, hi, default):
        try:
            return max(lo, min(hi, int(cfg.get(key, default))))
        except (TypeError, ValueError):
            return default

    def _loading(self):
        self.canvas.Clear()
        self.draw_text(self.canvas, LABEL_FONT, "Cargando...", GREY,
                       top=(self.height - 8) // 2, align="center")
        self.present()

    def render(self):
        cfg = self.cfg()
        msg_seconds = max(2, min(5, self.remaining()))
        base = normalize_base(cfg.get("nas_url"))
        if not base:
            self.show_message(["Configura", "la URL", "del NAS"], color=YELLOW, seconds=msg_seconds)
            return
        topics = parse_topics(cfg.get("topics"))
        if not topics:
            self.show_message(["Sin temas"], color=YELLOW, seconds=msg_seconds)
            return
        self._loading()
        results = fetch_all(base, topics)
        if all(r is None for r in results):
            self.show_message(["Sin conexion"], color=RED, seconds=msg_seconds)
            return
        slides = build_slides(topics, results, self._int_cfg(cfg, "headlines_per_topic", 1, 10, 4))
        if not slides:
            self.show_message(["Sin noticias"], color=YELLOW, seconds=msg_seconds)
            return
        self.play_slides(slides)

    def play_slides(self, slides):
        label_font = self.load_font(LABEL_FONT)
        font = self.load_font(HEADLINE_FONT)
        width = self.width
        first = start_index(load_next(), len(slides))
        order = slides[first:] + slides[:first]
        texts = [marquee_text(s) for s in order]
        widths = [self.text_width(font, t) for t in texts]
        durations = [slide_seconds(w, width) for w in widths]
        headline_top = 10 + (self.height - 10 - font.height) // 2
        shown = {"i": 0}

        def draw(canvas, t):
            i, local = slide_at(durations, t)
            shown["i"] = i
            slide = order[i]
            counter = "%d/%d" % (slide["n"], slide["of"])
            counter_w = self.text_width(label_font, counter)
            label = self.fit_text(label_font, ascii_fold(slide["label"]).upper(),
                                  width - counter_w - 3)
            self.draw_text(canvas, label_font, label, CYAN, x=1, top=0)
            self.draw_text(canvas, label_font, counter, GREY, x=width - counter_w - 1, top=0)
            self.fill_rect(canvas, 0, 9, width, 1, RULE)
            x = marquee_x(widths[i], width, local)
            self.draw_text(canvas, font, texts[i], WHITE, x=x, top=headline_top)

        try:
            self.play(max(1.0, self.remaining()), draw, fps=25)
        finally:
            save_next(first + shown["i"] + 1)


if __name__ == "__main__":
    run_widget(News)
