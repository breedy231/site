# 63: Heads Up: pause the round when the page is hidden

## Goal

A call, a locked phone or a switch to another app must not use up the round.

## True today (read)

`hooks/useRoundTimer.js` counts from the clock (`endAtRef`), and `HeadsUpGame.jsx` pauses only for the user
or for portrait. There is no `visibilitychange` handling for the round, so it runs out while hidden.

## In

- `headsup/roundLogic.js`: pure `shouldPauseForHidden({ phase, paused }, hidden)`: true only when hidden,
  `phase === "playing"` and not paused.
- `HeadsUpGame.jsx`: keep an `isHidden` flag from `document.visibilityState`, set on `visibilitychange`
  (remove the listener on unmount). An effect on `[isHidden, phase]`, declared after the effect that starts
  the timer, pauses the timer and dispatches `{ type: "PAUSE", reason: "hidden" }` when the function says so.
  Depending on `phase` covers a countdown that ends while hidden.
- Coming back does not resume. The existing "Paused" screen with "Resume" shows (`PlayScreen.jsx` already
  shows it for any reason other than `rotate`).

## Out

The countdown itself, the portrait pause, sounds, the wake lock.

## Edge cases

Already paused by the user or by rotation: nothing changes, and rotation still resumes its own pause only.

## Tests

`roundLogic.test.js`: each phase, paused and not, hidden and not. `PAUSE` with reason `hidden` sets it, and
`RESUME` clears it.

## Done when

- `npm run build` and `npm test` pass; `npx prettier --check` passes on the files you touched.
- This file is moved to `Specs/done/`.
