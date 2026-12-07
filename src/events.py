"""Countdown event lines: "Name|YYYY-MM-DD" plus optional flags in any order.

Flags: "yearly" (every year) and "star" (highlighted on screen).
Pure helpers shared by the countdown widget and the settings validation.
"""
from datetime import datetime

FLAGS = ("yearly", "star")


def parse_event(line):
    """-> (name, date, yearly, star), or None when the line is not a usable event."""
    name, *rest = (part.strip() for part in str(line).split("|"))
    if not name or not rest or any(flag not in FLAGS for flag in rest[1:]):
        return None
    try:
        when = datetime.strptime(rest[0], "%Y-%m-%d").date()
    except ValueError:
        return None
    return name, when, "yearly" in rest[1:], "star" in rest[1:]
