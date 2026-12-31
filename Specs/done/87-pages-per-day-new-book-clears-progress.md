# 87: Pages per day: picking a different book clears the old progress

Surface: the calculator script in `public/pages-per-day/index.html`. Do before specs 88 and 89.

## Goal

A newly picked book does not start with the last book's pages read.

## True today (read)

The `.dd-item` click handler sets title, author and, if Open Library has one, total pages. `pagesReadValue`,
`percentReadValue`, the deadline and (without a page count) the old total stay.

## In

Decided 2026-12-28: clear progress, keep the deadline.

The title box already holds the search text at pick time, so remember which book the progress belongs to.
Keeping progress by mistake is how the page behaves today; clearing it by mistake loses data. When in doubt,
keep.

- Two new fields in `ppd-book`, written by every `saveState`: `progressFor` (a title) and `progressPicked`
  (boolean: that title came from the dropdown). On restore: `saved.progressFor`, else `saved.title`, else
  empty; `saved.progressPicked === true`, so an old record counts as not picked.
- On input in "pages read" or "total pages": if the title box text differs from `progressFor`, set
  `progressFor` to it and `progressPicked` to false. Typing in the title box changes neither.
- On every pick: after deciding whether to clear, set `progressFor` to the picked title and `progressPicked`
  to true.
- Pure `samePickedBook(progressFor, progressPicked, query, picked)` in the `ppd:begin` block. `query` is the
  text that search sent. True when `progressFor` is empty, or matches `picked`, or `progressPicked` is false
  and it matches `query` (a typed title, or an old record, looked up again).
- Titles match after: lower case, trim, collapse spaces, drop a trailing bracketed part such as
  `(Dune, #1)` or `(Penguin Classics)`, drop a leading "the ", "a " or "an ". They also match when one of them
  is exactly the other's part before the first ":" (`The Hobbit` and `The Hobbit: There and Back Again`). Two
  different subtitles after the same prefix do not match.
- When false: set `pagesReadValue`, `percentReadValue` and the "pages read" box to empty; if the picked book
  has no page count, empty "total pages" too. Then save and `calc()` as now.

## What is never lost

- Only `pagesRead`, `percentRead` and `totalPages` in `ppd-book` are ever cleared, and only on a pick of a
  different book. Never the deadline or mode, and never `tracker-key`.
- Picking the same book, or an edition whose title matches by the rules above, keeps all progress. An edition
  under a different name is treated as another book.
- Typing a title or searching clears nothing.
- A record saved before this change, with no `progressFor`, loads as before and opening the page writes
  nothing. Looking up its saved title and picking any result keeps its progress.

## Out

A confirm or undo, the soundtrack script, the lookup request and dropdown rules (spec 79).

## Tests

`netlify/functions/lib/pages-per-day.test.js`: `samePickedBook` and title matching cases. Through the calculator
script against fakes (extend the "book lookup answers" boot with a saved record and clickable fake `.dd-item`
elements): different book with and without a page count; same title in another case keeps progress; numbers
typed after a new title are kept, also after booting again from the saved JSON; deadline and mode unchanged in
the written JSON; no write from a search alone.
With old records (no `progressFor`, no `progressPicked`): boot writes nothing; re-pick of the same title,
of `Dune (Dune, #1)` for saved `Dune`, and of a subtitled edition each keep progress; saved `hobbit` looked up
as `hobbit`, picking `The Hobbit, or There and Back Again`, keeps it; the same after a deadline change and a
reload; typing a new title and picking it clears.

## Done when

- `npm run build` and `npm test` pass; `npx prettier --check` passes on the files you touched.
- This file is moved to `Specs/done/`.
