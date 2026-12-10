# 09: Trending deck: error instead of a thin deck cached for 6 hours

## Goal

Spec 01 stopped the CDN caching an empty deck. A nearly empty deck still gets
the full 6-hour `s-maxage`: if 13 of the 14 Wikipedia days fail,
`/.netlify/functions/trending` answers 200 with a thin word list and Heads Up
shows it all evening. Decided 2026-12-10: the deck is good when at least 12 of
the 14 days loaded. Below that, answer an error so the game falls back to its
other decks.

Surface: Netlify function (`netlify/functions/trending.js`) plus pure helpers
in `netlify/functions/lib/trending.js`. Prove it offline with vitest and a
stubbed `fetch`.

Checked on main: `CategoryPicker.jsx` (`handleTrendingSelect`) treats any
non-OK answer as an error, shows "Couldn't load — try again" on the Now
Trending button, and the other decks stay selectable. No UI change needed. If
that is no longer true when you read it, stop and put it under NEEDS INPUT.

## Scope

In:

- `lib/trending.js`: export `MIN_DAYS_LOADED = 12`, a pure
  `countLoadedDays(days)` (number of entries that are arrays) and a pure
  `hasEnoughDays(loaded, min = MIN_DAYS_LOADED)`. Make `rankWords` skip
  entries that are not arrays, so a failed day can be `null`.
- `trending.js`: `fetchDay` returns `null` when the request fails (non-OK
  answer or thrown error) and the article array (possibly empty) when it
  succeeds. `buildTrendingWords` returns `{ words, loadedDays }`. The handler:
  - `words` empty: 502 `{ message: "No trending data available" }`,
    `Cache-Control: no-store` (unchanged from spec 01, checked first).
  - else `loadedDays` below the minimum: 503
    `{ message: "Trending data incomplete" }`, `Cache-Control: no-store`.
  - else 200 as today (same body, same 6-hour `Cache-Control`).
- `lib/trending.test.js`: rows below, plus unit tests for the two helpers and
  for `rankWords` with `null` days. Existing tests keep passing (the
  "survives a failing day and a throwing day" test has 12 of 14 loaded).
- Delete the line in `NIGHT_TODOS.md` that starts
  `- netlify/functions/trending.js:16`.

Out:

- The filter, blocklist, `TOP_N`, date logic, the Heads Up UI,
  `trendingSeen.js`.

## Behaviour

In handler tests, make the first N calls to the stubbed `fetch` fail (the 14
requests are issued synchronously in order) and the rest return articles.

| days loaded                            | wanted                                                   |
| -------------------------------------- | -------------------------------------------------------- |
| 14 of 14                               | 200, `s-maxage=21600`                                    |
| 12 of 14                               | 200, `s-maxage=21600`                                    |
| 11 of 14                               | 503, `no-store`, body message `Trending data incomplete` |
| 1 of 14                                | 503, `no-store`                                          |
| 0 of 14                                | 502 `No trending data available`, `no-store` (unchanged) |
| 14 of 14 but all articles filtered out | 502 (unchanged)                                          |

## Done when

- The 11 and 1 rows fail before the change and pass after.
- `npm run build` and `npm test` pass; `npx prettier --check` passes on the
  files you touched.
