# 23: Trending: a 200 answer with no article list counts as a failed day

## Goal

In `netlify/functions/trending.js` `fetchDay`, the line
`return data?.items?.[0]?.articles || []` turns any 200 answer without
articles (for example an error JSON from Wikimedia, or `{ items: [] }`) into a
successfully loaded empty day. Spec 09's minimum-days check then counts it as
loaded, so a run of such days can ship a thin deck cached for 6 hours. Treat a
missing article list as a failed day (`null`).

Surface: Netlify function. Prove it offline with the existing stubbed-`fetch`
tests in `lib/trending.test.js` (the stub helper near line 217 builds
`{ items: [{ articles }] }`).

## Scope

In:

- `fetchDay`: `const articles = data?.items?.[0]?.articles`; return
  `Array.isArray(articles) ? articles : null`. A real empty list
  (`articles: []`) still counts as a loaded day.
- Log a one-line `console.error` for this case with the date (no body).
- Tests in `lib/trending.test.js`:
  - 14 days all answering `{}` -> 502 (no words), `no-store`.
  - 11 days good, 3 answering `{ items: [] }` -> counts 11 loaded -> 503.
  - 12 good + 2 answering `{}` -> 200 (still enough).
  - a day with `articles: []` counts as loaded (12 good-or-empty days -> 200
    when enough words).
    Adjust any existing test that relied on the old fallback and say so in the
    commit message. Function tests stay in `netlify/functions/lib/`.
- Delete the `NIGHT_TODOS.md` line starting
  `- netlify/functions/trending.js:25`.

Out:

- `MIN_DAYS_LOADED`, ranking, filters, the 6-hour cache header.

## Done when

- `npm run build` and `npm test` pass; `npx prettier --check` passes on the
  files you touched.
