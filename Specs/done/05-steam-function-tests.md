# 05: Steam function: tests for cache, stale and private-profile paths

## Goal

`netlify/functions/steam.js` has the most branches of any function here
(10-minute cache, `?refresh=1`, private profiles, stale-on-error, a fallback
to the owned-games list) and no tests. Pin its behaviour so later changes to
the game tracker cannot break it silently. Tests only.

Surface: Netlify function. PR #305 (game tracker redesign) does not touch
`steam.js`; do not touch any file under `src/components/games/`,
`netlify/functions/game-progress.js` or `lib/tracker-key.js`.

## Scope

In: new `netlify/functions/lib/steam.test.js`. Mock `@netlify/blobs` like
`lib/progress.test.js` (a store with `get` and `setJSON`), stub `fetch` with
`vi.stubGlobal` and route by URL substring (`GetPlayerAchievements`,
`GetRecentlyPlayedGames`, `GetOwnedGames`), set `STEAM_API_KEY` and
`STEAM_ID` with `vi.stubEnv`, control time with `vi.setSystemTime`.

Out: any change to `steam.js`. If a test shows behaviour that looks wrong,
keep the test describing what the code does, mark it with a comment, and add
a line to `NIGHT_TODOS.md`. Do not fix it tonight.

## Behaviour to pin

Request handling:

- OPTIONS → 204. POST → 405. Missing, empty, non-numeric or 11-digit
  `appid` → `400 { error: "Bad appid" }`, no `fetch`.
- Missing `STEAM_API_KEY` or `STEAM_ID` → `503`, no `fetch`.
- Every JSON response has `Cache-Control: no-store` (the OPTIONS 204 has
  no headers).

Cache:

- Cached payload younger than 10 minutes → returned as is, no `fetch`.
- Cached payload older than 10 minutes → live fetch, new payload written to
  key `steam:<appid>` in store `game-tracker`.
- `?refresh=1` with a fresh cache → live fetch anyway.
- `store.get` throwing → live fetch still happens.
- `store.setJSON` throwing → the fresh payload is still returned with 200.

Live fetch:

- Only achievements with `achieved === 1` are returned, as
  `{ apiname: unlocktime }`; missing `unlocktime` → `0`.
- Achievements 403 or 401 → `achievements: {}` and `warning` contains
  "private"; `playerstats.success === false` → `warning` is the Steam error
  text.
- Game in recently-played → `playtime2w` and `playtimeForever` from it; the
  owned-games request still happens when `lastPlayed` is missing, and fills
  it.
- Game not in recently-played → values from owned-games, `playtime2w: null`.
- Owned-games answering an empty `response` object → private warning; the
  same warning from both calls appears once.
- `rtime_last_played: 0` → `lastPlayed: null`.
- `fetchedAt` is the current time.

Failure:

- Upstream 500 (or `fetch` rejecting) with a cached payload of any age →
  `200` with the cached payload plus `stale: true`.
- Same with no cache → `502 { error }` containing "Steam request failed".

## Done when

- `npm run build` and `npm test` pass; `npx prettier --check` passes on the
  new file.
- `git diff --stat` for the commit shows only the new test file and the spec
  move.
