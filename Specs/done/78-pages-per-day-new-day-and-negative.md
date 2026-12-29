# 78: Pages per day: refresh on a new day, ignore negative pages

Surface: the calculator script in `public/pages-per-day/index.html`.

## Goal

A tab or home-screen app opened again shows today's number.

## True today (read)

`calc()` runs only on load and on input, so a page left open overnight keeps yesterday's days left and pg/day.
`deadlineInput.min` is also set once. In pages mode, `-5` is taken as read, so "Pages left" is more than the book
(percent mode already clamps).

## In

- On `document` `visibilitychange` to visible, and on `window` `pageshow`, set `deadlineInput.min` again and call `calc()`. Neither
  saves: `localStorage["ppd-book"]` is not written and `ppd:book` is not dispatched.
- Inside the `ppd:begin` / `ppd:end` block, pure `pagesDone(mode, raw, total)`: the current rules, clamped to
  0..total. `calc()` uses it. The stored text stays as typed.

## Out

The last-day message (`Specs/draft-pages-per-day-small-decisions.md`), the service worker, layout.

## Tests

`netlify/functions/lib/pages-per-day.test.js`: `pagesDone` for blank, text, negative, over total, percent with a
decimal, percent over 100. The listeners: run the calculator script against a fake document (as
`soundtrack-page.test.js` does), change the faked date with `vi.setSystemTime`, fire `visibilitychange`, and check
the result text changed and `setItem` was not called.

## Done when

- `npm run build` and `npm test` pass; `npx prettier --check` passes on the files you touched.
- This file is moved to `Specs/done/`.
