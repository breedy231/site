# 04: Trakt watch history: tests for the token refresh path

## Goal

The "Watching" section of `/now` depends on `netlify/functions/history.js`
and `netlify/functions/lib/trakt-tokens.js`: fetch history, on 401 refresh
the token, save it, retry once. A refresh that is not saved locks the site
out (Trakt invalidates the old refresh token). None of this has a test. Add
them, and make one failure path answer JSON.

Surface: Netlify function + its lib. Not touched by PR #305. No UI change.

## Scope

In:

- New `netlify/functions/lib/trakt-tokens.test.js` and
  `netlify/functions/lib/history.test.js`. Mock `@netlify/blobs` the way
  `lib/progress.test.js` does; stub `fetch` with `vi.stubGlobal`; set env
  with `vi.stubEnv`. For the handler tests mock `./trakt-tokens.js`.
- Two small code changes in `history.js`, nothing else:
  1. `getTokens()` is awaited outside the `try`, so a Blobs failure crashes
     the function with a non-JSON response, and `NowPage.jsx` then fails in
     `res.json()`. Move it inside the `try` so it answers the existing
     `500 { message }`.
  2. `TMDB_API_KEY` is read once at module load. Read it at call time so
     tests (and env changes) take effect. Same two variable names, same
     precedence.

Out:

- No change to URLs, headers, response shapes, status codes or log lines
  other than the two points above.
- `trakt-token.js` (the OAuth code exchange) is covered by a draft spec;
  leave it.

## Behaviour to pin: `lib/trakt-tokens.js`

- `getTokens`: stored tokens with `access_token` are returned and nothing is
  written; nothing stored + both env tokens set → returns them with
  `seeded_from_env: true` and writes them to key `tokens` in store
  `trakt-auth`; the `GATSBY_`-prefixed names work as fallbacks; nothing
  stored and env incomplete → `null`, nothing written.
- `refreshTokens`: POSTs to `https://api.trakt.tv/oauth/token` with
  `grant_type: "refresh_token"`, the given refresh token, client id and
  secret from env, and a `User-Agent` header; on success writes the new
  access and refresh tokens to the store before returning them; on a non-OK
  answer throws an error containing the status and writes nothing.
- `saveTokens` writes only the five documented fields.

## Behaviour to pin: `history.js` handler

- POST → 405. No tokens → `500 { message: "No Trakt tokens configured" }`.
- Happy path: two Trakt requests (episodes, movies) carrying
  `Authorization: Bearer <token>`, `trakt-api-version: 2`, `trakt-api-key`
  and `User-Agent`; answer `200 { tv, movies }`.
- No TMDB key → no TMDB request, items have no `image`. With a key → one
  request per item that has a TMDB id, `image` is the `w300` poster URL or
  `null`; a failing TMDB request gives `image: null`, not an error.
- 401 on either request → `refreshTokens` called once with the stored
  refresh token, history fetched again with the new access token → 200.
- 401 again after refresh → `401 { authRequired: true }`.
- `refreshTokens` throws → `401 { authRequired: true }`, message contains
  the error text.
- `?force-refresh=true` skips the first fetch and refreshes straight away.
- Trakt 500 with `content-type: text/html` → 500, message mentions a
  possible Cloudflare challenge; with JSON/text → 500, message contains the
  status and body.
- `getTokens` rejects → `500` JSON (write first; fails before change 1).

## Done when

- `npm run build` and `npm test` pass; `npx prettier --check` passes on the
  files you touched.
- The diff to `history.js` is only the two changes above.
