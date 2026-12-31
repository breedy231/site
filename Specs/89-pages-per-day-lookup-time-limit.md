# 89: Pages per day: a book search that never answers gives up

Surface: `searchBooks` in `public/pages-per-day/index.html`. Do after specs 87 and 88 (same file).

## True today (read)

The Open Library `fetch` has no time limit. A stalled request leaves "Searching…" and a disabled button, so no
new search can start until a reload.

## In

- Pass `{ signal: AbortSignal.timeout(10000) }` to that `fetch` (no signal if `AbortSignal.timeout` is not a
  function). The limit also covers reading the body. An abort goes through the existing `catch`, so it returns
  `null` and shows the existing "Couldn't search" text.

## Out

The soundtrack script's requests, any change to the dropdown rules or the saved book.

## Tests

`netlify/functions/lib/pages-per-day.test.js`: stub `AbortSignal.timeout` to return a controller's signal and a
fake `fetch` that rejects when it aborts; assert 10000 ms, the failure text and a usable button. Also a `json()`
that rejects on abort.

## Done when

- `npm run build` and `npm test` pass; `npx prettier --check` passes on the files you touched.
- This file is moved to `Specs/done/`.
