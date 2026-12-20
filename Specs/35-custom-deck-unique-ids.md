# 35: Heads Up custom decks: never give two decks the same id

## Goal

`src/components/headsup/customDecks.js` line 51 builds the id as
`"custom-" + Date.now()`. Two decks saved in the same millisecond get the same
id (a share-link import that saves right after a manual save, or a double tap
on Save). `deleteCustomDeck(id)` (line 62) then deletes both, and the picker
uses `deck.id` as a list key. Saved ids must keep their format
(`custom-<number>`) because existing stored decks and share links use them.

Surface: pure module `src/components/headsup/customDecks.js`; tests extend
`src/components/headsup/customDecks.test.js` (it stubs `localStorage` with a
Map-backed fake and already has `createCustomDeck` rows; read it first).

## Scope

In:

- In `createCustomDeck`, build the id from `Date.now()` as now, then while
  any deck in `loadCustomDecks()` already has that id, add 1 to the number
  and try again (so ids stay `custom-<number>`). Load the existing decks once
  before building the id; keep `[...existing, deck]` for the save.
- Fix the comment on line 3 only if it becomes wrong (it should still say
  `custom-<timestamp>`; adding "made unique" is enough).
- Tests: with `Date.now` stubbed to a fixed value (`vi.spyOn(Date, "now")`),
  two `createCustomDeck` calls give two different ids, both still match
  `/^custom-\d+$/`; `deleteCustomDeck(first.id)` leaves the second deck in
  `loadCustomDecks()`; a different `Date.now` value still gives
  `custom-<that value>` unchanged (format kept); `importCustomDeck` of two
  different decks in the same stubbed millisecond keeps both.

Out: `isValidDeck` rules (see `Specs/draft-custom-deck-validation.md`),
`CategoryPicker.jsx`, `deckShare.js`, the storage key.

## Done when

- The same-millisecond row fails on the old code and passes on the new.
- `npm run build` and `npm test` pass; `npx prettier --check` passes on the
  files you touched.
