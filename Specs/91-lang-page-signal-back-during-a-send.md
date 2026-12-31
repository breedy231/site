# 91: Spanish plan: a signal that returns during a send is not forgotten

Surface: the `sync:begin` block in `public/lang/index.html`.

## Goal

Unsent marks do not wait for another tap when the signal returns at a bad moment.

## True today (read)

`pageVisible()` (also the `online` handler) returns while `running`. If that send then fails (a failed POST,
or a failed retry GET) with no new mark, `ended` / `failedGet` schedule nothing.

## In

- A flag set by `pageVisible()` when it is ignored only because a send is running (`started`, not `waiting`).
  Each `runSend` clears it when it starts.
- When a send ends in failure and the flag is set and `hasUnsent()`, `schedule()` one more send. This covers
  `ended` and the `isRetry` branch of `failedGet`; the first failed GET already has its retry.

## What is never lost

The unsent list, `markSent`, the storage keys and the phone copy are not changed. This only starts a send that
already exists.

## Out

A timed retry for failed POSTs, the login handling, the page's gate code.

## Tests

`netlify/functions/lib/lang-sync.test.js`: `pageVisible()` during a POST that then fails sends again and the
list empties; the same during a failing retry GET; if the second send fails too there is no third without a new
event; a successful send adds no extra request; a 401 sends nothing more.

## Done when

- `npm run build` and `npm test` pass; `npx prettier --check` passes on the files you touched.
- This file is moved to `Specs/done/`.
