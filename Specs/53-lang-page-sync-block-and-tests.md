# 53: Spanish tracker: put load and save in one tested block

Project B (Spanish tracker saves), step 1 of 4. See `Specs/README.md`.

## Goal

`public/lang/index.html` is used daily, and its save code has no tests. Pull that
code into one block that a test can run. No behaviour change.

## In

- In the page's inline script, between `// sync:begin` and `// sync:end` markers,
  a function `createLangSync(options)` with everything from `loadLocal`,
  `saveLocal`, `pushRemote` and the fetch part of `start()`. Keep it in the page:
  a separate file would be one more request that can fail and leave a blank page.
  The `ppd:begin` block in `public/pages-per-day/index.html` and
  `netlify/functions/lib/pages-per-day.test.js` show the pattern.
  - options: `fetchFn`, `storage`, `onState(state)`.
  - returns `start()`, `getState()`, `setMark(id, on)`, `setStart(value)`,
    `clearMarks()`.
  - No DOM access inside the block. Use `setTimeout`/`clearTimeout` directly.
  - `storage` may be `null`; the page reads `localStorage` inside a `try`.
- The page's click, date and reset handlers call these. `applyState`,
  `updateProgress` and `renderDates` stay outside and read `getState()`.
- Keep the storage key `spanish-plan-v1`, the URL, the 500 ms wait, the default
  start `2026-11-02`, the `{ checked, start }` shape, and the confirm on reset.
- Match the surrounding style (`var`, `function`). `public` is in
  `.prettierignore`; do not reformat the file.

## Tests

`netlify/functions/lib/lang-sync.test.js`: slice between the markers, build with
`new Function(code + "; return createLangSync")()`, fake timers, fake `fetchFn`.
Pin what happens today:

- start shows the phone copy first, then the server copy; damaged JSON on the phone
  is ignored; a throwing storage is ignored.
- three marks inside 500 ms send one POST with all three; un-marking removes the key.
- a failed GET keeps the phone copy.
- "today, see draft-lang-offline-marks": a mark whose POST failed is gone after a new
  `start()` that reads the server. This one is a plain `it`. The last
  step (`56-lang-page-unsent-marks-survive.md`) changes the rule; do not change it before that.

Known faults as `it.fails`, with the behaviour we want. I ran each on the current
page script:

1. First POST slow (5 s), second fast: the server keeps only the first mark. (54)
2. Server has `w1a-d0`, the phone copy is empty, the GET takes 2 s, and `w1a-d1` is
   marked meanwhile: the POST sends only `w1a-d1`, so `w1a-d0` is erased on the
   server. The screen then shows only `w1a-d0`. Wanted: both, in both places. (55)
3. The same with a GET of 800 ms and the mark 400 ms after the page opened: the new
   mark is lost everywhere. (55)

## Out

The archived `public/lang/honeymoon/index.html`, texts, looks, the server.

## Done when

- `npm run build` and `npm test` pass; `npx prettier --check` passes on the
  files you touched.
- The page has no `/api/progress` call outside the block.
