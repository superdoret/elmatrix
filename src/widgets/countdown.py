"""Days left until important dates (see events.py for the line format)."""
import calendar
import math
from datetime import date

from events import parse_event
from widget_base import Widget, run_widget, ascii_fold, page_plan, WHITE, YELLOW, GREEN, RED, CYAN

MIN_PAGE = 3.0
GOLD = (255, 200, 40)
CONFETTI = (YELLOW, (255, 90, 138), CYAN, GREEN, (255, 138, 60))
STAR = ("..X..", "XXXXX", ".XXX.", ".X.X.", "X...X")
NUMBER_TOP, CAPTION_TOP = 10, 25


def parse_events(lines):
    """Event lines -> [(name, date, yearly, star)]; invalid lines are skipped."""
    return [event for event in map(parse_event, lines) if event is not None]


def next_yearly(when, today):
    """Next yearly occurrence on or after today; Feb 29 falls on Feb 28 in non-leap years."""
    def in_year(year):
        return date(year, when.month, min(when.day, calendar.monthrange(year, when.month)[1]))

    this_year = in_year(today.year)
    return this_year if this_year >= today else in_year(today.year + 1)


def window_end(today):
    """Last day the screen shows: the same day next month, clamped (31 Jan -> 28/29 Feb)."""
    year, month = (today.year + 1, 1) if today.month == 12 else (today.year, today.month + 1)
    return date(year, month, min(today.day, calendar.monthrange(year, month)[1]))


def empty_lines(events, today):
    """Message when there is nothing to list; later events are not called past."""
    end = window_end(today)
    later = any((next_yearly(e[1], today) if e[2] else e[1]) > end for e in events)
    return ["Sin eventos", "este mes"] if later else ["Sin eventos"]


def days_left(target, today):
    return (target - today).days


def build_rows(events, today, show_past=False):
    """-> [(name, days, star)] upcoming first (soonest first), then past ones if wanted.

    Upcoming events are listed up to window_end(today), inclusive.

    Yearly events count to their next occurrence, so they are never past.
    """
    rows = [(name, days_left(next_yearly(when, today) if yearly else when, today), star)
            for name, when, yearly, star in events]
    limit = days_left(window_end(today), today)
    upcoming = sorted((r for r in rows if 0 <= r[1] <= limit), key=lambda r: r[1])
    past = sorted((r for r in rows if r[1] < 0), key=lambda r: -r[1])
    return upcoming + (past if show_past else [])


def describe(days):
    """-> (big text, caption, color)."""
    if days == 0:
        return "HOY", "", GREEN
    if days > 0:
        return str(days), "dia" if days == 1 else "dias", WHITE
    return str(-days), "dia atras" if days == -1 else "dias atras", RED


def _noise(n):
    """Repeatable pseudo random number in [0, 1): the effects are a pure function of time."""
    x = math.sin(n * 12.9898) * 43758.5453
    return x - math.floor(x)


def decorate(canvas, t, texts, today):
    """Twinkling stars and sparkles (confetti on the day) at least 1 px away from every text box (and never over a star)."""
    width, height = canvas.width, canvas.height
    boxes = list(texts)

    def free(x, y):
        return 0 <= x < width and 0 <= y < height and not any(
            left - 1 <= x <= left + w and top - 1 <= y <= top + h for left, top, w, h in boxes)

    def dot(x, y, rgb):
        if free(x, y):
            canvas.SetPixel(x, y, *rgb)

    glow = 0.5 + 0.5 * math.sin(t * 5)
    star_color = (255, int(150 + 90 * glow), int(20 + 120 * glow))
    for left in (2, width - 7):
        cells = [(left + x, 15 + y) for y, line in enumerate(STAR) for x, c in enumerate(line) if c == "X"]
        if all(free(x, y) for x, y in cells):
            for x, y in cells:
                canvas.SetPixel(x, y, *star_color)
            boxes.append((left, 15, 5, 5))
    for i in range(7):  # sparkles move to another spot on every cycle
        cycle = int(t * 1.2 + _noise(i + 1))
        dot(int(_noise(i * 7 + cycle * 13) * width), int(8 + _noise(i * 11 + cycle * 17) * (height - 8)),
            GOLD if i % 3 else WHITE)
    if today:
        for i in range(48):
            y = (_noise(i + 101) * height + t * (7 + _noise(i + 201) * 9)) % height
            dot(int(_noise(i + 301) * width), int(y), CONFETTI[i % len(CONFETTI)])


def visit_plan(count, duration):
    """-> (seconds per event, visit seconds): every event gets a page, even past the duration."""
    return page_plan(count, duration, MIN_PAGE)


def row_index(t, page_seconds, count):
    return min(int(t / page_seconds), count - 1)


class Countdown(Widget):
    widget_id = "countdown"

    def render(self):
        cfg = self.cfg()
        events, today = parse_events(cfg["events"]), date.today()
        rows = build_rows(events, today, cfg["show_past"])
        if not rows:
            self.show_message(empty_lines(events, today), color=YELLOW, seconds=3)
            return
        page_seconds, total = visit_plan(len(rows), self.duration())

        def draw(canvas, t):
            self.draw_event(canvas, t, *rows[row_index(t, page_seconds, len(rows))])

        self.play(total, draw, fps=10 if any(r[2] for r in rows) else 4)

    def draw_event(self, canvas, t, name, days, star):
        """One event page; highlighted ones get a gold name and decorations."""
        small = self.load_font("5x8.bdf")
        big = self.load_font("9x15B.bdf")
        text, caption, color = describe(days)
        if days == 0 and int(t * 2) % 2:
            color = YELLOW  # blink on the day itself
        lines = [(small, self.fit_text(small, ascii_fold(name), canvas.width - 2), GOLD if star else CYAN, 0),
                 (big, text, color, NUMBER_TOP)]
        if caption:
            lines.append((small, caption, WHITE, CAPTION_TOP))
        boxes = []
        for font, line, rgb, top in lines:
            width = self.draw_text(canvas, font, line, rgb, top=top, align="center")
            boxes.append(((canvas.width - width) // 2, top, width, font.height))
        if star:
            decorate(canvas, t, boxes, days == 0)


if __name__ == "__main__":
    run_widget(Countdown)
