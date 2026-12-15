# 25: Steam 403 on every call is a key error (502), not a "private profile" warning

## Goal

Brendan decided on 2026-12-15: a Steam 403 becomes a visible error (a key
problem: 502, logged) when the other Steam calls made with the same key in the
same request also answer 403. A 403 on achievements alone stays the quiet
"private profile" warning. This replaces `Specs/draft-steam-403-handling.md`.

Verified in `netlify/functions/steam.js` (origin/main f4c4e3d), 2026-12-15.
One request makes up to three calls with the same `key`, all through `getJson`:

1. `GetPlayerAchievements` in `fetchAchievements` (always). Today 401 or 403
   gives `{}` plus the warning "Steam profile game details are private".
2. `GetRecentlyPlayedGames` in `fetchPlaytime` (always). Today any non-OK,
   403 included, throws `GetRecentlyPlayedGames HTTP <status>`, which the
   handler turns into stale cache (200) or 502.
3. `GetOwnedGames` in `fetchPlaytime`, only when recently-played did not give
   both `lastPlayed` and `playtimeForever`. Real Steam never sends
   `rtime_last_played` there, so this nearly always runs, and it always runs
   when recently-played is refused. Today any non-OK throws.

`handler` runs 1 and (2, 3) with `Promise.all`. Only `src/components/games/useSteam.js`
calls the endpoint, and it already fails soft on a non-OK answer, so no client
change.

## Behavior (the rule)

- Key error: the achievements call answered 403 AND every playtime call that was
  made (recently-played, plus owned-games when it ran) answered 403. At least
  one playtime call is always made, so "all of them" is never empty. Result:
  `console.error` one line, then answer 502
  `{ error: "Steam rejected the API key (HTTP 403 on every call)" }`. Do not
  log or return the key, the Steam id or a URL. Do not read from or write to the
  cache for this outcome: no stale payload is served (a stale 200 would hide
  the problem), and `store.setJSON` is not called.
- Any other mix of 403s is a private profile, not an error:
  - achievements 403 (or 401) while a playtime call answered 200: warning, as
    today (this is the case the decision keeps quiet).
  - recently-played 403 with achievements not 403: no throw. Playtime fields
    come from owned-games if that answers 200, else stay `null`; add the
    warning "Steam profile game details are private" (same text, so the
    existing `Set` de-duplicates). This answers the draft's second item.
  - owned-games 403 while another call answered non-403: no throw, the same
    warning, playtime fields stay as recently-played left them.
  - 401 is not part of the key rule: achievements 401 keeps today's quiet
    warning, and 401 on the playtime calls keeps throwing as today (non-OK that
    is not 403).
- Every other non-OK status (500, 503, ...) and every network error keeps
  today's behavior: throw, then stale cache or 502 `Steam request failed: ...`.

## Scope

In:

- `netlify/functions/steam.js` only. Suggested shape: have `fetchAchievements`
  and `fetchPlaytime` return a `forbidden` flag, or push `status` into a shared
  array, instead of deciding alone; decide the key error in `handler` after
  `Promise.all`, before building the payload. Keep the handler's outer `catch`
  for everything else. Extract the decision as a small exported-free helper or
  keep it inline; do not add files.
- `netlify/functions/lib/steam.test.js` (function tests stay in
  `netlify/functions/lib/`). Flip the two pinned tests:
  - `it.each([401, 403])("treats achievements %i as a private profile")`
    (comment "Pinned as-is (see NIGHT_TODOS.md)"): keep it as the case "achievements
    alone": 401 and 403 with default (200) playtime routes still give 200, `{}`
    achievements, the private warning and `playtime2w` 120. Rewrite the comment
    to say the rule from this spec.
  - `"treats a 403 from recently-played as an upstream failure"`: replace. With
    `route({ GetRecentlyPlayedGames: () => status(403) })` (achievements 200,
    owned-games default 200) expect 200, the private warning, and playtime
    filled from owned-games (`playtimeForever` 4000, `lastPlayed` 1700002000,
    `playtime2w` null). Remove its "Looks wrong, pinned as-is" comment.
  - New tests: all three 403 gives 502 with the new error text, `store.setJSON`
    not called, `console.error` called once (spy with `vi.spyOn(console, "error")`
    and restore it), and the body and the log line contain neither `key123` nor
    the steam id; same with a fresh cache entry older than 10 minutes in
    `store.get` (older entry: still 502, not stale 200); achievements 403 with
    recently-played 403 and owned-games 200 gives 200 plus warning (not 502);
    achievements 200 with recently-played 403 and owned-games 403 gives 200,
    nulls and the warning; achievements 403 with recently-played 200 complete
    (owned-games not called) gives 200 plus warning; achievements 403 with
    recently-played 403 and owned-games 500 still gives the 502
    `Steam request failed` error (not the key error); recently-played 401 still
    throws (502).
  - Existing tests that must keep passing unchanged: "reports the same warning
    from both calls once", "joins different warnings with '; '", the stale-cache
    rows.
- `NIGHT_TODOS.md`: delete the two lines that start
  `- netlify/functions/steam.js:80` and `- netlify/functions/steam.js:48`.
- Update the header comment of `steam.js` ("Private profiles are not an error")
  with one sentence: 403 on every call is a key error (502).

Out: 401 on playtime calls, retry, the cache TTL, the client hook
(`useSteam.js`), the other functions, any change to payload fields.

## Done when

- The two formerly pinned tests are rewritten as above; all other existing
  tests pass untouched.
- `npm run build` and `npm test` pass; `npx prettier --check` passes on the
  files you touched.
