# 67: Cards: undo a win recorded by mistake

Needs spec 65. Goes after 66.

## Goal

One wrong tap can be taken back without resetting the whole leaderboard.

## True today (read, `src/components/CardGames.jsx`)

In `single-winner` games, one tap on "<name> won" records the win. The only way to change the board is
"Reset leaderboard", which clears everything.

## In

- `cards/cardsStorage.js`: pure `undoWin(leaderboard, gameId, winnerKey)`: take 1 from that player and from
  `played`. Remove the row when `played` reaches 0. If the row is missing or that player has 0, return the
  input unchanged. Never changes its input.
- `CardGames.jsx` remembers the last recorded `{ gameId, winnerKey }` in component state only (not saved).
  The Leaderboard tab then shows a button "Undo last win (<game name>, <player name>)", in the style of the
  other small buttons, with dark mode. Using it or resetting the board removes the button.

## Out

History of older wins, saving the undo across a reload, a confirm dialog.

## Tests

`cardsStorage.test.js`: add then undo gives the start state for a new and an existing row; missing row and
zero count leave it unchanged; other rows are untouched.

## Done when

- `npm run build` and `npm test` pass; `npx prettier --check` passes on the files you touched.
- This file is moved to `Specs/done/`.
