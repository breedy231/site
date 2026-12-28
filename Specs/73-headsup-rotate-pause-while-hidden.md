# 73: Heads Up: a round paused by rotating must not restart while you are away

Surface: React island `/headsup`.

## Goal

If the page is hidden while the round is paused for portrait, the round stays paused until you tap Resume.

## True today (run offline)

`shouldPauseForHidden` is false for any paused round, so the reason stays `"rotate"`. Lock the phone while it is
upright, and turning it (in a pocket, or on unlock) resumes the clock through the rotation effect in
`HeadsUpGame.jsx`, possibly while nobody is looking. Run against `roundLogic.js`: a rotate-paused round with the
page hidden gives `false`, and `PAUSE` with reason `hidden` leaves `"rotate"`.

## In

- `headsup/roundLogic.js`: `shouldPauseForHidden` is also true for a playing round paused with reason `"rotate"`.
  In the reducer, `PAUSE` on an already paused round does one thing only: reason `hidden` turns a `rotate` pause
  into a `hidden` one. A new action `AWAIT_LANDSCAPE` turns a `hidden` pause into a `rotate` one and does nothing
  otherwise. A `"user"` pause never changes.
- Do not let `PAUSE` turn `hidden` into `rotate`. When the countdown ends while the page is hidden and upright,
  the hidden effect and then the rotation effect run in the same commit; the second still sees an unpaused
  `stateRef` and dispatches `PAUSE` `rotate`, which must be ignored.
- `HeadsUpGame.jsx` `togglePause`: if the round is paused for `hidden` and the screen is still portrait
  (`window.matchMedia("(orientation: portrait)").matches`), dispatch `AWAIT_LANDSCAPE` instead of
  resuming, so the "Rotate your phone" overlay shows and turning the phone resumes as usual.
  `timer.pause()` is already a no-op on a paused timer.
- `PlayScreen.jsx`: when `pauseReason === "hidden"`, a short line under "Paused": "You left the page."
- In `NIGHT_TODOS.md`, remove the `rotation effect, "Landscape gate"` line and the `PlayScreen.jsx:98` line.

## Out

A `pagehide` listener, auto-resume after hidden, the countdown, tilt handling.

## Tests

`roundLogic.test.js`: the two reason changes; `PAUSE` `rotate` on a hidden pause changes nothing; `user`
unchanged; `shouldPauseForHidden` true for rotate-paused and still false for user-paused and hidden-paused. Update
the existing case "a hidden PAUSE does not override a rotate pause" (it now does). The other existing cases stay.

## Done when

- `npm run build` and `npm test` pass; `npx prettier --check` passes on the files you touched.
- This file is moved to `Specs/done/`.
