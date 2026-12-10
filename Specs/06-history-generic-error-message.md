# 06: Trakt history: no internal error text in the public 500

## Goal

`/now` is public. The outer `catch` at the bottom of
`netlify/functions/history.js` answers `{ message: error.message }`, so a
failure inside `getTokens()` (a Blobs store message) or a network error from
`fetch` shows its raw text to any visitor. Answer a fixed message instead and
keep the detail in the function log.

Surface: Netlify function. No UI change. Prove it offline with vitest.

## Scope

In:

- `netlify/functions/history.js`: the outer `catch` answers
  `{ message: "Internal server error" }` (the fallback string already in that
  line), status 500 as today. `console.error` already logs the real error;
  keep that, and never log token values.
- Two messages thrown by `fetchHistory` are written for the public and stay
  visible: `Failed to fetch history (<status>)` and `Trakt API blocked
(status <status>) ... possible Cloudflare challenge`. Keep them by throwing
  a small `PublicError extends Error` (defined in `history.js`) for those two
  cases; the `catch` echoes `error.message` only for `PublicError`, and the
  fixed message for everything else.
- `netlify/functions/lib/history.test.js`: the cases below. Mocks (`./trakt-tokens.js`, a
  `fetch` stub) already exist in that file.
- Delete the line in `NIGHT_TODOS.md` that starts
  `- netlify/functions/history.js:189`.

Out:

- Token refresh logic and the "Token refresh failed. Manual re-auth
  required." response (already fixed text).
- The concurrent-refresh and token-save-retry issues (specs 07 and 08).
- `NowPage.jsx`, status codes, response shapes.

## Behaviour

| failure                                                    | wanted response                                                                                                    |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `getTokens()` rejects with `Blobs: store unavailable at X` | 500, `message` is `Internal server error`; body contains neither `Blobs` nor `X`                                   |
| Trakt `fetch` rejects with `ECONNRESET host.internal`      | 500, `message` is `Internal server error`                                                                          |
| Trakt answers 200 with a body that is not valid JSON       | 500, generic message (`response.json()` throws a `SyntaxError` in `fetchHistory`, which reaches the outer `catch`) |
| Trakt answers 500 (HTML)                                   | unchanged: Cloudflare message                                                                                      |
| Trakt answers 500 (JSON/text)                              | unchanged: contains the status, not the body                                                                       |
| success, 401 then refresh, no tokens                       | unchanged                                                                                                          |

In every failure row `console.error` is called with the real error (assert
with the existing spy), and no token value appears in any console call.

## Done when

- The first three rows fail before the change and pass after. The existing
  test `answers 500 JSON when reading tokens fails` currently pins only the
  shape (its comment points at `NIGHT_TODOS.md`); tighten it to the generic
  message and remove that comment.
- `npm run build` and `npm test` pass; `npx prettier --check` passes on the
  files you touched.
