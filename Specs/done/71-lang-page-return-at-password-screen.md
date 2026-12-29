# 71: Spanish plan: leaving the password screen and coming back must not stop sync

Surface: `public/lang/index.html` (static mini-app).

## Goal

After typing the password the page always loads the server copy and sends what is unsent.

## True today (run offline against the `sync:begin` block, 2026-12-28)

`pageVisible()` and `flush()` run even before `start()`. With an unsent mark on the phone and no login, switching
to a password app and back (or just away) sends a GET, which answers 401 and sets `waiting = true`. After the
password is accepted the page calls `start()` (not `resume()`, because its `started` flag is still false), and
`runSend` returns at once because `waiting` is still true. The server copy is never loaded and new marks are
never sent, with no message, until a reload.

Reproduced: fake storage holding one unsent mark, fetch answering 401 then 200; `pageVisible()`, then `start()`,
then `setMark`. Result: one GET in total, no POST.

## In

Inside the sync block only:

- A `started` flag, set by `start()`. `flush()` and `pageVisible()` do nothing before it.
- `start()` sets `waiting = false` before its send (the page calls it only when it has a login).
- A mark made before `start()` cannot happen (the plan is hidden), so `setMark` and friends stay as they are.

In `NIGHT_TODOS.md`, remove the `public/lang/index.html:755 (loadLocal)` line: `start()` calls `applyList`, which
already replaces a missing `checked` with `{}`. Also remove the `CardGames.jsx:405 "Quick" filter` line: `tags` is an
object whose `length` field is `"quick"`, `"medium"` or `"long"`, so the filter works.

## Out

The gate markup, `/api/auth` handling, the storage keys and their shapes, `public/lang/honeymoon/`.

## Tests

`netlify/functions/lib/lang-sync.test.js` (they fail today): the reproduction above, once with `pageVisible()` and once
with `flush()`, ends with the server marks in `getState()` and the unsent mark posted; neither call makes a request
before `start()`. Every existing test stays unchanged.

## Done when

- `npm run build` and `npm test` pass; `npx prettier --check` passes on the files you touched.
- This file is moved to `Specs/done/`.
