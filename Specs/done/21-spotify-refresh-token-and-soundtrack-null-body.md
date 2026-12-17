# 21: Spotify exchange without refresh token; soundtrack null body

## Goal

Two bugs are pinned as `it.fails` in the tests. Fix both and make the tests
plain `it`.

1. `lib/spotify.js` `exchangeCode`: when Spotify answers the code exchange
   without a `refresh_token`, `saveTokens(data)` stores `refresh_token:
undefined`, which `accessToken()` later reads as "never connected". Wanted:
   `exchangeCode` throws and saves nothing. (A plain refresh keeps working: it
   already falls back to the previous refresh token.)
2. `reading-soundtrack.js` POST: a body of JSON `null` makes `body.title`
   throw outside the `try`, so the handler rejects. Wanted: 400
   `{ error: "Bad request" }` (see Scope; originally written as "title
   required", corrected during the night shift).

Surface: Netlify functions and `lib/spotify.js`. Prove it offline with the
existing tests (`lib/spotify.test.js`, `lib/reading-soundtrack.test.js`).

## Scope

In:

- `spotify.js`: in `exchangeCode`, after `tokenRequest`, if
  `!data?.refresh_token` throw `new Error("Spotify did not return a refresh
token")` before calling `saveTokens`. Check how `spotify-auth.js`
  (`exchangeCode(req, code)` around line 74) handles a throw; if it already
  maps errors to a safe page/redirect, change nothing there; if not, make
  the smallest change so the user sees a failure, not a crash, and add a
  test in `lib/spotify-auth.test.js`.
- `reading-soundtrack.js`: after `readBody`, if the result is not a plain
  object (`null`, array, string, number) answer 400 `{ error: "Bad request" }`
  for non-objects. Then `null` gives "Bad request" rather than "title
  required": update the pinned test to expect whichever you implement, and
  keep `{}` and `{ title: "" }` answering "title required".
- Change both `it.fails` to `it`; delete the two `NIGHT_TODOS.md` lines
  starting `- netlify/functions/lib/spotify.js:77` and
  `- netlify/functions/reading-soundtrack.js:142`.
- Function tests stay in `netlify/functions/lib/`.

Out:

- Token expiry maths, retries in `Spotify.call`, the picks/build flow.

## Done when

- Both formerly failing tests pass as plain tests; nothing else changed.
- `npm run build` and `npm test` pass; `npx prettier --check` passes on the
  files you touched.
