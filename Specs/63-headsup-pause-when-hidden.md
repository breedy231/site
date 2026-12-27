# 63: Heads Up: pause the round when the page is hidden

## Goal

A call, a locked phone or a switch to another app must not use up the round.

## True today (read)

`hooks/useRoundTimer.js` counts from the clock (`endAtRef`), and `HeadsUpGame.jsx` pauses only for the user
or for portrait. There is no `visibilitychange` handling for the round, so it runs out while hidden.

## In

- `headsup/roundLogic.js`: pure `shouldPauseForHidden({ phase, paused }, hidden)`: true only when hidden,
  `phase === "playing"` and not paused.
- `HeadsUpGame.jsx`: one function `pauseIfHidden` that asks `shouldPauseForHidden(stateRef.current,
document.visibilityState === "hidden")` and, if true, calls `timerRef.current.pause()` and dispatches
  `{ type: "PAUSE", reason: "hidden" }`.
- Call it directly inside a `visibilitychange` listener (removed on unmount). Do not go through React state
  and an effect: a phone can freeze the page before the effect runs, and the timer then ends the round on
  return.
- Also call it from an effect on `[phase]`, declared after the effect that starts the timer. This covers a
  countdown that ends while hidden.
- Add `"hidden"` to the `pauseReason` comment in `roundLogic.js`.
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
