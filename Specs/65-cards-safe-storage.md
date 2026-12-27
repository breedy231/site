# 65: Cards: never save over a leaderboard that was not read

## Goal

The `/cards` leaderboard cannot be wiped by damaged storage or by a second open tab, and damaged rows cannot
blank the page. Give the storage code its first tests.

## True today (read, `src/components/CardGames.jsx`)

- `loadState` returns the defaults when the stored text is not JSON, and the persist effect then saves the
  defaults over it on the same visit.
- The persist effect always writes the whole state this tab holds. A tab left open since yesterday erases the
  wins recorded in another tab as soon as anything changes in it.
- A `leaderboard` that is a list passes the `typeof` check; wins added to it are lost by `JSON.stringify`.
- A row that is `null` makes `Leaderboard` throw on `row.a`.

## In

New `src/components/cards/cardsStorage.js`. Same key, `cards-tracker-v1`, same shape. No function throws.

- `DEFAULT_STATE` and pure `addWin(leaderboard, gameId, winnerKey)` (from `recordWin`; a missing count is 0).
- Pure `cleanCards(text)` returns `{ state, damaged }`. Missing or empty text gives the defaults, not damaged.
  Damaged means: not JSON; not a plain object; `players` or `leaderboard` present but not a plain object; a
  name present but not a string; a row that is not a plain object; `a`, `b` or `played` present but not a whole
  number of 0 or more. Missing parts are not damage. Keep what is good: names (an empty name gives the default,
  as today) and rows, also for unknown game ids. Turn number strings such as `"3"` into numbers, use 0 for
  other bad counts, drop rows that are not objects.
- `createStore(getStorage, key, clean)` returns `{ getState, change }`. Spec 66 uses it for a second key.
  `getStorage` is a function (`() => localStorage`), called inside the `try`: reading `localStorage` can throw.
  - Creating it reads and cleans the stored text. It writes nothing.
  - `change(fn)`, where `fn` is a pure `state => state`: add `fn` to the list of unsaved changes, read the
    stored text **again**, clean it, apply all unsaved changes in order, and write the result. After a good
    write, empty the list. Returns `{ state, saved }`.
  - If the text just read was damaged, first store that exact text under `<key>-damaged-<Date.now()>` (raise
    the number until the key is free). If the copy cannot be stored, do not write.
  - If the write fails after a new copy was stored, remove that copy: the original is still in place.
  - If the read throws, do not write: apply `fn` to the current state.
  - When not saved, the new state still shows, and the list goes out with the next `change`.

`CardGames.jsx`: one store for the component's life. Remove the persist effect and `hydrated`. Names, wins and
the reset each call `change` once from the event handler (never inside a `setState` updater, which React may
run twice) and put the returned state in React state. A name change sets only that name.

## Out

The layout, the score keeper, a restore screen, refreshing a tab when another one saves (it catches up on its
next change).

## Tests

`cardsStorage.test.js` with a fake storage:

- Nothing stored; a good record round-trips and makes no copy; each kind of damage gives a usable state.
- Creating a store writes nothing, also with damaged text. The first change then makes one exact copy, the
  second change makes none.
- Two stores on one storage: a win in each gives both wins; a name change in the older one keeps the wins.
- A failing copy leaves the main key unchanged. A failing main write leaves it unchanged and leaves no copy;
  when writes work again, the next change saves both changes.
- `getStorage` that throws, and `getItem` that throws: no throw, nothing written.
- `addWin` for a new and an existing row does not change its input.

## Done when

- `npm run build` and `npm test` pass; `npx prettier --check` passes on the files you touched.
- This file is moved to `Specs/done/`.
