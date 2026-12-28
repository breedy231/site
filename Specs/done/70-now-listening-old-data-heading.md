# 70: /now: do not call old listening data "this week"

## Goal

If the home job stops pushing, the card says which week it shows.

## True today (read)

`src/components/NowPage.jsx` always prints "Top Tracks This Week". The data is whatever was last pushed, with
no age limit. `lib/listening.js` `toResponse` already sends `updatedAt` (ISO string or null), and the page
ignores it.

## In

- New `src/components/listeningHeading.js`: pure `topTracksHeading(updatedAt, now)`. Up to and including 8
  days old: "Top Tracks This Week". Older: "Top Tracks (week to Dec 3)", with the date of `updatedAt` from
  `toLocaleDateString("en-US", { month: "short", day: "numeric" })`. Missing, not a date, or in the future:
  "Top Tracks This Week".
- `NowPage.jsx` uses it.

## Out

The function, the home job, "Recent Tracks", the other cards.

## Tests

`listeningHeading.test.js`: today, exactly 8 days, 9 days, null, garbage, a future date. Use times near noon
UTC so the date is the same in any US time zone.

## Done when

- `npm run build` and `npm test` pass; `npx prettier --check` passes on the files you touched.
- This file is moved to `Specs/done/`.
