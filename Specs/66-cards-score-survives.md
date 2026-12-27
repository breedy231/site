# 66: Cards: keep the running score

Needs spec 65.

## Goal

A score in progress survives a look at the leaderboard, another game, or a reloaded page.

## True today (read, `src/components/CardGames.jsx`)

`scores` and `declared` live in `Scorekeeper`, and `scoring` in `GameDetail`. The library is rendered only
when `tab === "library"`, and a game's detail only while it is open. So switching tab, opening another game
or a reload (phones drop background tabs) loses the score.

## In

- In `cards/cardsStorage.js`: `loadScore(storage, gameId)`, `saveScore(storage, gameId, { a, b, declared })`
  and `clearScore(storage, gameId)`, all in one new key `cards-score-v1`: `{ "<gameId>": { a, b, declared } }`.
  They never throw. A damaged value or entry reads as `null`. `a` and `b` are whole numbers (may be negative),
  `declared` is `"a"`, `"b"` or `null`. Never touch `cards-tracker-v1`.
- `GameDetail` starts with the score keeper open when an entry exists, and `Scorekeeper` starts from it and
  saves each change. "Cancel" and recording a win clear that game's entry.
- An untouched keeper (0, 0, nothing declared) stores nothing.
- `single-winner` games have no score and store nothing.

## Out

Reopening the game or tab automatically, the layout, score history.

## Tests

`cardsStorage.test.js`: save and load two games separately; clear removes only one; invalid JSON and bad
entries read as `null`; a throwing storage does not throw; 0/0/null leaves no entry.

## Done when

- `npm run build` and `npm test` pass; `npx prettier --check` passes on the files you touched.
- This file is moved to `Specs/done/`.
