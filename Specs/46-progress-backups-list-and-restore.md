# 46: List and restore the daily copies of saved progress

Project A, step 2 of 8. Needs spec 45.

## Goal

Copies nobody can put back are no use. Give the owner a way to see and restore
one with a single request. No page or button.

## In

Extend the two existing functions (no new function, so no redirect is needed).

| request                                         | answer                                                           |
| ----------------------------------------------- | ---------------------------------------------------------------- |
| `GET game-progress?game=<slug>&backups=1`       | 200 `{ backups: [<name>, ...] }`, newest first                   |
| `GET game-progress?game=<slug>&backup=<name>`   | 200 with that copy, 404 `{ error: "No such backup" }` if missing |
| `POST game-progress?game=<slug>&restore=<name>` | 200 `{ restored: <name> }`                                       |

The same three on `progress.js` with `?plan=`.

- A name is `YYYY-MM-DD`, or `YYYY-MM-DD-before-restore-<ms since epoch>`.
  Anything else is 400 `{ error: "Bad backup name" }` before the store is read.
- Auth. Game: all three need the write key, checked exactly as `handleWrite` does
  it (503, 401). The plain `GET ?game=` stays public. Lang: the cookie check at
  the top already covers them.
- Restore order:
  1. Read the copy. Missing: 404, nothing written.
  2. Save the current record as `<today>-before-restore-<ms>`. Unlike a daily
     backup, a failure here stops the restore: 500
     `{ error: "Failed to restore" }`, main record untouched. A failed read of the
     current record is the same 500. Nothing stored now: skip this copy. Write with
     `onlyIfNew`; if `modified` is false (two restores in one millisecond), add 1 to
     the ms and try again.
  3. Pass the copy through the function's own `sanitize` and save it. For a game,
     stamp a new `updatedAt` (spec 50 needs this to notice the change).
- The restore branch does not read a request body.
- Names starting with a date sort correctly, so spec 45's pruning covers the
  `before-restore` copies. Its date pattern must accept them.
- The new helpers live in `lib/progress-backups.js`.

## Out

Any UI, changes to normal reads and writes, restoring part of a record.

## Tests

In the two function test files. Each row fails today (the parameters are
ignored): list order; list with no copies gives `[]`; read one; 404; bad names
(`../x`, `2026-1-5`, empty string) give 400 with no store call; missing and wrong
key give 401 for all three game requests; restore writes the before-restore copy
and then the record; a rejecting before-restore write gives 500 and leaves the
main record alone; restoring twice, then restoring the before-restore copy,
brings the first record back; a plain public `GET ?game=` needs no key.

## Done when

- `npm run build` and `npm test` pass; `npx prettier --check` passes on the
  files you touched.
- `CLAUDE.md` shows the three requests, and says to reload any open tracker tab
  after a restore, because an old tab can still save over it.
