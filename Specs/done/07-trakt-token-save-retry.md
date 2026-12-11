# 07: Trakt tokens: retry the save of a rotated token pair once

## Goal

Trakt rotates the refresh token on every refresh. In
`refreshTokens()` (`netlify/functions/lib/trakt-tokens.js`), if
`store.setJSON` fails after Trakt already answered, the old refresh token is
dead and the new pair is lost: `/now` breaks until Brendan re-authorizes by
hand. One retry covers a brief Blobs hiccup.

Surface: Netlify function library. No UI change. Prove it offline with vitest
and the fake store already in the test file.

## Scope

In:

- `netlify/functions/lib/trakt-tokens.js`, `refreshTokens` only: wrap the
  `store.setJSON(TOKEN_KEY, tokens)` call so that if it throws, it waits
  250 ms (`setTimeout`, in a tiny local `sleep` helper) and calls `setJSON`
  once more with the same object. If the second call also throws, throw that
  second error (what the caller sees today for a single failure).
- On the first failure, log a fixed string with `console.error`, for example
  `Trakt token save failed, retrying once`. Never log the tokens, the error
  object's contents beyond `error.message`, or anything containing a token
  value.
- `netlify/functions/lib/trakt-tokens.test.js`: the cases below. Use
  `vi.useFakeTimers()` and `await vi.advanceTimersByTimeAsync(250)` so the
  tests stay fast (the file already restores real timers in `afterEach`).
  For the rejecting rows, attach the assertion BEFORE advancing the timers
  (`const p = expect(save()).rejects.toThrow(...)`, then
  `await vi.advanceTimersByTimeAsync(250)`, then `await p`). Otherwise the
  promise rejects while no handler is attached and vitest reports an
  unhandled rejection.
- Delete the line in `NIGHT_TODOS.md` that starts
  `- netlify/functions/lib/trakt-tokens.js:79`.

Out:

- `getTokens()` and its env seeding write, `saveTokens`.
- The concurrent-refresh issue (spec 08), `history.js`.
- Any Discord alert for a double failure: a separate follow-up; do not add a
  webhook, env var or `fetch` call for it.

## Behaviour

| `setJSON`                 | wanted                                                                                                                                                                                   |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| succeeds first time       | one write, no wait, tokens returned (unchanged)                                                                                                                                          |
| fails once, then succeeds | two writes with the same pair; `refreshTokens` resolves with the new tokens                                                                                                              |
| fails twice               | rejects with the second error; two writes, no third                                                                                                                                      |
| any case                  | no token value (access, refresh) appears in any `console` call: spy on `console.log`, `console.error` and `console.warn`, stringify all arguments, assert none contain the token strings |

## Done when

- The "fails once, then succeeds" test fails before the change and passes
  after. The existing `does not return tokens if the save fails` test is
  updated to use fake timers (it now has two failing writes) and still
  passes.
- `npm run build` and `npm test` pass; `npx prettier --check` passes on the
  files you touched.
