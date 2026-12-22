# 40: Listening push: a failed body read answers JSON 400, not "Failed to load listening data"

## Goal

In `netlify/functions/listening.js`, `handleWrite()` does
`const rawText = await req.text()` with no try. If the sender drops mid-upload
the body stream throws, the outer catch in the default handler answers
`500 {"message":"Failed to load listening data"}`. I reproduced it offline: a
POST with the right key and a body stream that errors gives exactly that. It
is the wrong status (a client error), and the message talks about loading when
the request was a write, which would send anyone reading the home job's log
looking at the wrong thing.

`game-progress.js` (spec 32) and `progress.js` already answer
`400 {"error":"Bad request"}` for this. Make `listening.js` match.

Surface: Netlify function `netlify/functions/listening.js`. Proven offline in
`netlify/functions/lib/listening.test.js` (its `handler` section already
mocks the store and sets keys).

## Scope

In:

- Read `listening.js` and the `handler` describe block in
  `lib/listening.test.js` first.
- Wrap only the `req.text()` call in `try/catch`; on failure return
  `json({ error: "Bad request" }, 400)`. Auth checks stay before it, so a
  wrong key still gets 401 and a missing key 503 without the body being read.
- Do not change the other branches (413, bad JSON 400, 422, 204).
- Test (fails before the change): build the request with a
  `ReadableStream` whose `start(controller)` calls
  `controller.error(new Error("boom"))`, pass `duplex: "half"`, use the
  correct key; expect status 400 and body `{ "error": "Bad request" }`, and
  that the store was not written. Add a second row: same broken body with a
  wrong key still answers 401.
- `reading-soundtrack.js` needs no change: its `readBody()` is called inside
  a `try` that already answers 400 for any failure. Say so in the commit
  message.
- `NIGHT_TODOS.md`: remove the line that starts
  `netlify/functions/game-progress.js:107, listening.js:43, reading-soundtrack.js:43`.
  It is now fully handled (game-progress by spec 32, listening here,
  reading-soundtrack never needed it). Edit nothing else in that file.

Out: the outer catch's message, any other handler.

## Done when

- `npm run build` and `npm test` pass; `npx prettier --check` passes on the
  files you touched.
