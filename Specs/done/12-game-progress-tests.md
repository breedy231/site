# 12: Game progress function: tests for auth, limits and sanitising

## Goal

`netlify/functions/game-progress.js` stores every game's checklist and has no
tests. Its write path is key-gated and it throws away unknown fields, so a
regression would either open writes or silently drop saved progress. Pin the
current behaviour with tests. Tests only: no change to `game-progress.js`.

Surface: Netlify function. Prove it offline with vitest, a mocked
`@netlify/blobs` and `Request` objects (copy the setup from
`netlify/functions/lib/steam.test.js`: `vi.mock("@netlify/blobs", ...)` with a
fake `get` / `setJSON`).

## Scope

In:

- New `netlify/functions/lib/game-progress.test.js`. Set and clear
  `GAME_TRACKER_KEY` / `TRACKER_KEY` in `process.env` per test (restore in
  `afterEach`).
- Rows below. Where a row is marked "bug", write it as the behaviour we want
  with `it.fails(...)` (vitest's expected failure), so the suite stays green
  and flips red when someone fixes it. Do NOT fix the function. Add one line
  per bug to `NIGHT_TODOS.md` in the existing style (file:line, what, "pinned
  as expected failure in lib/game-progress.test.js").

Out:

- Any edit to `game-progress.js`, `tracker-key.js`, the client hook, the YAML
  schema.

## Behaviour

| request                                                                    | wanted                                                                               |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| GET with no `game`, or `game=Bad_Slug`, or a 41-character slug             | 400 `Bad game slug`                                                                  |
| OPTIONS with a valid slug                                                  | 204; with a bad slug 400 (slug is checked first)                                     |
| GET, nothing stored                                                        | 200 `{}`, `Cache-Control: no-store`; no key needed                                   |
| GET, stored value                                                          | 200 with that JSON                                                                   |
| DELETE                                                                     | 405                                                                                  |
| PUT, neither key env var set                                               | 503 `GAME_TRACKER_KEY not configured`; store not touched                             |
| PUT, `GAME_TRACKER_KEY` set, no header / wrong header                      | 401; store not touched                                                               |
| PUT, only `TRACKER_KEY` set, header matches it                             | 204 (fallback key)                                                                   |
| PUT, both set, header matches `TRACKER_KEY` only                           | 401 (game key wins)                                                                  |
| PUT, valid key, body over 64 KiB                                           | 413                                                                                  |
| PUT, valid key, body `not json`                                            | 400 `Bad request`                                                                    |
| POST, valid key, valid body                                                | 204, `setJSON` called with the slug as key                                           |
| PUT body with unknown top-level fields                                     | dropped; saved object has exactly `stats, done, notes, pin, custom, closed`          |
| `done` ids: bad id (`"a b"`, 65 chars) and falsy values                    | dropped; truthy values saved as `true`                                               |
| `stats` value `123456789012345678901` (21 chars)                           | saved cut to 16 characters                                                           |
| `notes`: empty string, non-string, 2001 characters                         | first two dropped; third cut to 2000                                                 |
| `custom`: entry with bad kind, empty name, 201-character name; 101 entries | bad ones dropped; name cut to 200; at most 100 entries read; empty region omitted    |
| `closed`: truthy and falsy                                                 | truthy kept as `true`                                                                |
| bug: PUT body `null` or `[]`                                               | should be 400; today it saves an empty state over the game's progress (`it.fails`)   |
| bug: `pin` `"has spaces and is far too long ..."` (70 chars)               | should save `null` (pin is an item id, ID_RE); today any string is kept (`it.fails`) |
| bug: `stats` value `{}` or `null`                                          | should be dropped; today saved as `"[object Object]"` / `"null"` (`it.fails`)        |

## Done when

- Every non-bug row passes against the unchanged function; each "bug" row is
  an `it.fails` that currently passes as an expected failure.
- `NIGHT_TODOS.md` has three new lines for the three bugs.
- `npm run build` and `npm test` pass; `npx prettier --check` passes on the
  files you touched.
