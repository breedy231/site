# 58: Heads Up: do not throw away a typed deck when it could not be saved

## Goal

If the browser refuses to store a new deck (storage full or blocked), the form closes as if it worked
and the typed words are gone. An import says "Added" for a deck that was not saved.

## True today

Run with a `localStorage` whose `setItem` throws: `createCustomDeck("T", ["a", "b"])` returns a deck
with an id, and `loadCustomDecks()` then gives `[]`. `saveCustomDecks` swallows the error.
`CategoryPicker.jsx` `handleSaveDeck` ignores the result and closes the form. `handleImportDeck` closes
the prompt, clears the link from the address bar and shows `Added "T"`.

## In

- `src/components/headsup/customDecks.js`: `saveCustomDecks` returns `true` or `false`.
  `createCustomDeck` returns the deck, or `null` if it was not stored. `importCustomDeck` returns
  `{ deck: null, alreadySaved: false }` in that case. `deleteCustomDeck` returns the decks really stored
  afterwards (`loadCustomDecks()`), so a failed delete does not hide a deck that comes back later. None of
  them throws.
- `CategoryPicker.jsx`:
  - save failed: keep the form open with its text, and show the existing toast with
    "Couldn't save the deck. This browser's storage is full or blocked."
  - import failed: keep the prompt open and the link in the address bar, and show the same toast. Check
    that the toast (`z-50`) shows above the prompt (`z-40`).
  - Success is unchanged.

## Out

`isValidDeck` and hiding damaged decks (decided, see `Specs/README.md`), the storage key, sharing, best
scores.

## Tests

`customDecks.test.js`: with a throwing `setItem`, create gives `null` and import gives `deck: null`; a
failed delete returns the deck still stored; an already saved deck still gives `alreadySaved: true` when
`setItem` throws (nothing needs writing); the existing "does not throw" row still passes. The first three
fail before the change.

## Done when

- `npm run build` and `npm test` pass; `npx prettier --check` passes on the
  files you touched.
