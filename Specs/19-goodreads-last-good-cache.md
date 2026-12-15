# 19: Goodreads: keep the last good answer and serve it when Goodreads fails

## Goal

The Reading card on `/now` shows "Reading updates temporarily unavailable"
whenever `netlify/functions/goodreads.js` answers non-2xx (`NowPage.jsx` turns
any non-OK answer into that text). Steam already handles this with a Blobs
cache and `stale: true` (see `steam.js`). Do the same here: after a good
fetch, save the result; if a later fetch fails, answer the saved result
instead of an error.

The actual cause of the production failure is not known and can only be
found from the live function log: see `Specs/draft-goodreads-prod-failure.md`.
This spec is the resilience part and is worth doing either way.

Surface: Netlify function (`goodreads.js`) plus a pure helper in
`netlify/functions/lib/`. Prove it offline with vitest, a stubbed `fetch` and
a mocked `@netlify/blobs` (copy the `vi.mock("@netlify/blobs", ...)` setup from
`netlify/functions/lib/steam.test.js`).

## Scope

In:

- Store: `getStore({ name: "game-tracker", consistency: "strong" })` is what
  other functions use, but this data is unrelated: use a new store name
  `now-cache`, key `goodreads`. Value: `{ ...response, fetchedAt: <ms> }`.
- On success: respond as today (200, same body, no new fields), then
  `await store.setJSON("goodreads", ...)` inside its own try/catch. A failed
  save only does `console.error` and never changes the response.
- On failure (any error in the existing `try`): read the saved value inside
  its own try/catch. If there is one, answer 200 with its body plus
  `stale: true` and `Cache-Control: no-store`, and `console.error` the
  original error as today. If there is none (or the read throws), answer
  exactly what the handler answers today (502 for `UpstreamError`, else 500).
- Do not serve a saved value older than 30 days: treat it as none.
- Put the "is this saved value usable and fresh" check in
  `lib/goodreads.js` as a pure exported `usableCache(saved, now)` returning
  the response body (without `fetchedAt`) or `null`. Unit-test it.
- The client needs no change: it reads `currentlyReading` and `recentlyRead`
  and ignores other fields. Do not edit `NowPage.jsx`.
- A missing or unreadable store (no Blobs context) must not crash the
  success path.

Out:

- Fixing the root cause, changing `parseShelf`, the user id, the shelf URLs,
  retries or timeouts, `lastfm.js` / `history.js`.

## Tests (add to `netlify/functions/lib/goodreads.test.js`; function tests
must live in `netlify/functions/lib/`, a `*.test.js` at the top level of
`netlify/functions` would be bundled as a function and break the build)

| situation                                                  | wanted                                                          |
| ---------------------------------------------------------- | --------------------------------------------------------------- |
| both shelves OK                                            | 200 as today; `setJSON` called once with key `goodreads`        |
| both OK but `setJSON` rejects                              | still 200 same body                                             |
| shelf answers 500, saved value 2 days old                  | 200, saved body, `stale: true`, `no-store`; error logged        |
| shelf answers 500, no saved value                          | 502 as today                                                    |
| shelf answers 500, `get` rejects                           | 502 as today                                                    |
| fetch rejects, saved value present                         | 200 stale                                                       |
| saved value 31 days old                                    | treated as none                                                 |
| saved value malformed (`null`, `{}`, missing `recentlyRead`) | treated as none (`usableCache` returns null)                  |
| POST                                                       | 405, store untouched                                            |

The existing handler tests in that file call the handler without mocking
Blobs: add the `vi.mock` at the top and make the default `get` resolve `null`
so they keep passing unchanged.

## Done when

- `npm run build` and `npm test` pass; `npx prettier --check` passes on the
  files you touched.
