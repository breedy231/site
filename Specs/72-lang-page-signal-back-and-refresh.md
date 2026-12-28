# 72: Spanish plan: send when the signal returns, refresh when you come back

Needs spec 71. If `createLangSync` has no `started` flag, skip this spec.

Surface: `public/lang/index.html`.

## Goal

Marks made with no signal go out when it returns, and a tab left open shows marks made on another device.

## True today (read)

There is no `online` listener (the game tracker has one), so a failed send waits for another tap or a tab switch.
`pageVisible()` sends only when something is unsent, so a tab open since yesterday shows yesterday's marks.

## In

- In the sync block, remember the time of the last good GET (`Date.now()` in `gotRemote`). `pageVisible()` (after
  `start()`, when not `running` and not `waiting`) calls `runSend` if the first load never worked, or something is
  unsent, or the last good GET is more than 30 s old.
- `resume()` also sends when the last GET answered 401 (keep a flag, cleared by a good GET), so a refresh that
  asked for the login is done after it. Otherwise `resume()` stays as it is.
- With nothing unsent this is a GET only: the existing `if(listEmpty(list))` path shows it and never POSTs.
- Outside the block: `window.addEventListener("online", ...)` calls `sync.pageVisible()`.
- Edges: a failed refresh with nothing unsent changes nothing on screen and schedules no retry; a tap made while
  the refresh GET is in flight stays on screen and is posted; a refresh answering 401 asks for the login, and the
  server copy is loaded after it.

## Out

A "not saved" message, the gate when `/api/auth` cannot be reached (`Specs/draft-offline-on-the-road.md`), a
polling timer, the server.

## Tests

`lang-sync.test.js`, fake timers: after 31 s `pageVisible()` GETs and shows a newer server record, with no POST;
within 30 s with nothing unsent it makes no request; after a failed first load it loads; a failed refresh keeps
the state and the phone copy; a mark during the refresh GET survives and is posted; a refresh answering 401, then
`resume()`, shows the newer record.

One existing test contradicts the new behaviour and must be updated: "does not retry on its own when no changes
are remembered" calls `pageVisible()` after a failed first load and expects one GET. Keep its check that no timer
retries (one GET after 60 s), then expect the second GET after `pageVisible()`, still with no POST. No other
existing test changes.

## Done when

- `npm run build` and `npm test` pass; `npx prettier --check` passes on the files you touched.
- This file is moved to `Specs/done/`.
