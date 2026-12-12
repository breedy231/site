# 13: Spotify client: tests for token refresh, retries and playlist paging

## Goal

`netlify/functions/lib/spotify.js` runs the reading-soundtrack playlist flow
and has no tests (`soundtrack.test.js` covers only the matching helpers in
`soundtrack.js`). It refreshes tokens, retries on 401 and 429, and pages
through playlists. A mistake loses the saved refresh token or loops. Pin the
current behaviour. Tests only: no change to `spotify.js`.

Surface: Netlify function library. Prove it offline with vitest, a mocked
`@netlify/blobs` (fake store with `get` / `setJSON`, as in
`lib/steam.test.js`) and a stubbed `fetch` (`vi.stubGlobal`). Use
`vi.useFakeTimers()` for the 429 wait and restore real timers in
`afterEach`. Set `SPOTIFY_CLIENT_ID` and `SPOTIFY_CLIENT_SECRET` in
`process.env` per test and restore them.

## Scope

In:

- New `netlify/functions/lib/spotify.test.js`.
- Rows below. A row marked "bug" is written as the wanted behaviour with
  `it.fails(...)` (expected failure); do NOT fix `spotify.js`. Log each bug as
  one line in `NIGHT_TODOS.md` in the existing style.
- No token or client secret may appear in any `console` call (spy and assert
  in the refresh tests).

Out:

- Any edit to `spotify.js`, `soundtrack.js`, the handlers.
- The real Spotify API, `buildTracklist` / `findAlbum` album matching
  (covered by `albumMatches` tests), `authorizeUrl` beyond one row.

## Behaviour

| call                                                                 | wanted                                                                                                                                                                                           |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `accessToken()`, no stored tokens, or tokens without `refresh_token` | `null`; no `fetch`                                                                                                                                                                               |
| `accessToken()`, stored token with `expires_at` in the future        | returns stored `access_token`; no `fetch`                                                                                                                                                        |
| `accessToken()`, expired                                             | one POST to `https://accounts.spotify.com/api/token` with `grant_type=refresh_token` and a `Basic` header of `base64(id:secret)`; returns the new token; `setJSON("spotify-tokens", ...)` called |
| refresh answer has no `refresh_token`                                | saved record keeps the old refresh token                                                                                                                                                         |
| refresh answer has `expires_in: 3600`                                | saved `expires_at` is now + 3600 s - 60 s (fake clock)                                                                                                                                           |
| `accessToken({ force: true })` with an unexpired token               | refreshes anyway                                                                                                                                                                                 |
| token request answers 400                                            | rejects with a message that starts `Spotify token request failed (400)`                                                                                                                          |
| `exchangeCode(req, "abc")`                                           | POST with `grant_type=authorization_code`, `code=abc`, `redirect_uri` from `redirectUri(req)`; tokens saved                                                                                      |
| `redirectUri` with and without `SPOTIFY_REDIRECT_URI`                | env value wins; else `<origin>/api/spotify-auth`                                                                                                                                                 |
| `Spotify.call` answers 401 once, then 200                            | refreshes once (forced), retries with the new bearer token, resolves                                                                                                                             |
| `Spotify.call` answers 401 twice                                     | rejects `... failed (401)`; no third request                                                                                                                                                     |
| answers 429 with `retry-after: 1`, then 200                          | waits 1000 ms (advance fake timers), resolves                                                                                                                                                    |
| 429 with `retry-after: 99`                                           | waits at most 3000 ms; after 3 total 429s it rejects (`attempt < 2` means two retries)                                                                                                           |
| 200 with an empty body                                               | resolves `{}`                                                                                                                                                                                    |
| 500                                                                  | rejects; message has method and path without the query string, plus status                                                                                                                       |
| `upsertPlaylist`: name found on page 2 (page 1 has `next`)           | no POST to `/me/playlists`; `PUT /playlists/<id>` for description; `PUT .../items`                                                                                                               |
| `upsertPlaylist`: not found                                          | `POST /me/playlists` with `public: false`; id from the answer                                                                                                                                    |
| `upsertPlaylist` with 250 uris                                       | one PUT with 100, then two POSTs of 100 and 50                                                                                                                                                   |
| description over 300 characters                                      | cut to 300                                                                                                                                                                                       |
| bug: `exchangeCode` when the answer has no `refresh_token`           | should reject (nothing usable to save); today it saves `refresh_token: undefined`, which reads back as "never connected" (`it.fails`)                                                            |

## Done when

- All non-bug rows pass against the unchanged module; the bug row is an
  `it.fails` that passes as an expected failure and has a `NIGHT_TODOS.md`
  line.
- `npm run build` and `npm test` pass; `npx prettier --check` passes on the
  files you touched.
