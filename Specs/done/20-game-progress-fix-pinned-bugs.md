# 20: Game progress: reject null/array bodies, clean `pin` and `stats`

## Goal

`lib/game-progress.test.js` pins three known bugs as `it.fails` (end of the
file, `describe("known bugs (expected failures)")`). Fix them in
`netlify/functions/game-progress.js` and turn the tests into plain `it`.

Surface: Netlify function. Prove it offline with the existing test file.

## Scope

In:

- `handleWrite`: after `JSON.parse`, if the result is not a plain object
  (`null`, an array, a string, a number), answer 400
  `{ error: "Bad request" }` and do not call `setJSON`.
- `sanitize`, `pin`: keep the string only if it matches `ID_RE`
  (`/^[A-Za-z0-9_-]{1,64}$/`), else `null`. `pin` is an item id; existing
  saved pins are ids, so valid data keeps loading.
- `sanitize`, `stats`: keep a value only if it is a string or a finite
  number (saved as `String(v).slice(0, 16)` as today). Drop objects, arrays,
  `null`, booleans. Existing numeric and string stats must save exactly as
  before (check the existing tests).
- `lib/game-progress.test.js`: change the three `it.fails` / `it.fails.each`
  blocks to `it` / `it.each`, and rename the `describe` to something like
  "rejects bad shapes". Function tests stay in `netlify/functions/lib/`.
- Delete the three `NIGHT_TODOS.md` lines that start
  `- netlify/functions/game-progress.js:`.

Out:

- Auth, size limit, `custom`, `notes`, `done`, `closed`, the client hook.
- `GET` behaviour. Old stored data is not migrated.

## Done when

- The three formerly failing tests pass as normal tests; all other tests in
  the file still pass untouched.
- `npm run build` and `npm test` pass; `npx prettier --check` passes on the
  files you touched.
