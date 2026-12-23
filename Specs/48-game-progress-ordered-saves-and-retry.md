# 48: Game tracker: one save at a time, and retry a failed one

Project A, step 4 of 8. Needs spec 47.

## Goal

Two faults pinned in spec 47 lose ticks: a slow older save can land after a newer
one, and a failed save is never sent again unless you change something else.

## Exact behaviour (`progressSync.js`)

- At most one normal save is in flight. A change made meanwhile marks the state as
  unsaved. When the running save ends, the latest state is sent after the usual
  300 ms debounce, or at once if that time has passed.
- Unsaved is cleared only by a 2xx for a save that contained the latest change.
- A network error, 5xx or 429 stays unsaved and is retried after 5 s, 15 s, then
  every 60 s while the page is open. A new change sends the normal way and resets
  the delays. Use one retry timer, never two.
- 400 and 413 are not retried on a timer: the same body would fail again. The state
  stays unsaved, so the next change or page hide sends it.
- 401: as today (key cleared, message). The state stays unsaved, no timer. Entering
  a key sends it.
- New `retryNow()`: if there is unsaved state, a key and nothing in flight, send
  now. The hook calls it on the window `online` event and when the page becomes
  visible.
- `flush()` (page hidden) sends unsaved state at once with `keepalive`. This is the
  one case that may run beside a save in flight: iOS can kill the page a moment
  later, and the newest state must leave the phone.
- `flush()` sends nothing when the newest state is already in a request in flight,
  normal or flush. `pagehide` and `visibilitychange` usually fire together, so the
  second call must be silent.
- When a flush ran beside another save, the older one can land last. So the state
  stays unsaved until both have ended; if the page is still alive, send the newest
  state once more. Only that reply makes the page clean.
- A load or save without an answer after 15 s is aborted and counts as a network
  error. Otherwise one hung request would block every later save.
- Browsers refuse a `keepalive` request when the bodies in flight add up to more
  than 64 KB. When the body is over 60,000 bytes (UTF-8, not characters), send it
  without `keepalive`: it may not finish, but with `keepalive` it never starts. The
  state stays unsaved until a reply arrives, so coming back to the page sends it again.
- Status is `saving` while a save runs and `error` with the message until a save
  works. A later success clears the message. `stop()` cancels the retry timer.

## Out

Saves from two devices (50, 51), a failed first load (52), keeping unsent changes
across a reload, new texts or markup.

## Tests

Turn faults 1 and 2 from spec 47 into plain `it`. Add: no overlap across five fast
changes with 2 s replies, and the last PUT has all five; 500, 500, 204 gives sends
at the stated delays, then none; 400 is not retried on a timer but the next change
sends; 401, then a key, sends the unsaved tick; `retryNow` with nothing unsaved
sends nothing; `retryNow` cancels the waiting timer; `flush` during a slow save
sends the newest state with `keepalive`; `flush` twice sends once; `flush` beside a
slow save that lands last ends with the newest state on the server; a save that never
answers is aborted at 15 s and retried.

## Done when

- `npm run build` and `npm test` pass; `npx prettier --check` passes on the
  files you touched.
