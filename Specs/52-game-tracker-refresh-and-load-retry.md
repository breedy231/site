# 52: Game tracker: refresh when you come back, and retry a failed first load

Project A, step 8 of 8. Needs spec 51.

## Goal

1. A tab brought back after hours shows old ticks until you reload it.
2. If the first load fails, the page never tries again. It still says "editing" and
   shows the check boxes, but every tap is dropped. I ran this on the current hook:
   load rejected, then one tick gives an empty state and no request, with `canWrite`
   true.

## Exact behaviour

- Failed first load: retry after 5 s, 15 s, then every 60 s, and at once on `online`
  or when the page becomes visible. The error text stays until a load works, then it
  is cleared. Never two loads at once. `stop()` cancels the timer.
- Page becomes visible, the first load is done, nothing is unsent or in flight, and
  the last successful load or save was more than 30 s ago: load again quietly (status
  is not changed). Apply edits made during that load on top of the answer.
- If a save starts while a quiet refresh is running, ignore the refresh answer.
- A failed quiet refresh is ignored: no message, state kept.
- With unsent edits, becoming visible does what spec 48 does (send). No extra load.
- `GameTracker.jsx`: pass `canWrite && status !== "loading" && <first load done>` to
  the controls, so nothing looks tappable while taps would be dropped. The hook returns
  `loaded` for this. "Unlock editing"/"lock" keep using `canWrite` alone. The status
  word is `read-only` until the load is done. No new text or element.

## Out

Polling on a timer, steam data, the `/now` card.

## Tests

In `progressSync.test.js`: load fails twice, then works, at the stated delays; an
`online` call between delays loads once and cancels the timer; a refresh after 31 s
shows the other device's tick; none after 10 s; an edit during a slow refresh is kept
and saved; a refresh answer that arrives after a save started does not undo that save;
a failed refresh changes nothing.

## Done when

- `npm run build` and `npm test` pass; `npx prettier --check` passes on the
  files you touched.
