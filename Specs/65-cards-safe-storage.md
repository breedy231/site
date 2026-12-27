# 65: Cards: never save over a leaderboard that could not be read

## Goal

The `/cards` leaderboard cannot be wiped by damaged storage, and damaged rows cannot blank the page. Give the
storage code its first tests.

## True today (read, `src/components/CardGames.jsx`)

- `loadState` returns the defaults when the stored text is not JSON, and the persist effect then saves the
  defaults over it on the same visit.
- A `leaderboard` that is a list passes the `typeof` check; wins added to it are lost by `JSON.stringify`.
- A row that is `null` makes `Leaderboard` throw on `row.a`.

## In

- New `src/components/cards/cardsStorage.js`: `DEFAULT_STATE`, `loadState(storage)`, `saveState(storage,
state)` and `addWin(leaderboard, gameId, winnerKey)` (moved from `recordWin`). Same key,
  `cards-tracker-v1`, same shape. No function throws.
- Damaged means: not JSON; not a plain object; `players` or `leaderboard` present but not a plain object; a
  row that is not a plain object; `a`, `b` or `played` present but not a whole number of 0 or more. Missing
  parts are not damage.
- `loadState` returns `{ state, canSave }`. It cleans what it can: keep good names and rows (also rows for
  unknown game ids), turn number strings such as `"3"` into numbers, use 0 for other bad counts, drop rows
  that are not objects.
- On damage, `loadState` first stores the exact old text under `cards-tracker-v1-damaged-<Date.now()>`. If that
  fails, or the read throws, `canSave` is false.
- `CardGames.jsx` uses these and saves only when `canSave` is true. It still does not save before loading.

## Out

The layout, the score keeper, a restore screen.

## Tests

`cardsStorage.test.js` with a fake storage: nothing stored; a good record round-trips and makes no copy; each
kind of damage makes one exact copy and returns a usable state; a failing copy gives `canSave: false`;
`addWin` for a new and an existing row does not change its input.

## Done when

- `npm run build` and `npm test` pass; `npx prettier --check` passes on the files you touched.
- This file is moved to `Specs/done/`.
