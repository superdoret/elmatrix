# Countdown: editable events and yearly repetition

## Objective
In the countdown mode ("Cuenta regresiva"), on both the LED panel and webOS: edit the event list including
each date, and make an event repeat every year (UI wording: "Cada año"; the file name keeps the original
feature identity).

## Problem
- LED web panel edits events as raw text lines (`Name|YYYY-MM-DD`).
- webOS already edits name and date, but its date picker starts at 2020 and nothing repeats yearly.

## Scope and constraints
- Storage stays a list of strings, backward compatible: `Name|YYYY-MM-DD` (once) and
  `Name|YYYY-MM-DD|yearly` (every year).
- A yearly event counts to its next occurrence (today included) and is never "past".
- Yearly Feb 29 events fall on Feb 28 in non-leap years.
- Editors list events in screen order: upcoming by days left, then past most recent first, then invalid;
  ties keep stored order. All events are listed, past included.
- Existing saved configs, including invalid lines, must keep loading without data loss.
- UI copy stays Spanish, matching the project. Version 1.6.4. No push or PR.

## TDD
Strict TDD enabled (source: user global instructions).
Runners: `cd webos && npm test`; `cd src && python3 -m unittest discover -s tests`.

## Tasks
- [x] T1 webOS: yearly logic, date picker "repeat" column, birth years before 2020, list label and help.
      Route: delegated (writer trigger).
- [x] T2 LED: yearly logic in the widget; web panel event editor (name, date, yearly) and validation.
      Route: delegated (writer trigger).
- [x] T3 Order both editors like the countdown screen (user-reported). Route: delegated. Commit 3d145d0.
- [x] T4 Neutral wording for the yearly repetition (user-reported). Route: delegated. Commit 6c4f07f.
- [x] T5 Version 1.6.4. Route: delegated. Commit a252c61.

## Delivery
Strategy: ask-on-risk. Forecast: ~300 authored lines. Actual is over the ~400 budget; apply the strategy
before opening a PR.

## Verification
- Baseline: webOS 485/485, LED 206 OK.
- T1 (commit 1c3fe65): RED 6 failing tests, GREEN `cd webos && npm test` 488/488. Date screen checked in a
  1920x1080 browser render; not checked on the TV.
- T2 (commit a58b99b): RED 11 failures + 5 errors, GREEN `python3 -m unittest discover -s tests` 215 OK. Web panel
  editor driven in a real browser against a throwaway server; not checked on the Pi or a phone.
- Decision: saving the countdown settings rejects unreadable event lines; stored ones load unchanged and the
  editor shows them to be fixed or removed.
- T3: RED webOS ordering test (stored order shown) and browser check (panel unsorted, 16 move buttons);
  GREEN webOS 489/489, LED 216 OK, browser check sorted on load and after save with nothing lost. Screen order
  was already correct on both; the added LED tie-order test passed without changes.
- Decisions: webOS never rewrites the stored order; the panel sorts on load and after save (not while typing),
  so saving there stores rows as shown. Move buttons removed for events; ties follow stored order.
- T4: RED 1 webOS + 2 LED tests; GREEN 489/489 and 216 OK.
- T5: webOS 489/489 after the bump (no new test; existing tests check the versions match).
- Not verified: TV, Pi, LED output, real phone.

## Review
Assessed medium (481 lines, slice budget reached). Declined by the user for this candidate.

## Next step
All tasks done. Push, PR, release and deploy are the user's call.
