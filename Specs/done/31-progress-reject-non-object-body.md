# 31: Language progress POST: reject a body that is not a JSON object

## Goal

`netlify/functions/progress.js` POST (lines 65 to 88) parses the body with
`JSON.parse` and passes the result straight to `sanitize()` (line 31). For a
valid-JSON body that is not an object (`null`, `[]`, `5`, `"x"`, `true`),
`sanitize` returns the defaults `{ checked: {}, start: <plan default> }`, and
the function saves that over the stored progress and answers 204. One stray
POST therefore wipes every saved check for the plan. The write is behind the
auth cookie, but a client bug or a bad paste is enough. `game-progress.js`
(line 118) and `trakt-token.js` (line 54) already reject these with 400.

Surface: Netlify function `netlify/functions/progress.js`.

## Scope

In:

- In the POST branch, right after the `JSON.parse` try/catch, answer
  `json({ error: "Bad request" }, 400)` and do not touch the store when `body`
  is falsy, not `typeof "object"`, or an array. Same check and same message as
  the existing malformed-JSON 400.
- Do not change `sanitize`, the 64 KB limit, the 413, the 204, or any GET
  behaviour. A real body such as `{ "checked": {}, "start": "2026-11-02" }`
  must still save.
- Add rows to `netlify/functions/lib/progress.test.js` (it already mocks
  `@netlify/blobs` and `./auth-cookie.js`; reuse its `req` helper and the
  `store` mock). Put them in the existing `progress.js POST sanitize`
  describe block, next to the "400s on malformed JSON body" row:
  - bodies `null`, `[]`, `5`, `"x"`, `true` each give 400 and
    `store.setJSON` is not called (use `it.each`);
  - an empty object `{}` still gives 204 and saves the plan default (the
    existing "falls back to the plan default start" row may already cover
    this; add only if it does not).

Out: the other functions, `sanitize` itself, the client page.

## Done when

- The new rows fail on the old code and pass on the new.
- `npm run build` and `npm test` pass; `npx prettier --check` passes on the
  files you touched.
