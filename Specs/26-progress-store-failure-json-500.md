# 26: game-progress and progress: a Blobs failure answers JSON 500, and progress caps the body

## Goal

Two functions let a Netlify Blobs error escape the handler:

- `netlify/functions/game-progress.js`: `store.get` in the GET branch and
  `getStore`/`store.setJSON` in `handleWrite` are not in a `try`. A Blobs
  outage gives Netlify's own plain-text 500. `src/components/games/useProgress.js`
  and `/now` expect JSON. (`listening.js` already handles this: it logs and
  answers `{ message }` 500. Match that style.)
- `netlify/functions/progress.js` (language tracker, cookie-gated): same gap
  for `store.get` and `store.setJSON`; also `await req.json()` has no size
  limit.

Verified 2026-12-19 on origin/main 8feed6e: no test in
`lib/game-progress.test.js` or `lib/progress.test.js` makes the store reject.

Surface: Netlify functions. Prove it offline with the existing store mocks.

## Scope

In:

- `game-progress.js`: wrap the store work of the GET branch and of
  `handleWrite` (after auth and body checks) so a thrown error is logged with
  `console.error("Error in game-progress function:", error)` and answered
  `json({ error: "Failed to load progress" }, 500)` for GET and
  `json({ error: "Failed to save progress" }, 500)` for writes. The error text
  is never put in the body. GET keeps no `Cache-Control` on that error body
  (use plain `json()`).
- `progress.js`: same for GET (`"Failed to load progress"`) and POST
  (`"Failed to save progress"`). For POST also read the body with
  `req.text()`, answer 413 `{ error: "Payload too large" }` over 64 KB
  (`Buffer.byteLength`), then `JSON.parse` (invalid -> existing 400 `Bad
  request`). The 401 and plan checks stay first and unchanged.
- Tests, in the two existing files in `netlify/functions/lib/`: `store.get`
  rejecting gives 500 with the fixed body (assert the body does not contain the
  rejection message); `store.setJSON` rejecting gives 500 for a valid write;
  spy `console.error` and restore it. For progress: 65 KB body gives 413 and
  `setJSON` not called; a normal body still gives 204.

Out: key checks, `sanitize`, other functions, the client hooks, the
`Cache-Control` of successful reads.

## Done when

- New rows fail on the old code and pass on the new; existing tests untouched.
- `npm run build` and `npm test` pass; `npx prettier --check` passes on the
  files you touched.
