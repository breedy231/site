# 14: Spotify connect function: tests for the key gate and the state check

## Goal

`netlify/functions/spotify-auth.js` starts the Spotify connect (key-gated
`POST`) and receives Spotify's redirect (`GET`). The `state` value is the only
thing that stops a stranger from linking their own Spotify account through
that public URL. It has no tests. Pin the current behaviour. Tests only: no
change to `spotify-auth.js`.

Surface: Netlify function. Prove it offline with vitest. Mock
`../spotify.js` (`vi.mock("../spotify.js", ...)`) so `store()` returns a fake
(`get`, `setJSON`, `delete`), `authorizeUrl` returns a fixed string that
includes the `state` it was given, and `exchangeCode` is a `vi.fn()`.
Set `SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET` and `TRACKER_KEY` in
`process.env` per test; restore them in `afterEach`.

## Scope

In:

- New `netlify/functions/lib/spotify-auth.test.js` (tests live in `lib/`).
- Rows below. No token, code or key may appear in any `console` call.

Out:

- Any edit to `spotify-auth.js` or `lib/spotify.js`; real redirects to
  Spotify; `lib/spotify.js` behaviour (spec 13).

## Behaviour

Redirect answers are `Response.redirect(...)`: status 302 and a `Location`
header; assert those.

| request                                                            | wanted                                                                                                                                                                              |
| ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| any method, `SPOTIFY_CLIENT_ID` or `SPOTIFY_CLIENT_SECRET` missing | 503 JSON error; store untouched                                                                                                                                                     |
| `POST`, `TRACKER_KEY` unset                                        | 503 `TRACKER_KEY not configured`                                                                                                                                                    |
| `POST`, no or wrong `x-tracker-key`                                | 401; nothing stored                                                                                                                                                                 |
| `POST`, right key                                                  | 200 `{ url }`; `setJSON("oauth-state", { state, expires_at })` with a 32-character hex `state` and `expires_at` about 10 minutes ahead (fake clock); `url` contains that same state |
| two valid `POST`s                                                  | two different states                                                                                                                                                                |
| `PUT` or `DELETE`                                                  | 405                                                                                                                                                                                 |
| `GET ?error=access_denied`                                         | 302 to `<origin>/pages-per-day/?spotify=denied`; store not read                                                                                                                     |
| `GET ?code=c&state=s`, nothing stored                              | 302 `?spotify=bad-state`; `exchangeCode` not called                                                                                                                                 |
| `GET` with a wrong state (same length, and different length)       | 302 `bad-state`; `exchangeCode` not called; saved state not deleted                                                                                                                 |
| `GET` with no `code`                                               | 302 `bad-state`                                                                                                                                                                     |
| `GET` with the right state but `expires_at` in the past            | 302 `bad-state`                                                                                                                                                                     |
| `GET` with the right state, fresh                                  | state deleted first, `exchangeCode(req, "c")` called once, 302 `?spotify=connected`                                                                                                 |
| the same `GET` replayed (store now empty)                          | 302 `bad-state`; `exchangeCode` called only once overall                                                                                                                            |
| right state, `exchangeCode` rejects                                | 302 `?spotify=failed`; state already deleted                                                                                                                                        |

## Done when

- Every row passes against the unchanged function. If a row does not (the
  function differs from what is written here), keep the function as is, make
  the test match the real behaviour, and add a line to `NIGHT_TODOS.md`
  saying what differs.
- `npm run build` and `npm test` pass; `npx prettier --check` passes on the
  files you touched.
