# 47: Game tracker: move load and save out of the React hook, and pin them

Project A, step 3 of 8.

## Goal

The code that decides what is saved, and when, sits inside
`src/components/games/useProgress.js`. It has no tests, because the repo has no
DOM test tools. Move it to a plain module so specs 48 to 52 can change it safely.
No behaviour change here.

## In

- New `src/components/games/progressSync.js` exporting `EMPTY_STATE`,
  `normalize`, and `createProgressSync(options)`:
  - options: `url`, `fetchFn` (default `(...args) => fetch(...args)`), `getKey()`,
    `onState(state)`, `onStatus(status, error)`, `onKeyRejected()`.
  - returns `load()`, `update(fn)`, `flush()`, `verifyKey()`, `getState()`,
    `stop()` (after it, a late load answer is ignored; a pending save still runs,
    as today).
- `useProgress.js` keeps the localStorage key handling, React state, and the
  `pagehide`/`visibilitychange` listeners, and calls the module. It returns the
  same fields. `GameTracker.jsx` does not change. Keep exporting `EMPTY_STATE`
  from the hook file. Create the sync object once per mount.
- Keep: 300 ms debounce; `keepalive: true` on a flush; no write without a key or
  before the load landed; a 401 clears the key and says "Write key rejected.
  Unlock again."; the error texts; `setKey` writes the current state to test the
  key, but only after the load.

## Tests

`progressSync.test.js`, default node environment, `vi.useFakeTimers()`, fake
`fetchFn` whose replies you can delay or reject. Pin:

- load gives the normalized record and status `idle`; missing fields are filled;
  a failed load gives status `error` with "Could not load progress: ...".
- `update` before the load, or without a key, sends nothing.
- three quick updates send one PUT with the final state, the key header and
  `Content-Type`.
- `flush` sends a waiting save at once with `keepalive`, and nothing when clean.
- 401, 500 and a network error each give today's status and text.
- `verifyKey` after the load sends the state; before the load sends nothing.

Then four known faults, as `it.fails` with the behaviour we want. I ran each one
against the current hook:

1. The first PUT takes 5 s and the second 50 ms: the server ends with the FIRST
   state (`margit` only, `godrick` lost) while the page says saved. Wanted: both.
   Fixed in 48.
2. A PUT fails once: no second attempt, not even on page hide. Wanted: sent
   again. Fixed in 48.
3. Loaded with `margit`; another device then saves `margit`, `godrick`, `rennala`;
   one tick of `radahn` here leaves `margit`, `radahn`. Wanted: all four. Fixed
   in 51.
4. The same with `verifyKey()` instead of a tick: `godrick` is lost. Fixed in 51.

## Out

Any behaviour change, any markup, the server.

## Done when

- `npm run build` and `npm test` pass; `npx prettier --check` passes on the
  files you touched.
- `useProgress.js` has no `fetch` call and no save timer.
