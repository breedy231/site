# 90: Game tracker: a Steam request that never answers does not block later ones

Surface: `src/components/games/steamSync.js` and the `fetchFn` in `useSteam.js`.

## True today (read)

`request()` awaits `fetchFn(url)` with no time limit. If no reply comes, `inFlight` stays true, so
`becameVisible` never fetches again, and a first load never calls `onData`.

## In

- Give each request 15 s, covering the reply body: pass `{ signal }` to `fetchFn`, abort it at the limit, and
  reject even if the fetch ignores the signal. Clear the timer when the request ends. A timeout is handled as
  any failed request.
- `useSteam` passes the options on: `fetchFn: (url, init) => fetch(url, init)`.

## Out

The 10 minute refetch rule, `netlify/functions/steam.js`, `progressSync.js`.

## Tests

`steamSync.test.js` (fake timers): a first load with no reply gives `EMPTY` after 15 s; after it, a later
`becameVisible` fetches again; a stalled `json()` also times out; a late reply is ignored; a timeout on a
refetch keeps the shown data; no timer is left after a normal reply. Update the existing
`toHaveBeenCalledWith(URL)` assertion for the second argument.

## Done when

- `npm run build`, `npm run typecheck` and `npm test` pass; `npx prettier --check` passes on the files you touched.
- This file is moved to `Specs/done/`.
