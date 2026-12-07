"""Countdown event lines: "Name|YYYY-MM-DD" (once) or "Name|YYYY-MM-DD|yearly" (every year).

Pure helpers shared by the countdown widget and the settings validation.
"""
from datetime import datetime


def parse_event(line):
    """-> (name, date, yearly), or None when the line is not a usable event."""
    name, *rest = (part.strip() for part in str(line).split("|"))
    yearly = len(rest) == 2 and rest[1] == "yearly"
    if yearly:
        rest.pop()
    if not name or len(rest) != 1:
        return None
    try:
        when = datetime.strptime(rest[0], "%Y-%m-%d").date()
    except ValueError:
        return None
    return name, when, yearly
