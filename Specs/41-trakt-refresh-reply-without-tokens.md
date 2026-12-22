# 41: Trakt token refresh: a reply without tokens must not overwrite the saved pair

## Goal

`refreshTokens()` in `netlify/functions/lib/trakt-tokens.js` treats any 200
answer from Trakt as a new token pair and saves it. If the 200 body has no
`access_token` or `refresh_token` (an error payload, an empty object, a
proxy page that parsed as JSON), it saves a record with those fields missing.
I reproduced it offline with a stubbed `fetch` answering `200 {}`: the
function returned `{ "refreshed_at": "..." }` and called `setJSON("tokens",
{ refreshed_at })`. After that `getTokens()` sees no `access_token` in the
stored record and falls back to the environment seed, which holds the
refresh token Trakt already rotated away, so the Watching card is dead until
someone re-authenticates by hand. The saved good pair was destroyed by a bad
reply. (`trakt-token.js` already refuses this case for the code exchange;
refresh never got the same check.)

Surface: shared module `netlify/functions/lib/trakt-tokens.js`, used by
`history.js`. Proven offline in `netlify/functions/lib/trakt-tokens.test.js`.

## Scope

In:

- Read `trakt-tokens.js` and the `refreshTokens` block in
  `lib/trakt-tokens.test.js` first (it shows how `fetch` and the store are
  stubbed; reuse those helpers).
- After `const data = await response.json()`, if `data` is not an object, or
  `data.access_token` or `data.refresh_token` is not a non-empty string,
  throw `new Error("Token refresh failed: reply had no tokens")` BEFORE
  touching the store. Never put the reply body in the message or logs
  (it could hold token text).
- `history.js` already catches a thrown refresh, re-reads the store for a
  concurrent refresh, and otherwise answers its 401 "Manual re-auth required"
  message. Do not change `history.js`.
- Tests (add to the `refreshTokens` block): a 200 with body `{}` rejects, and
  `setJSON` is not called; same for `null`, `{ access_token: "a" }` (no
  refresh token), `{ refresh_token: "r" }`, and `{ access_token: "", refresh_token: "r" }`;
  a normal reply still saves and returns both tokens (the existing test
  already covers it, keep it passing). The rejects rows fail before the
  change.

Out: the retry-once save logic, `getTokens`, `saveTokens`, a request timeout
for the refresh call.

## Done when

- `npm run build` and `npm test` pass; `npx prettier --check` passes on the
  files you touched.
