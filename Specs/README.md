# Specs

Work queue for the night shift (see `NIGHT_SHIFT.md`). The agent takes specs
in filename order, one commit each, and moves finished ones to `done/`.

- `NN-short-name.md`: ready. The agent will pick it up tonight.
- `draft-*.md`: not ready. The agent ignores it.

A good spec says: the goal, what's in and out of scope, behavior including
edge cases, and how to know it's done. For this repo, say which surface it
touches (Astro page, React island, `public/` mini-app, or a Netlify function)
and how to prove it offline, since the agent can't run the site against real
APIs. The more `CLAUDE.md` and `NIGHT_SHIFT.md` already explain, the shorter a
spec can be.

## Decisions (do not re-propose)

- 2026-12-20, custom Heads Up decks: saved decks with no words or a blank
  title stay visible. Do not hide them in `isValidDeck`: hiding is silent, and
  the next save would delete them from the phone for good. Spec 28's crash
  guard is the whole fix.

- 2026-12-28, offline use: only `/lang` shows its saved plan when the login check cannot be answered (spec 86).
  No service worker for `/cards`, `/headsup` or `/lang`.
- 2026-12-28, pages per day: no offline support. The service worker code never ran and is deleted (spec 88),
  not revived.

## Projects in the queue (2026-12-23)

Work in number order. Each step leaves the site working, so a night can stop
after any of them.

### A. Saved game progress cannot be lost (45 to 52)

Why: the tracker sends its whole state on every change. A slow save, a failed
save, or a tab left open on another device can erase ticks, and there is no
second copy.

1. 45, 46: keep a daily copy on the server (games and Spanish plan), and a way
   to restore one. First, so there is a way back if a later step goes wrong.
2. 47: move load and save into a tested module, no behaviour change.
3. 48: one save at a time, retry a failed one.
4. 49, 50, 51: name each change, let the server refuse a save based on an old
   copy, then put the page's changes on top of the newer record.
5. 52: refresh a tab you come back to, retry a failed first load.

### B. Spanish tracker saves (53 to 56)

Why: used daily, no tests, and it loses marks even when online.

1. 53: put the save code in a tested block, no behaviour change.
2. 54: saves in order, send before the page goes away.
3. 55: marks made while the page loads.
4. 56 `lang-page-expired-login`: login expired while the page is open.
5. 56 `lang-page-unsent-marks-survive`: marks that could not be sent are kept on
   the phone and put on top of the server copy later.

Decided 2026-12-23: the phone's unsent changes win over the server copy, item by
item. The game tracker has the same question (changes that could not be sent
before the page closed); that one is still open.

### Single specs (57 to 61)

No order needed, except that 57 goes after 49 (same handlers).

## Projects in the queue (2026-12-27)

Work in number order. Each step leaves the site working.

### A. Heads Up does not lose a round or a deck (62 to 64)

A late "Now Trending" answer stays out of the way, the round pauses when the page is hidden, and unreadable
saved decks are copied before a save. No order needed between them.

### B. Cards keeps what you score (65 to 67)

65 first: tested storage that damaged data or a second open tab cannot wipe. Then 66 (the running score
survives) and 67 (undo the last recorded win). 66 and 67 need 65.

### Single specs (68 to 70)

Honest status text in the game tracker, the right playlist for the right book, and an honest heading for old
listening data. No order needed.

Waiting for Brendan: the `draft-*.md` files.

## Projects in the queue (2026-12-28)

Work in number order. Each step leaves the site working.

### A. Spanish plan stays in sync (71, 72)

71 first: coming back to the tab at the password screen stops sync until a reload. 72 (send when the signal
returns, refresh on return) needs 71.

### B. Heads Up rough edges (73 to 76)

The clock must not restart while you are away, sounds are retried, a failed delete says so, and a quit trending
round counts. No order needed.

### C. Pages per day (77 to 79)

The new playlist stays on screen, the number is today's, and the lookup shows the current search. 79 after 78.

### Single specs (80, 81)

Steam ticks refresh on return; Trakt sign-in errors carry no reply text.

### Type check (82)

Turns on the type checker for the plain JavaScript. No order needed.

Checked and not bugs (do not re-propose): the `/cards` "Quick" filter (`tags.length` is a field, not a count), and
a Spanish phone copy without `checked` (`applyList` repairs it at start).

Waiting for Brendan: the `draft-*.md` files.

## Projects in the queue (2026-12-30)

Work in number order. Each step leaves the site working.

### A. Saved things are not thrown away by accident (83, 84)

Cards asks before clearing a score, and added tracker items can be removed. Keeping unsent tracker
changes on the phone waits for Brendan's answer (draft).

### B. Pages per day (87 to 89)

A new book starts at zero, the deadline day counts, and a stalled search gives up. In number order (one file).

### Single specs (86, 90 to 92)

The Spanish plan shows with poor signal, a stalled Steam request ends, a signal that returns mid-send is used,
and an unreachable Trakt offers "Try again". No order needed.

Waiting for Brendan: `draft-honeymoon-archive-saving.md`.
