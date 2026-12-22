# 39: Language tracker sync: refuse a bad start date and a check list that is an array

## Goal

`netlify/functions/progress.js` stores whatever the language tracker pages
(`public/lang/index.html`, the archived `public/lang/honeymoon/index.html`)
post, after `sanitize()`. Two gaps let bad data into the saved record:

1. `start` is kept for any string. I reproduced it offline with the existing
   test setup: posting `{ "start": "garbage" }` to `?plan=spanish` saves
   `start: "garbage"`. The page then reads
   `new Date("garbage" + "T00:00:00")`, which is `NaN`, and `renderDates()`
   returns early, so every week label and day tooltip stays blank. The saved
   value is also returned to every device on the next load, so one bad write
   breaks the page everywhere. `"2026-02-31"` (a date that does not exist) is
   accepted the same way and shifts every label.
2. `checked` accepts any object, including an array: posting
   `{ "checked": ["a", "b"] }` saves `{ "0": 1, "1": 1 }`.

Surface: Netlify function `netlify/functions/progress.js`. Proven offline
with the existing mocked-store tests in
`netlify/functions/lib/progress.test.js`.

## Scope

In:

- Read `progress.js` and `lib/progress.test.js` first (the test file shows
  how the store and cookie check are mocked).
- In `sanitize()`:
  - `start` is kept only when it is a string matching `^\d{4}-\d{2}-\d{2}$`
    AND is a real calendar date (build it with `Date.UTC(y, m - 1, d)` and
    check that the year, month and day read back the same; so `2026-02-31`
    and `2026-13-01` are refused). Otherwise use `defaultStart`.
  - `checked` is read only when it is a non-null, non-array object;
    otherwise save `{}`. Do NOT filter keys by name: these are the owner's real
    progress marks, and a pattern here would silently delete them if the page's
    id format ever changed. Truthy values are stored as `1`, as today.
- Keep the stored output shape `{ checked, start }` and the 204 answer.
- Tests (add to `progress.test.js`, same style; each must fail before the
  change): a POST with `start: "garbage"` saves the plan default start; the
  same with `"2026-02-31"`, `"2026-13-01"`, `"2026-1-5"` and a number `5`;
  `"2026-11-09"` and `"2028-02-29"` are kept; `checked: ["a", "b"]` saves
  `{}`. Also pin (passes today) that an object's keys are kept whatever their
  name and that falsy values are dropped. Existing tests pass unchanged.

Out: the client pages, the GET path (it returns what is stored, including
records saved before this change), `auth.js`, the auth cookie.

## Done when

- `npm run build` and `npm test` pass; `npx prettier --check` passes on the
  files you touched.
