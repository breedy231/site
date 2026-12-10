# 08: Trakt history: a concurrent refresh must not lock a visitor out

## Goal

Two visitors can hit an expired Trakt access token at the same moment. Both
call `refreshTokens()` with the same refresh token. Trakt rotates it, so the
second call fails and `history.js` answers "Token refresh failed. Manual
re-auth required." even though the first request already saved a good pair.
When a refresh fails, look in the store again: if another request saved a
newer pair, use it.

Run after spec 07 (same refresh path). Surface: Netlify function
(`netlify/functions/history.js`), which already imports `getTokens` from
`lib/trakt-tokens.js`. No change to `lib/trakt-tokens.js` is needed.

## Scope

In:

- `history.js`, the refresh block. Today `catch (refreshError)` wraps both
  `refreshTokens` AND the `fetchHistory` call after a successful refresh, so
  it would also catch a post-refresh fetch error. Restructure so the re-read
  happens ONLY when `refreshTokens` itself rejects: put `refreshTokens` in its
  own `try/catch` (set a `refreshed` value or run the re-read path there) and
  leave the post-refresh `fetchHistory` outside it. When `refreshTokens`
  rejects, after logging, call `getTokens()` once more. If it returns tokens whose
  `access_token` differs from the one that just got the 401
  (`tokens.access_token`), call `fetchHistory(latest.access_token)` once and
  continue to the normal success path with that result. Restructure the
  block as needed so the success path is not duplicated.
- If the re-read returns the same access token (or `null`), or throws, or the
  retry with the re-read token answers 401 (`authFailed`), answer the
  existing 401 `authRequired` response (same text as today). At most one
  retry; no loop.
- Tests in `netlify/functions/lib/history.test.js` (the refresh tests live in
  the `history 401 and refresh` block; `getTokens` and `refreshTokens` are
  already mocked there).
- Delete the line in `NIGHT_TODOS.md` that starts
  `- netlify/functions/history.js:~125`.

Out:

- Locking or queueing across function instances.
- `refreshTokens` itself, OAuth setup (`trakt-token.js`), response texts.
- Behavior of an error thrown by the post-refresh `fetchHistory` (after a
  successful refresh): with the restructure it reaches the outer `catch`
  (500) instead of the refresh-failed 401 branch. That is the one allowed
  change; the row 5 test (`getTokens` called once) must hold either way.
- Force-refresh with the tracker key: unchanged. When the stored pair is the
  same as before, it ends in the same 401 as today.

## Behaviour

Mock `getTokens` with `mockResolvedValueOnce` for the first call (`old` /
`r-old`) and a second value for the re-read.

| situation                                                                                                                                                 | wanted                                                                                         |
| --------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Trakt answers 401 for `old`; `refreshTokens` rejects; re-read returns `{ access_token: "other", refresh_token: "r-other" }`; Trakt answers OK for `other` | 200 with `{ tv, movies }`; `fetchHistory` ran with `Bearer other`; `refreshTokens` called once |
| `refreshTokens` rejects; re-read returns the same `old` pair                                                                                              | 401 `authRequired`, "Manual re-auth required" text as today                                    |
| `refreshTokens` rejects; re-read returns `null` or rejects                                                                                                | same 401                                                                                       |
| `refreshTokens` rejects; re-read returns `other`; Trakt answers 401 for `other`                                                                           | same 401; no second re-read, no second refresh                                                 |
| `refreshTokens` succeeds                                                                                                                                  | unchanged (re-read never called: `getTokens` called once)                                      |

## Done when

- Row 1 fails before the change and passes after; existing history tests
  pass.
- `npm run build` and `npm test` pass; `npx prettier --check` passes on the
  files you touched.
