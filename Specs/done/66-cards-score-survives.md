# 66: Cards: keep the running score

Needs spec 65. If `cards/cardsStorage.js` has no `createStore`, skip this spec.

## Goal

A score in progress survives a look at the leaderboard, another game, or a reloaded page.

## True today (read, `src/components/CardGames.jsx`)

`scores` and `declared` live in `Scorekeeper`, and `scoring` in `GameDetail`. The library is rendered only
when `tab === "library"`, and a game's detail only while it is open. So switching tab, opening another game
or a reload (phones drop background tabs) loses the score.

## In

- A second `createStore` (spec 65) in `CardGames`, with the new key `cards-score-v1`:
  `{ "<gameId>": { a, b, declared } }`. `a` and `b` are whole numbers (may be negative), `declared` is `"a"`,
  `"b"` or `null`. Never touch `cards-tracker-v1` from it.
- In `cards/cardsStorage.js`, pure: `cleanScores(text)` returns `{ state, damaged }` (bad entries are dropped
  and count as damage; the store then keeps a copy), `bumpScore(scores, gameId, player, delta)`,
  `declareWinner(scores, gameId, player)` and `clearScore(scores, gameId)`. A missing entry counts as 0, 0,
  `null`. An entry that ends at 0, 0, `null` is removed, so an untouched keeper stores nothing.
- `Scorekeeper` shows the game's entry from that store instead of its own state. Each tap is one `change` with
  the functions above. A tap adds to what is stored now, so another tab's score, of this or another game, is
  never replaced by an old number.
- `GameDetail` starts with the score keeper open when the game has an entry. After that, open or closed is its
  own state, as today (a score back at 0, 0 does not close it).
- "Cancel" clears that game's entry. Recording a win clears it only when the win's `change` returned
  `saved: true`: on a full phone the score stays, so it can be recorded again after a reload.
- `single-winner` games have no score, store nothing, and ignore an entry.

## Out

Reopening the game or tab automatically, the layout, score history, "Reset leaderboard" (it leaves scores).

## Tests

`cardsStorage.test.js`: two games keep separate scores; clear removes only one; invalid JSON and bad entries
are damaged and good entries stay; back to 0, 0, `null` removes the entry; no function changes its input; two
stores on one fake storage both add to the same game and to different games; when writes fail, taps still add
up in `getState()`; `cards-tracker-v1` is never written.

## Done when

- `npm run build` and `npm test` pass; `npx prettier --check` passes on the files you touched.
- This file is moved to `Specs/done/`.
