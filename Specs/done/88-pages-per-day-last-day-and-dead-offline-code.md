# 88: Pages per day: the deadline day counts as one day; remove the offline code that never ran

Surface: `public/pages-per-day/index.html`. Do after spec 87.

## True today (read)

- The last `<script>` registers a service worker from a `blob:` address. Browsers refuse that and the `catch`
  hides it, so it has never had an effect. `register()` rejects any script address that is not `http(s)`, so
  no device, including an installed home-screen app, has a worker from it, and its `ppd-v4` cache was never
  created. It is the only service worker code this repo has had (`git log -S serviceWorker`), and nothing else
  refers to it.
- With a deadline of today `daysLeftUntil` gives 0 and `calc()` shows "That deadline has already passed."

## In

Decided 2026-12-28.

- Delete the service worker `<script>` and its comment. Keep the manifest script.
- In `calc()`, when `daysLeft` is 0 use 1 (in the result and the "Days left" figure). Put this in a pure helper
  in the `ppd:begin` block. A negative number still shows the passed message. Every other number stays.

## Out

`daysLeftUntil` itself, adding a real service worker, `localStorage`, the soundtrack script.

## Tests

`netlify/functions/lib/pages-per-day.test.js`: the helper for -1, 0, 1, 7; through the script, a deadline of
today with 150 of 300 pages left shows 150 pg/day; yesterday shows the passed message; the page no longer
contains `serviceWorker`. The test "updates on pageshow too, without saving" moves the clock to the deadline
day and expects the passed message: move it one day further (`new Date(2027, 0, 1, 7, 0)`).

## Done when

- `npm run build` and `npm test` pass; `npx prettier --check` passes on the files you touched.
- This file is moved to `Specs/done/`.
