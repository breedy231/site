# 83: Cards: "Cancel" asks before it throws a score away

Surface: React island `src/components/CardGames.jsx` and `src/components/cards/cardsStorage.js`.

## Goal

A slip on "Cancel", right under "Record win to leaderboard", must not lose a whole game.

## True today (read)

`Scorekeeper` calls `onCancel`; `GameDetail` calls `onCancelScore(game.id)` and `setScoring(false)`; the root
runs `changeScores(prev => clearScore(prev, id))`. One tap deletes the stored entry (`cards-score-v1`) with no
question. It clears what is stored now, which may be a score another tab added.

## In

Decided 2026-12-28: ask first.

- `createStore` gets `peek()`: the stored text read again, cleaned, with unsaved changes applied on top. It
  writes nothing (no damaged copy either) and never throws; if storage cannot be read it returns `getState()`.
- Pure `mayClearScore(scores, gameId, confirmFn)` in `cardsStorage.js`: true without calling `confirmFn` when
  `scores` has no entry for `gameId`; otherwise the result of `confirmFn("Clear this score?")`.
- The root asks only for games with a running score (`hasScore`). There is an entry to lose if either the tab's
  `scores` or `peek()` has one. A declared winner at 0 to 0 counts as an entry.
- When the answer is no, nothing is written and the scorekeeper stays open. `onCancelScore` returns false so
  `GameDetail` does not call `setScoring(false)`.
- `window.confirm`, as `clearBoard` uses.
- `single-winner` games have no score: "Cancel" closes at once, as now.

## What is never lost

Only the entry for this one game in `cards-score-v1` is removed, and only after a yes (or when there was none).
Other games' scores, the leaderboard and player names (`cards-tracker-v1`) and damaged-text copies are not
touched.

## Out

The button label, "Record win", "Undo", the "Start scoring this game" label, layout.

## Tests

`src/components/cards/cardsStorage.test.js`: no entry gives true and no question; an entry with points, and a
declared winner at 0 to 0, each ask; a no gives false; `peek()` sees an entry another store instance wrote,
calls no `setItem` (also with damaged text), and returns the held state when `getItem` throws. There is no DOM
in tests: keep the component change to the wiring above.

## Done when

- `npm run build`, `npm run typecheck` and `npm test` pass; `npx prettier --check` passes on the files you touched.
- This file is moved to `Specs/done/`.
