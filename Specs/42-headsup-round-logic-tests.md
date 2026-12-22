# 42: Heads Up: move the round reducer and best-score rule into a tested module

## Goal

The rules of a Heads Up round live inside `src/components/headsup/HeadsUpGame.jsx`
and have no tests: the `reducer` (phases, scoring, pause, time up) and the
per-deck best-score rule in the `phase === "finished"` effect. A mistake there
(a card scored twice, the last card lost, a pause that never resumes) breaks
the game on a phone and the morning review cannot catch it. Move the logic
into a plain `.js` module with no behaviour change, and pin it with tests.

Surface: React island code under `src/components/headsup/`. Pure refactor plus
tests; no visible change.

## Scope

In:

- Read `HeadsUpGame.jsx` first: `initialState`, `reducer` (actions
  `SELECT_DECK`, `BACK`, `START_COUNTDOWN`, `COUNTDOWN_DONE`, `MARK`, `PAUSE`,
  `RESUME`, `TIME_UP`, `PLAY_AGAIN`) and the "Track the per-deck best score"
  effect.
- Create `src/components/headsup/roundLogic.js` exporting `initialState`,
  `reducer` (moved as is, same action names and state shape), and two new
  pure helpers taken from the effect:
  - `roundScore(results)`: correct count minus passed count.
  - `bestUpdate(previous, score)`: returns `{ best, isNewBest, shouldSave }`
    where `shouldSave` is `previous == null || score > previous`, `best` is
    `score` when saving else `previous`, and `isNewBest` is
    `previous != null && score > previous`. Same results as the current code
    for every input, including `previous === null`.
- `HeadsUpGame.jsx` imports these and uses them. The localStorage read and
  write, `parseInt`/`NaN` handling and `recordSeenWords` call stay in the
  component. `shuffle` stays where it is. Do not change any other behaviour,
  markup or timing.
- Tests in `src/components/headsup/roundLogic.test.js` (default node
  environment, no DOM). Rows:
  - `SELECT_DECK` gives phase `ready` with the deck and a clean state;
    `BACK` returns `initialState`.
  - `START_COUNTDOWN` with words `["a","b","c"]` gives `currentWord "a"`,
    `remaining ["b","c"]`, empty results, phase `countdown`.
  - `COUNTDOWN_DONE` moves `countdown` to `playing` and does nothing in any
    other phase.
  - `MARK` outside `playing`, or while paused, returns the same state object.
  - `MARK` while playing records `{ word, correct }` and advances; marking
    the last card records it, sets `currentWord ""` and phase `finished`
    (the last card is always scored).
  - `PAUSE` only works while playing and not already paused; it stores the
    reason (default `"user"`); `RESUME` clears paused and reason.
  - `TIME_UP` finishes only from `playing` and clears the pause flags;
    from other phases returns the same state.
  - `PLAY_AGAIN` returns to `ready`, keeps the deck, clears words, results
    and pause flags.
  - An unknown action returns the same state.
  - `roundScore`: `[]` is 0; 3 correct 2 passed is 1; all passed is negative.
  - `bestUpdate`: `(null, -2)` saves with `isNewBest false`; `(5, 7)` saves
    with `isNewBest true`; `(5, 5)` and `(5, 3)` keep 5, `shouldSave false`,
    `isNewBest false`.
    These pass before and after the move (a pure refactor); the proof that the
    move is clean is the build plus the same results from the old inline code,
    which you can check by reading it side by side.

Out: the tilt, timer, sound and fullscreen hooks, `CategoryPicker`, the UI.
Do not edit `useTiltControls.js`.

## Done when

- `npm run build` and `npm test` pass; `npx prettier --check` passes on the
  files you touched.
- `HeadsUpGame.jsx` no longer defines `reducer` or `initialState`.
