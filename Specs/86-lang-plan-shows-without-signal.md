# 86: Spanish plan: show the saved plan when the login check cannot be answered

Surface: `public/lang/index.html` (static mini-app).

## Goal

With poor signal the plan on the phone is shown, not a password screen that cannot work.

## True today (read)

On load the page GETs `/api/auth`. A failed request, a non-OK status or a body that is not JSON all end in
`showGate()`, the same as "not logged in". The phone has a copy (`spanish-plan-v1`) and keeps unsent marks. A
request that hangs leaves the page blank (`body.gated`).

## In

Decided 2026-12-28: `/lang` only, small change.

- Move the on-load check into a block between `// gate:begin` and `// gate:end`: a function that takes
  `fetchFn`, `storage`, `showGate`, `hideGate`, `start`, and uses `setTimeout` / `clearTimeout`.
- A saved copy exists when `spanish-plan-v1` parses to an object whose `checked` is a plain object. Storage
  that throws counts as none.
- Answers:
  - 200 with `authed: true`: `hideGate()`, `start()` (as now).
  - 200 with `authed: false`, or 401 / 403: `showGate()` (as now), saved copy or not.
  - Anything else (rejected fetch, other status, not JSON, no boolean `authed`): with a saved copy
    `hideGate()`, `start()`; without one `showGate()`.
- No answer after 5 s and a saved copy exists: `hideGate()`, `start()`. A later answer still follows the rules
  above (a second `start()` is `sync.resume()`), except that "anything else" then does nothing: it must not
  hide a password screen that a 401 from `/api/progress` has put up meanwhile. Clear the timer when an answer
  comes first.

A device that has never logged in has no saved copy (`spanish-plan-v1` is written only after `start()`, and
the password screen has been there since the plan was first published), so it never shows a plan here.

The login check still guards sending: `/api/progress` answers 401 without the cookie, and `onLoginNeeded`
then shows the gate. Marks stay on the unsent list until a login.

## What is never lost

- This spec does not change the `sync:begin` block, the storage keys or their shapes.
- Marks made on a plan shown this way are on the unsent list and in the phone copy, and reach the server after
  signal and login return. Showing the plan writes neither key.

## Out

A service worker (the page itself still has to load), `/api/auth`, the password form, `public/lang/honeymoon/`,
any offline notice.

## Tests

New `netlify/functions/lib/lang-gate.test.js` (load the block as `lang-sync.test.js` does): each answer above,
with and without a saved copy; damaged saved text counts as none; the 5 s path; a late `authed: false` shows
the gate; after the 5 s path a late failure calls neither `hideGate` nor `start`; with no saved copy nothing
but `authed: true` calls `start`. In `lang-sync.test.js`: `start()` offline with a saved copy shows it, a mark is listed, and a later
401 asks for login and keeps the mark.

## Done when

- `npm run build` and `npm test` pass; `npx prettier --check` passes on the files you touched.
- This file is moved to `Specs/done/`.
