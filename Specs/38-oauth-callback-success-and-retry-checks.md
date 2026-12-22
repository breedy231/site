# 38: OAuth callback page: do not claim success without a success reply, and never show an empty retry message

## Goal

Two faults left over from spec 34 in `src/components/OAuthCallback.jsx` (the
page Trakt sends the owner back to). Both come from the open lines in
`NIGHT_TODOS.md`.

1. After the code exchange, a 200 reply whose JSON body is `null`, a string,
   an array or any object without `ok: true` still shows "Authentication
   successful! Tokens have been saved automatically." The real server
   (`netlify/functions/trakt-token.js`) always answers success with
   `{ ok: true }` (development adds the tokens, and also adds `saved: false`
   when the save failed). Anything else is not a success and must show the
   error card.
2. A 502 reply with `retry: true` but no non-empty string `error` field makes
   `setRetry({ message: data.error, ... })` store `undefined`, so the retry
   form shows an empty `role="alert"` line. It must show the same fallback
   text the error card uses.

Surface: React island `src/components/OAuthCallback.jsx`, with the logic in
the pure module `src/components/traktOAuth.js` so it can be tested (there is
no DOM test environment).

## Scope

In:

- Read `OAuthCallback.jsx` and `traktOAuth.js` first. Current code (line
  numbers drift): the `exchange` callback reads the JSON body into `data`,
  then `if (response.status === 502 && data?.retry) { setRetry({ message:
data.error, needsKey: false }) ... }`, then `if (!response.ok) throw new
Error(exchangeErrorMessage(data))`, then the success branch.
- In `traktOAuth.js` add and export `exchangeSucceeded(data)`: returns `true`
  only when `data` is a non-null, non-array object with `data.ok === true`;
  otherwise `false`.
- In `OAuthCallback.jsx`:
  - import `exchangeSucceeded`;
  - the retry branch uses `exchangeErrorMessage(data)` for `message` instead
    of `data.error` (it returns `data.error` when that is a non-empty string,
    else `data.message`, else the fallback, so the normal case is unchanged);
  - after the `!response.ok` check, `if (!exchangeSucceeded(data)) throw new
Error(EXCHANGE_FAILED)` (import `EXCHANGE_FAILED` too). The existing
    `catch` then shows the error card. Keep the dev-only token display
    exactly as it is.
- Tests in `src/components/traktOAuth.test.js` (extend it, same style):
  `exchangeSucceeded` is `true` for `{ ok: true }` and `{ ok: true, saved:
false, access_token: "x" }`; `false` for `null`, `undefined`, `"ok"`,
  `42`, `[]`, `{}`, `{ ok: false }`, `{ ok: "true" }`. Also add a row
  proving the retry message: `exchangeErrorMessage({ retry: true })` and
  `exchangeErrorMessage({ retry: true, error: "" })` both give
  `EXCHANGE_FAILED`, and `exchangeErrorMessage({ retry: true, error: "Trakt
is slow" })` gives `"Trakt is slow"`. The `exchangeSucceeded` rows fail
  before the change (function missing).
- `NIGHT_TODOS.md`: remove the two lines about `OAuthCallback.jsx:84` (a 200
  reply with a `null` JSON body) and `OAuthCallback.jsx:67` (empty retry
  message). Edit nothing else in that file. Spec 39 does not touch it; spec 40
  removes a different line.

Out: the dark-mode classes line about `OAuthCallback.jsx:149` (visual; the
night agent cannot look at it, leave that line in place). The retry form,
the OAuth flow, `trakt-token.js`, styling.

## Done when

- `npm run build` and `npm test` pass; `npx prettier --check` passes on the
  files you touched.
- The two `NIGHT_TODOS.md` lines are gone and the dark-mode line is still
  there.
