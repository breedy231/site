# 76: Heads Up: a quit "Now Trending" round still counts its words as seen

Surface: React island `/headsup`.

## Goal

Words already shown do not come straight back after "Quit Round".

## True today (read)

`recordSeenWords` runs only in the `phase === "finished"` effect in `HeadsUpGame.jsx`. `quitRound` dispatches `BACK`
without it, so the next trending round can deal the same words.

## In

- `headsup/roundLogic.js`: pure `seenWords({ results, currentWord })`: every result word, plus `currentWord` if not
  empty.
- `HeadsUpGame.jsx`: the finished effect uses it, and `quitRound` records it before `BACK` when
  `deck.id === "trending"` and the phase is `playing`. Read from `stateRef.current`.
- Other decks record nothing. A quit still saves no best score.

## Out

`trendingSeen.js`, the storage key and its shape, built-in and custom decks.

## Tests

`roundLogic.test.js`: results plus current word; no current word; no results.

## Done when

- `npm run build` and `npm test` pass; `npx prettier --check` passes on the files you touched.
- This file is moved to `Specs/done/`.
