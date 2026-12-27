# 67: Cards: undo a win recorded by mistake

Needs spec 65 (skip this if `cards/cardsStorage.js` has no `createStore`). Goes after 66.

## Goal

One wrong tap can be taken back without resetting the whole leaderboard.

## True today (read, `src/components/CardGames.jsx`)

In `single-winner` games, one tap on "<name> won" records the win. The only way to change the board is
"Reset leaderboard", which clears everything.

## In

- `cards/cardsStorage.js`: pure `undoWin(leaderboard, gameId, winnerKey)`: take 1 from that player and from
  `played` (never below 0). Remove the row only when `a`, `b` and `played` are all 0: a repaired row can have
  wins and `played: 0`. If the row is missing or that player has 0, return the input unchanged. Never changes
  its input.
- Undo goes through the store's `change` (spec 65), so it takes one win from what is stored now, not from an
  old copy of the board.
- `CardGames.jsx` remembers the last recorded `{ gameId, winnerKey }` in component state only (not saved).
  The Leaderboard tab then shows a button "Undo last win (<game name>, <player name>)", in the style of the
  other small buttons, with dark mode. Using it, or a reset that was confirmed, removes the button.

## Out

History of older wins, saving the undo across a reload, a confirm dialog, bringing back the running
score of the game (spec 66 cleared it).

## Tests

`cardsStorage.test.js`: add then undo gives the start state for a new and an existing row; missing row and
zero count leave it unchanged; other rows are untouched; `{ a: 3, b: 2, played: 0 }` plus one win and one undo
keeps 3 and 2. A win added by a second store on the same fake storage survives the undo.

## Done when

- `npm run build` and `npm test` pass; `npx prettier --check` passes on the files you touched.
- This file is moved to `Specs/done/`.
