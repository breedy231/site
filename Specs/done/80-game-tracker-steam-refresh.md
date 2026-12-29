# 80: Game tracker: refresh Steam ticks when you come back to the tab

Surface: React island `/games/<slug>`.

## Goal

Achievements earned while the tab was in the background appear without a reload.

## True today (read)

`games/useSteam.js` fetches once per mount. Spec 52 refreshes saved progress on return, but not Steam.

## In

- New `games/steamSync.js`: `createSteamSync({ url, fetchFn, onData })` with `load()` and `becameVisible()`, the
  clock from `Date.now()`. `becameVisible` fetches if no request is running and the last one started more than
  10 minutes ago (the server's cache time).
- A failed first load gives the empty value, as today. A failed later fetch keeps the data shown, and so does a
  later reply with a `warning` and no achievements.
- `useSteam.js` uses it and listens for `visibilitychange`; it removes the listener and ignores late answers on
  unmount. No `appid`: no requests. The returned shape and the two exported formatters stay.
- Never add `?refresh=1`. Steam ticks are still never written to the progress record.

## Out

`netlify/functions/steam.js`, a refresh button, polling.

## Tests

New `games/steamSync.test.js`, fake timers: no refetch before 10 minutes; refetch after shows new achievements; a
failure and a warning-only reply keep the old ones; two quick returns make one request.

## Done when

- `npm run build` and `npm test` pass; `npx prettier --check` passes on the files you touched.
- This file is moved to `Specs/done/`.
