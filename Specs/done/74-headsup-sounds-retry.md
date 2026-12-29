# 74: Heads Up: sounds that failed to load are tried again

Surface: `src/components/headsup/sounds.js`.

## Goal

A bad signal at the first Start does not leave the game silent until a reload.

## True today (run offline)

`load()` keeps `loadPromise` for the life of the page even when every file failed. With a fake `fetch` that fails
once, then works: after the second `load()`, `getAudioDebug().buffersLoaded` is still 0 and `fetch` ran 5 times in
total.

## In

- `load()` fetches only the files that have no buffer. While a load is running, further calls get the same
  promise. When it ends with any file missing, clear `loadPromise` so the next call (the next Start) tries again.
- A reply with `ok === false` is a failure; do not decode it.
- It still never rejects, and `play` of a missing sound stays silent.

## Out

Timers or retries without a Start, the sound files, `unlock()`, mute.

## Tests

New `headsup/sounds.test.js` in the node environment: stub `window.AudioContext`, `document`, `localStorage` and
`fetch` with `vi.stubGlobal`, and import the module fresh per test (`vi.resetModules`). Cases: all fail then work
gives 5 buffers on the second call; one file fails, so the second call fetches only that one; a 404 is not decoded;
two calls during one load fetch each file once; nothing is fetched again once all 5 are loaded.

## Done when

- `npm run build` and `npm test` pass; `npx prettier --check` passes on the files you touched.
- This file is moved to `Specs/done/`.
