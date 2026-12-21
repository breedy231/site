# 37: Tests for the Heads Up "seen words" store and the tracker-key helper

## Goal

Two small browser-storage modules have no tests and must never throw on a
public page:

- `src/components/headsup/trendingSeen.js` (`loadSeenWords`,
  `recordSeenWords`, `clearSeenWords`): stored as `{ word: timestamp }` under
  `headsupTrendingSeen`, entries older than 30 days dropped on load.
- `src/components/trackerKey.js` (`readTrackerKey`, `saveTrackerKey`): the
  owner's passphrase in `localStorage` key `tracker-key`, header name
  `X-Tracker-Key`.

Both read saved user data, so a regression would hide behind a swallowed
exception. Pin the current behaviour with tests.

Surface: pure modules, vitest default node env (no DOM). Use
`vi.stubGlobal("localStorage", fake)` for the first (it uses the bare global)
and `vi.stubGlobal("window", { localStorage: fake })` for the second (it uses
`window.localStorage`); `vi.unstubAllGlobals()` in `afterEach`. The fake is a
small Map-backed object with `getItem`, `setItem`, `removeItem` (see
`src/components/headsup/customDecks.test.js` for the pattern). Use
`vi.useFakeTimers()` + `vi.setSystemTime(new Date("2026-12-20T12:00:00Z"))`
for the age rows, `vi.useRealTimers()` in `afterEach`.

## Scope

In:

- New `src/components/headsup/trendingSeen.test.js`. Rows: empty storage,
  invalid JSON, `null`/`"x"`/`5` JSON all give `{}`; a `getItem` that throws
  gives `{}`; entries 29 days old are kept and 31 days old are dropped; a
  non-number timestamp (`"yesterday"`, `null`) is dropped; `recordSeenWords`
  writes each non-empty word with the current time and keeps still-fresh
  earlier words; falsy and empty-string words are skipped; `[]`/`undefined`
  writes nothing (`setItem` not called); `setItem` throwing does not throw;
  `clearSeenWords` removes the key and does not throw when `removeItem`
  throws.
- New `src/components/trackerKey.test.js`. Rows: constants
  `TRACKER_KEY_STORAGE === "tracker-key"` and
  `TRACKER_KEY_HEADER === "X-Tracker-Key"` (other pages depend on them);
  `readTrackerKey` returns `""` when empty, when `getItem` throws, and the
  stored value otherwise; `saveTrackerKey("  abc  ")` stores and returns
  `"abc"`; `saveTrackerKey("   ")` / `""` / `null` / `undefined` removes the
  key and returns `""`; a throwing `setItem` still returns the trimmed value.
- Do not edit the two modules unless a row exposes a crash on a plausible
  input; then make the smallest fix and say so in the commit message.

Out: the picker UI, the soundtrack page, any other storage key.

## Done when

- `npm run build` and `npm test` pass; `npx prettier --check` passes on the
  files you touched.
