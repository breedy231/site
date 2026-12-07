# 01: Trending deck: testable filter logic, and no cached empty deck

## Goal

`netlify/functions/trending.js` builds the Heads Up "Now Trending" deck from
Wikipedia's most-viewed pages. All of its filtering (namespaces, dates,
family-friendly blocklist, ranking) is private to the handler and untested.
Move the pure parts into `netlify/functions/lib/` with tests, and fix one
error path that fails silently.

Surface: Netlify function. Not touched by PR #305. No UI change.

## Scope

In:

- New `netlify/functions/lib/trending.js` exporting the pure pieces:
  `isGameFriendly(rawTitle)`, `cleanTitle(rawTitle)`, `isBlocked(title)`
  (wraps `BLOCKLIST_RE`), `dateParts(daysAgo, now = new Date())`,
  `rankWords(days)` (the aggregation in `buildTrendingWords`: array of
  per-day article arrays in, top-80 titles out), and the constants they need.
- `trending.js` keeps `fetchDay` and the handler and imports the rest.
- New `netlify/functions/lib/trending.test.js` (tests go in `lib/`, see
  `NIGHT_SHIFT.md`). Follow `lib/progress.test.js` for style.

Out:

- No change to the regexes, the blocklist, `TOP_N`, `DAYS_TO_FETCH`,
  `START_OFFSET_DAYS`, `MAX_TITLE_LENGTH`, or the success response
  (`{ updated, words }`, same `Cache-Control`).
- `src/components/headsup/*` is not touched.
- No `/api/trending` redirect; the client calls
  `/.netlify/functions/trending`.

## Behaviour to pin (tests first, they pass against today's logic)

- `isGameFriendly` rejects: empty, `Main_Page`, `Special:Search`,
  `Wikipedia:About`, `Deaths_in_2026`, `2026`, `2026_in_film`,
  `List_of_popes`, `Mercury_(disambiguation)`, `December_6`. Accepts
  `Taylor_Swift`, `1917_(2019_film)`.
- `cleanTitle`: `Dune_(2021_film)` → `Dune`; underscores → spaces; only a
  trailing parenthetical is removed.
- `isBlocked`: "Sex Education", "Pornhub", "Anal" → true; "Analysis",
  "Essex", "Middlesex" → false (prefixes match at a word start only).
- `dateParts(2, new Date("2026-01-01T00:30:00Z"))` →
  `{ year: 2025, month: "12", day: "30" }` (UTC, zero-padded).
- `rankWords`: sums views across days; titles that clean to the same text
  merge (`Dune_(2021_film)` + `Dune_(novel)` → one "Dune"); titles longer
  than 40 characters after cleaning are dropped; blocked and non-friendly
  titles are dropped; sorted by total views, capped at 80; missing `views`
  counts as 0.
- Handler, with `fetch` stubbed (`vi.stubGlobal`): non-GET → 405; 14
  requests, for days 2 to 15 before "now", each with the `User-Agent`
  header; one day returning 500 and one throwing still gives 200 with the
  words from the other days.

## Bug to fix (test first, must fail before the fix)

When every day fails or returns no usable article, the handler answers
`200 { words: [] }` with `s-maxage=21600`. The client treats an empty list
as an error ("Couldn't load — try again"), but the CDN keeps serving the
empty answer for six hours, so trying again cannot work.

Wanted: when the ranked list is empty, respond `502` with
`{ message: "No trending data available" }` and `Cache-Control: no-store`.
The existing `catch` 500 response also gets `Cache-Control: no-store`.

## Done when

- `grep -n "function isGameFriendly\|function cleanTitle" netlify/functions/trending.js`
  finds nothing.
- `npm run build` and `npm test` pass; `npx prettier --check` passes on the
  files you touched.
