# 64: Heads Up: keep a copy before a save drops unreadable decks

## Goal

Saving or deleting a deck must never destroy saved data that the game could not read.

## True today (read)

`headsup/customDecks.js`: `loadCustomDecks` gives `[]` for text that is not JSON or not a list, and leaves out
entries that fail `isValidDeck`. `createCustomDeck` and `deleteCustomDeck` then write that filtered list over
`headsupCustomDecks`. So one new deck after a damaged write replaces everything that was there.

## In

- In `saveCustomDecks`, before writing: read the stored text. If it is not empty and is not JSON, not a list,
  or holds any entry that fails `isValidDeck`, first store the exact text under
  `headsupCustomDecks-damaged-<Date.now()>`. If that key exists, raise the number until it is free: never
  write over an older copy.
- If reading the text or storing the copy throws, do not write: return `false`. The existing "could not save"
  paths then apply.
- If the copy was stored but the write of the decks throws, remove that new copy (the original is still in
  place) and return `false`. Otherwise each retry on a full phone adds one more copy.
- A clean list is saved as today, with no copy.

## Out

`isValidDeck` and which decks show (decided, see `Specs/README.md`), any restore screen, deleting copies.

## Tests

`customDecks.test.js`: invalid JSON, then create: the new deck is saved and one copy holds the old text
exactly. Same for a list with one bad entry, on create and on delete. A clean list makes no copy. A
`setItem` that throws only for the copy key: create returns `null` and the main key is unchanged. A
`setItem` that throws only for the main key: create returns `null`, the main key is unchanged and no copy is
left. A copy key that is already taken is not changed. Existing tests pass unchanged (add `removeItem` to the
fake storage).

## Done when

- `npm run build` and `npm test` pass; `npx prettier --check` passes on the files you touched.
- This file is moved to `Specs/done/`.
