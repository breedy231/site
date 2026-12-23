# 54: Spanish tracker: saves in order, and send before the page goes away

Project B, step 2 of 4. Needs spec 53.

## Goal

A mark can be lost while the phone is online, in two ways: a slow older save lands
after a newer one (fault 1 in `lang-sync.test.js`), and a mark made just before you
lock the phone waits out its 500 ms in a page that is already frozen. The page has no
`pagehide` or `visibilitychange` listener.

## Exact behaviour (the `sync` block)

- One POST at a time. Marks made while one runs are sent when it ends, in one POST
  with the newest state.
- New `flush()`: if a save is waiting or marks were made since the running POST
  started, send the newest state now with `keepalive: true` and cancel the timer.
  Nothing unsent: send nothing. It may run beside a POST in flight, because the page
  can be killed a moment later. This server has no version check, so when a flush ran
  beside another POST the older one can land last: when both have ended and the page is
  still alive, send the newest state once more.
- A POST or GET without an answer after 15 s is aborted and counts as failed.
- The page calls `flush()` on `pagehide`, and on `visibilitychange` when the page
  becomes hidden. Both usually fire together; the second call must send nothing.
- A failed POST does what it does today: nothing is shown and nothing is retried; the
  next mark sends the whole state. Keeping marks for a later visit is the open question
  in `56-lang-page-unsent-marks-survive.md`. Do not add a stored "unsent" flag.

## Out

The first load (55), a 401 answer (56), the server, any text.

## Tests

Fault 1 becomes a plain `it`. Add: five marks during one slow POST give one more POST
with all of them; `flush` inside the 500 ms sends once with `keepalive`, and the timer
does not send again; `flush` twice sends once; `flush` with nothing new sends nothing;
`flush` during a slow POST sends the newer state, and when the slow POST lands last
the server still ends with the newest; after a failed POST the next mark sends
both marks.

## Done when

- `npm run build` and `npm test` pass; `npx prettier --check` passes on the
  files you touched.
