# 92: Trakt sign-in: an unreachable Trakt offers "Try again" with plain text

Surface: `netlify/functions/trakt-token.js`.

## True today (read)

If the `fetch` to `https://api.trakt.tv/oauth/token` throws, the outer `catch` answers 500
`{ error: error.message }`. The callback page shows that raw text (for example "fetch failed") with no retry.
The request also has no time limit.

## In

- Give that `fetch` `signal: AbortSignal.timeout(8000)`.
- When it throws (network error or timeout), answer 502
  `{ error: "Could not reach Trakt, so nothing was saved. Try again.", retry: true }`, the shape
  `OAuthCallback.jsx` already turns into a "Try again" button.
- The outer `catch` answers 500 `{ error: "Token exchange failed" }` and keeps logging the error.

## Out

Every other branch (non-JSON reply, refused exchange, save failure), `history.js`, the callback page, the token
store.

## Tests

`netlify/functions/lib/trakt-token.test.js`: a rejected fetch and a `TimeoutError` each give the 502 with
`retry: true`, the raw message absent and `saveTokens` not called; the fetch gets a signal; another unexpected
throw gives the fixed 500 text.

## Done when

- `npm run build`, `npm run typecheck` and `npm test` pass; `npx prettier --check` passes on the files you touched.
- This file is moved to `Specs/done/`.
