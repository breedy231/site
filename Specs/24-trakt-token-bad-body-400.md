# 24: Trakt token exchange: bad request bodies answer 400, not 500

## Goal

`netlify/functions/trakt-token.js` is key-gated, but past the auth check the
body handling is loose: `await req.json()` on invalid JSON throws a
`SyntaxError` whose text becomes the 500 body; a JSON body of `null` throws a
`TypeError` on `const { code } = body`; a non-string `code` (number, object)
is sent on to Trakt. All of those should be 400.

NIGHT_TODOS asks whether the catch's `{ error: error.message }` is a leak like
history.js (spec 06). Checked: the handler is key-gated (401/503 before the
`try`), and the `/now?admin` page deliberately shows Trakt's
`error_description`. Leave the 500 catch as is.

Surface: Netlify function. Prove it offline with the existing
`lib/trakt-token.test.js` (mocks and `post()` helper already there).

## Scope

In:

- Move body parsing into its own `try`: invalid JSON, or a parsed value that
  is not a plain object -> 400 `{ message: "Bad request" }`. A missing or
  non-string or empty `code` keeps the existing 400 `{ message: "Missing
authorization code" }` (also for a string longer than 512 characters, with
  the same message).
- Nothing before the auth check changes; `fetch` to Trakt and `saveTokens`
  are never called for these requests.
- Tests (in `netlify/functions/lib/trakt-token.test.js`; function tests must
  live in `netlify/functions/lib/`): invalid JSON text, body `null`, body `[]`,
  `{ code: 123 }`, `{ code: {} }`, `{ code: "" }`, 600-character code. Each
  asserts the status, that `fetch` and `saveTokens` were not called, and for
  the invalid-JSON row that the response body does not contain `JSON` or
  `Unexpected`. `post()` always stringifies the body, so build a raw
  `Request` for the invalid-JSON case.
- Replace the `NIGHT_TODOS.md` line starting
  `- netlify/functions/trakt-token.js:146` with nothing (resolved: key-gated,
  message deliberate).

Out:

- The OAuth flow, token saving, CORS headers, the client.

## Done when

- The new rows fail on the old code and pass on the new.
- `npm run build` and `npm test` pass; `npx prettier --check` passes on the
  files you touched.
