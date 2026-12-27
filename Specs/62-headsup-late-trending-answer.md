# 62: Heads Up: a slow "Now Trending" answer must not take over the screen

## Goal

Tap "Now Trending", get bored and pick another deck: when the answer arrives it replaces that deck, even in
the middle of a round.

## True today (read)

`headsup/CategoryPicker.jsx` `handleTrendingSelect` awaits the fetch and then calls `onSelect`. Nothing
cancels it when the picker unmounts. `onSelect` dispatches `SELECT_DECK` in `HeadsUpGame.jsx`, and
`roundLogic.js` answers that with `initialState` plus the new deck, in any phase. The same answer also
throws away a half-typed deck (the create form is inside the picker) or an open import prompt. The fetch has
no time limit, so the button can say "Loading…" for a long time.

## In

- New `src/components/headsup/trendingRequest.js`: `createTrendingRequest({ fetchFn })` returning
  `{ run(), cancel() }`. `run()` resolves to the word list, rejects on a failed or empty answer or after
  15 s (abort the fetch), and resolves `null` if `cancel()` was called first, whatever the fetch does. A later
  `run()` works again. Accept the answer the same way the handler does today.
- `CategoryPicker.jsx` uses it. It cancels on unmount, when the create form opens, and when an import prompt
  opens. A cancel also clears the loading label. A `null` result does nothing: no `onSelect`, and no
  `clearSeenWords`.

## Out

The seen-words rule, the server function, button texts.

## Tests

`trendingRequest.test.js` with a fake `fetch` and fake timers: good answer; HTTP error; empty list; cancel
before the answer gives `null`; cancel before a failure gives `null`; no answer in 15 s rejects and aborts;
`run()` after `cancel()` works. Each test leaves no pending timer.

## Done when

- `npm run build` and `npm test` pass; `npx prettier --check` passes on the files you touched.
- This file is moved to `Specs/done/`.
