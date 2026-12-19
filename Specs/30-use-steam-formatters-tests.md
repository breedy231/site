# 30: Tests for the Steam display formatters

## Goal

`src/components/games/useSteam.js` exports two pure helpers used on the game
tracker page, `formatUnlockDate(unixSeconds)` and
`formatPlaytimeLine({ playtime2w, lastPlayed })`, with no tests (the other
`games/` modules have them). `formatPlaytimeLine` has branches on "this week"
versus date, and on missing halves, which is where a regression would show as
"NaNh" or "last played Invalid Date" on a public page.

Surface: pure functions, vitest default node env. Importing the file pulls in
`react` (installed) but nothing runs at import time, so it loads in node.

## Scope

In:

- New `src/components/games/useSteam.test.js` next to the module. Use
  `vi.useFakeTimers()` + `vi.setSystemTime(new Date("2026-12-19T12:00:00Z"))`
  and `vi.useRealTimers()` in `afterEach`. Do not assert locale-formatted
  strings exactly (locale and timezone vary): assert with
  `toMatch`/`toContain` on stable parts, or compute the expected string with
  the same `toLocaleDateString(undefined, ...)` call in the test.
- Rows: `formatUnlockDate(0)`, `null`, `undefined` give `null`; a real
  timestamp gives a string containing the year. `formatPlaytimeLine`:
  `{}` gives `null`; `playtime2w: 192` gives a line containing `3.2h this
week`; `playtime2w: 0` or `null` omits that half; `lastPlayed` 2 days
  ago gives a line with `last played` and a short weekday (compare to the
  `weekday: "short"` call); `lastPlayed` 30 days ago uses month/day (compare
  to the `month: "short", day: "numeric"` call, and assert it does not equal
  the weekday form); both halves join with " · ".
- If a row exposes a real bug (for example a negative or `NaN` input), fix it
  in `useSteam.js` with the smallest change, keep valid behaviour identical,
  and mention it in the commit message. Otherwise do not edit `useSteam.js`.

Out: the `useSteam` hook, `steam.js` the function, any UI.

## Done when

- `npm run build` and `npm test` pass; `npx prettier --check` passes on the
  files you touched.
