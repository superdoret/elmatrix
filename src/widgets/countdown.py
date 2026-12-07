"""Days left until important dates (see events.py for the line format)."""
import calendar
from datetime import date

from events import parse_event
from widget_base import Widget, run_widget, ascii_fold, page_plan, WHITE, YELLOW, GREEN, RED, CYAN

MIN_PAGE = 3.0


def parse_events(lines):
    """Event lines -> [(name, date, yearly)]; invalid lines are skipped."""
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
    """-> [(name, days)] upcoming first (soonest first), then past ones if wanted.

    Upcoming events are listed up to window_end(today), inclusive.

    Yearly events count to their next occurrence, so they are never past.
    """
    rows = [(name, days_left(next_yearly(when, today) if yearly else when, today))
            for name, when, yearly in events]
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
        small = self.load_font("5x8.bdf")
        big = self.load_font("9x15B.bdf")

        def draw(canvas, t):
            name, days = rows[row_index(t, page_seconds, len(rows))]
            text, caption, color = describe(days)
            if days == 0 and int(t * 2) % 2:
                color = YELLOW  # blink on the day itself
            self.draw_text(canvas, small, self.fit_text(small, ascii_fold(name), canvas.width - 2),
                           CYAN, top=0, align="center")
            self.draw_text(canvas, big, text, color, top=10, align="center")
            if caption:
                self.draw_text(canvas, small, caption, WHITE, top=25, align="center")

        self.play(total, draw, fps=4)


if __name__ == "__main__":
    run_widget(Countdown)
