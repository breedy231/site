# 59: One slow upstream must not hang the Watching card or the Trending deck

## Goal

`history.js` and `trending.js` call other sites with no time limit. One reply that never comes keeps the
whole answer waiting until Netlify stops the function.

## True today

Run with a stubbed `fetch`: Trakt answers at once but the TMDB poster call never does, and `history.js`
gives no answer at all, although a missing poster is already allowed. In `trending.js`, one of the 14 daily
calls hangs and there is no answer, although 12 good days are enough. None of these calls passes a `signal`.
`steam.js` and `goodreads.js` already use `AbortSignal.timeout(8000)`.

## In

- `history.js`: `AbortSignal.timeout(3000)` on each TMDB call (a timeout gives `null`, as any failure does
  today) and `AbortSignal.timeout(8000)` on the two Trakt history calls. A Trakt timeout answers 504
  `{ message: "Trakt did not answer in time" }`, using the existing `PublicError` with an optional status.
  A timeout is a `DOMException` named `TimeoutError`.
- `trending.js`: `AbortSignal.timeout(6000)` on each day. A timeout is a failed day, which the existing
  `catch` returns as `null`.
- The signal must also cover reading the body, so pass it to `fetch` and do not clear it early.

## Out

`refreshTokens` and `trakt-token.js`. Trakt replaces the refresh token when it handles the call, so giving up
early could lose the new pair and lock the site out. Do not add a timeout there, and leave a one-line comment
in `trakt-tokens.js` saying why. Also out: Spotify and Claude calls, caching, retries.

## Tests

In `lib/history.test.js` and `lib/trending.test.js` (test the handler). `vi.useFakeTimers()` does not control
`AbortSignal.timeout`, so spy on it and return a signal you abort yourself with
`new DOMException("x", "TimeoutError")`. The `fetch` stub must reject when its signal aborts. Rows: a hanging
poster gives 200 with `image: null` for that item and the other posters intact; a hanging Trakt call gives 504
and the fixed message; one hanging trending day gives 200; three hanging days give the existing 503; the
refresh call is made without a signal (put this row in `lib/trakt-tokens.test.js`; `history.test.js` mocks that module).

## Done when

- `npm run build` and `npm test` pass; `npx prettier --check` passes on the
  files you touched.
