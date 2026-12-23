# 55: Spanish tracker: a mark made while the page is loading must not erase others

Project B, step 3 of 4. Needs spec 54.

## Goal

Fix faults 2 and 3 in `lang-sync.test.js`. On a slow connection, a mark made before
the server copy arrives either disappears, or (on a phone with an empty copy) is sent as
the whole record and erases everything saved on the server.

## Exact behaviour (the `sync` block)

- Remember the changes made on this page since it opened, until the server copy has
  arrived: marks by id with on/off, the start date, and a clear. A clear drops the
  remembered marks before it. Later marks count again.
- No POST is sent before one GET has succeeded on this page. Marks still show at once and
  are still saved on the phone at once.
- When the server copy arrives: it replaces the phone copy (today's rule), then the
  remembered changes are applied on top. Save on the phone, show it, and POST if there
  were any changes. Then forget the list.
- The first GET fails (network, or not 2xx): keep the marks on screen and on the phone.
  When a mark is made, the 500 ms wait ends in a new GET first, then the POST as above.
  Never two GETs at once. When the GET fails and changes are remembered, also try it
  once more after 5 s, and again each time the page becomes visible.
- `flush()` before a successful GET sends nothing. A lost last tap is better than an
  erased record.
- A server answer that is not an object with an object `checked` counts as a failed GET.

This is only about changes made on this page since it opened. Marks left on the phone from
an EARLIER visit are still replaced by the server copy. A later step
(`56-lang-page-unsent-marks-survive.md`) changes that, and its pinned test must pass unchanged.

## Out

Merging two devices after the first load, other retry timers, the server, any text.

## Tests

Faults 2 and 3 become plain `it`. Add: an un-mark during the load wins over the server's
mark; clear, then one mark, during the load leaves only that mark; a date change during the
load is kept; GET fails, then a mark causes GET then POST with both server and new marks; GET
fails again: no POST; a mark made during a first GET that then fails is sent after the 5 s retry
succeeds; `flush` during the first load sends nothing; no changes during the load
means no POST.

## Done when

- `npm run build` and `npm test` pass; `npx prettier --check` passes on the
  files you touched.
