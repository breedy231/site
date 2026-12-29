# 79: Pages per day: book lookup shows only the current search, and says when it failed

Do after spec 78 (same script and test file).

## Goal

The dropdown belongs to the search you just made, and a lost connection is not reported as "No results".

## True today (read)

- "No results" clears the dropdown with a 2 s timer that is never cancelled, so it can wipe the results of a
  second search made within those 2 s.
- A search still in flight fills the dropdown even after a tap outside closed it, or after the title was edited.
- `searchBooks` returns `[]` for a network error, so it reads "No results".

## In

- Number each search. Drop the answer if a newer search started, the dropdown was closed by an outside tap, or
  the title text differs from the query. A dropped or finished search always leaves the button enabled and
  reading "Look up" (unless a newer search is running). A dropped answer also empties the dropdown, so
  "Searching…" does not stay (again unless a newer search is running).
- Keep the timer handle; clear it when a search starts.
- `searchBooks` returns `null` when `fetch` throws, `r.ok` is false or the body is not JSON. Show
  "Couldn't search. Check your connection, or enter pages by hand." with the same 2 s timer.

## Out

What picking a book changes (`Specs/draft-pages-per-day-new-book.md`), Open Library fields, the soundtrack script.

## Tests

`pages-per-day.test.js`, the calculator script against fakes with `fetch` and `setTimeout` held by the test: the old
timer does not clear a newer result; a late answer after an outside tap or an edited title is not shown and the
button is usable; a rejected fetch and a 500 show the failure text; an empty `docs` still says "No results".

## Done when

- `npm run build` and `npm test` pass; `npx prettier --check` passes on the files you touched.
- This file is moved to `Specs/done/`.
