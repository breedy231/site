# 45: Keep a daily copy of saved progress before it is overwritten

Project A (saved progress cannot be lost), step 1 of 8. See `Specs/README.md`.

## Goal

A bad save replaces the only copy of a game's or the Spanish plan's progress.
Keep one copy per day, so there is always something to go back to.

## True today

`game-progress.js` (`handleWrite`) and `progress.js` (POST) call `setJSON`
over the stored record. Nothing keeps the old one. Run on this commit:
`PUT ?game=elden-ring` with the body `{}` answers 204 and stores
`{ stats: {}, done: {}, notes: {}, pin: null, custom: {}, closed: {} }`, so a
client bug that sends an empty state erases every tick, note and custom item.

## In

- New `netlify/functions/lib/progress-backups.js`:
  - Its own store: `getStore({ name: "progress-backups", consistency:
"strong" })`. Never write backups to `game-tracker` or `lang-plan`.
  - `backupPrefix(kind, key)` gives `<kind>/<key>/`. `kind` is `game` or
    `lang`; `key` is the blob key of the record (`elden-ring`, `spanish`,
    `progress`).
  - `backupBeforeSave({ kind, key, record, now })`. `record` is what is stored
    now, before the save. `null`/`undefined`: do nothing. Else
    `setJSON(prefix + "YYYY-MM-DD", record, { onlyIfNew: true })` with the UTC
    date of `now`. So the day's first save keeps the state from before it, and
    later saves that day change nothing.
  - The write answers `{ modified }`. Only when `modified` is true, prune:
    `list({ prefix })`, sort the keys, delete all but the 30 last. Only delete
    keys that start with the prefix followed by a date (`\d{4}-\d{2}-\d{2}`).
  - It never throws. A failure is logged with
    `console.error("Progress backup failed:", error)`, with no record content.
- Both functions, after auth and all body checks and just before `setJSON`:
  read the stored record, call `backupBeforeSave`, then save as today. Open the main
  store once, before the extra read and outside its `try`: if opening fails, answer
  500 as today (an existing test pins this). If the extra read throws, log it and
  still save. The user's save must not depend on
  the backup.

## Out

Restoring (spec 46), the client, the steam cache entries, `sanitize`, any
change to status codes or to the stored records.

## Tests

- New `lib/progress-backups.test.js` with a Map-backed fake store that supports
  `onlyIfNew`, `list` and `delete`. The real answers, checked against the
  package's local server: `{ etag, modified: true }`, `{ modified: false }`, and
  `{ blobs: [{ key, etag }], directories: [] }`. Rows: first save of a day
  copies the old record; the second leaves it; the next day adds a key; 31 days
  leaves the newest 30; `elden-ring` pruning never touches `elden-ring-2`; a key
  under the prefix that is not a date is not deleted; nothing stored writes
  nothing; a rejecting `setJSON`, `list` or `delete` does not throw.
- In `game-progress.test.js` and `progress.test.js`: a save over a stored record
  hands the OLD record to the backup store and the new one to the main store; a
  rejecting backup store, or a rejecting pre-save read, still gives 204; a 400,
  401 or 413 makes no backup. Make the `getStore` mock return a second fake for
  the name `progress-backups`; keep existing assertions unchanged.

## Done when

- `npm run build` and `npm test` pass; `npx prettier --check` passes on the
  files you touched.
- `CLAUDE.md` (Serverless Functions) has one line on the backup store: name,
  key format, 30 copies.
