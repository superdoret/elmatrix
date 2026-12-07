# Countdown: editable events and yearly birthdays

## Objective
In the countdown mode ("Cuenta regresiva"), on both the LED panel and webOS: edit the event list including
each date, and mark an event as a birthday so it repeats every year.

## Problem
- LED web panel edits events as raw text lines (`Name|YYYY-MM-DD`).
- webOS already edits name and date, but its date picker starts at 2020 and nothing repeats yearly.

## Scope and constraints
- Storage stays a list of strings, backward compatible: `Name|YYYY-MM-DD` (once) and
  `Name|YYYY-MM-DD|yearly` (birthday).
- A yearly event counts to its next occurrence (today included) and is never "past".
- Feb 29 birthdays fall on Feb 28 in non-leap years.
- Existing saved configs, including invalid lines, must keep loading without data loss.
- UI copy stays Spanish, matching the project. No version bump, push or PR.

## TDD
Strict TDD enabled (source: user global instructions).
Runners: `cd webos && npm test`; `cd src && python3 -m unittest discover -s tests`.

## Tasks
- [x] T1 webOS: yearly logic, date picker "repeat" column, birth years before 2020, list label and help.
      Route: delegated (writer trigger).
- [x] T2 LED: yearly logic in the widget; web panel event editor (name, date, birthday) and validation.
      Route: delegated (writer trigger).

## Delivery
Strategy: ask-on-risk. Forecast: ~300 authored lines.

## Verification
- Baseline: webOS 485/485, LED 206 OK.
- T1 (commit 1c3fe65): RED 6 failing tests, GREEN `cd webos && npm test` 488/488. Date screen checked in a
  1920x1080 browser render; not checked on the TV.
- T2 (commit a58b99b): RED 11 failures + 5 errors, GREEN `python3 -m unittest discover -s tests` 215 OK. Web panel
  editor driven in a real browser against a throwaway server; not checked on the Pi or a phone.
- Decision: saving the countdown settings rejects unreadable event lines; stored ones load unchanged and the
  editor shows them to be fixed or removed.

## Review
Assessed medium (481 lines, slice budget reached). Declined by the user for this candidate.

## Next step
Both tasks done. Push, PR and version bump are the user's call.
