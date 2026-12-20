# 32: Game progress write: a failed body read must answer JSON, not Netlify's plain 500

## Goal

In `netlify/functions/game-progress.js`, `handleWrite` (starts line 97) does
`const rawText = await req.text()` at line 107 with no try/catch, and the
default handler (line 135) has no outer try/catch either. If the request body
stream fails (client drops mid-upload), the rejection escapes and Netlify
answers its own plain-text 500. The tracker page (`useProgress.js`) shows
"Save failed: HTTP 500" for that, which is fine, but every other failure in
this file already answers JSON, and `progress.js` (lines 66 to 71) answers a
JSON 400 in the same case. Make this one match `progress.js`.

Surface: Netlify function `netlify/functions/game-progress.js`.

## Scope

In:

- Wrap the `req.text()` call in `handleWrite` in try/catch; on failure answer
  `json({ error: "Bad request" }, 400)` (same message as the malformed-JSON
  400 a few lines below). The auth checks above it stay first and unchanged:
  a bad key still gets 401/503 before the body is read.
- Leave `listening.js` and `reading-soundtrack.js` alone: both already catch
  this (`listening.js` wraps its whole handler in try/catch at line 111;
  `reading-soundtrack.js` reads the body inside `readBody` under a try at
  lines 144 to 149).
- Add a row to `netlify/functions/lib/game-progress.test.js` (it has a
  `request()` helper and `setKeys`, and mocks `@netlify/blobs`). Build the
  failing request by giving `new Request(...)` a normal body and then
  overriding `text` on the object: `const r = request("PUT", { key: KEY,
  body: "{}" }); r.text = () => Promise.reject(new Error("stream"))` (set it
  with `Object.defineProperty` if plain assignment is rejected). Rows:
  valid key and failing `text()` gives 400 with `application/json` and an
  `error` field, and `store.setJSON` is not called; wrong key and failing
  `text()` still gives 401 (auth first).

Out: the 413 limit, `sanitize`, GET, any other function.

## Done when

- The new rows fail on the old code (the handler rejects) and pass on the new.
- `npm run build` and `npm test` pass; `npx prettier --check` passes on the
  files you touched.
