# 10: Trending deck: no internal error text in the public 500

## Goal

`/.netlify/functions/trending` is public. Its outer `catch`
(`netlify/functions/trending.js`, last block of `handler`) answers
`{ message: error.message || "Internal server error" }`. Checked on main: a
Wikipedia answer with a `null` article entry makes `rankWords` throw a
`TypeError`, and the visitor sees `Cannot read properties of null ...`. Answer
a fixed message instead and keep the detail in the function log. Same fix as
spec 06 (`history.js`).

Surface: Netlify function. No UI change (Heads Up treats any non-OK answer as
a failed load and does not show the text). Prove it offline with vitest.

## Scope

In:

- `trending.js`: the outer `catch` answers `{ message: "Internal server
error" }`, status 500, `Cache-Control: no-store`, all as today. Keep the
  `console.error("Error building trending deck:", error)` line.
- `netlify/functions/lib/trending.test.js`: the existing test `marks the 500
path no-store` already reaches this path with `ok([null])`. Extend it (or
  add one next to it): body `message` is exactly `Internal server error`, the
  body text does not contain `null` or `Cannot read`, and `console.error` was
  called with the real error (spy on it and restore it).
- Delete the line in `NIGHT_TODOS.md` that starts
  `- netlify/functions/trending.js:81`.

Out:

- The 502 and 503 answers (their texts are already fixed strings), the
  filter, `fetchDay`, status codes, caching headers, the other functions with
  the same pattern (`trakt-token.js`, `reading-soundtrack.js`, `steam.js`;
  those need a key or echo only upstream status text).

## Behaviour

| failure                                             | wanted                                                                             |
| --------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `fetch` returns `{ items: [{ articles: [null] }] }` | 500, `message: "Internal server error"`, `no-store`; real error in `console.error` |
| 14 of 14 days load                                  | unchanged, 200                                                                     |
| 0 of 14 days load                                   | unchanged, 502 `No trending data available`                                        |

## Done when

- The message assertion fails before the change and passes after.
- `npm run build` and `npm test` pass; `npx prettier --check` passes on the
  files you touched.
