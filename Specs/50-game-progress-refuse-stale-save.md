# 50: Game progress function: refuse a save based on an old copy

Project A, step 6 of 8. Server only; the page starts using it in spec 51.

## Goal

A page that has been open since yesterday saves its whole old state over what
another device saved since. Let the client say which version it started from, and
refuse the save if the stored one is newer.

## In (`netlify/functions/game-progress.js`)

- Optional request header `X-Base-Updated-At` on PUT and POST: the `updatedAt` of
  the record the client loaded, or `none` if that record had no `updatedAt`
  (nothing stored, or saved before the stamp existed).
- Without the header, everything stays as it is: unconditional save, 204. Tabs
  already open keep working.
- With the header, after auth and body checks:
  1. `getWithMetadata(game, { type: "json" })`. It gives `null` when nothing is
     stored, else `{ data, etag, metadata }`. The stored version is
     `data.updatedAt` if it is a string, else `none`.
  2. Header differs from the stored version: 409
     `{ error: "Progress changed on another device", current: <record or {}> }`.
     Nothing is written, no backup is made.
  3. Equal: back up (spec 45, using the record just read, no second read), then
     save with `{ onlyIfMatch: etag }`, or `{ onlyIfNew: true }` when nothing was
     stored. If a stored record comes without an etag, save without a condition.
  4. The save answers `{ modified: false }`: someone wrote in between. Read again
     and answer the 409 of step 2.
  5. Saved: 200 `{ updatedAt }` with the new stamp, not 204.
- A read or write that throws: the existing 500 answer.
- Both 200 and 409 carry `Cache-Control: no-store`.

I checked the conditional writes against the local server in `@netlify/blobs`: a
matching etag gives `{ etag, modified: true }`, a stale one `{ modified: false }`,
with no exception.

## Out

The client, `progress.js`, `sanitize`, the GET answer.

## Tests

In `lib/game-progress.test.js` (add `getWithMetadata` to the store fake): matching
header gives 200, the stamp in the answer equals the stored one, and `setJSON` gets
`onlyIfMatch`; old header gives 409 with the current record and no write to either
store; `none` with nothing stored uses `onlyIfNew`; `none` with an unstamped record
saves; `none` with a stamped record is 409; `{ modified: false }` gives 409 with the
re-read record; wrong key with the header is 401 and reads nothing; a rejecting
read is 500; all rows without the header pass unchanged.

## Done when

- `npm run build` and `npm test` pass; `npx prettier --check` passes on the
  files you touched.
- The comment at the top of `game-progress.js` describes the header.
