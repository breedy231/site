# 75: Heads Up: say when a deck could not be deleted

Surface: React island `/headsup`.

## Goal

A delete that the browser refuses is not silent, and failure messages stay long enough to read.

## True today (read)

`deleteCustomDeck` returns the decks really stored, but `CategoryPicker.jsx` `handleDeleteDeck` ignores whether the
deck is still there: it just stays in the list. Every toast lasts `TOAST_MS = 2200`, including the 68-character
save failure.

## In

- `headsup/customDecks.js`: `tryDeleteCustomDeck(id)` returning `{ decks, deleted }`, where `deleted` is false if a
  deck with that id is still stored. Keep `deleteCustomDeck` as it is. Do not change what is written to storage
  (the damaged-text copy of spec 64 stays).
- `CategoryPicker.jsx` uses it and on failure shows "Couldn't delete the deck. This browser's storage is full or
  blocked."
- Failure toasts (save, delete, import errors, share failures) last 5000 ms and use `role="alert"`; "Link copied",
  "Added ..." and "already in your decks" stay as now.
- In `NIGHT_TODOS.md`, remove the "failed deck delete" line. Shorten the `TOAST_MS 2200` line to what stays
  open: an inline error inside `ImportDeckPrompt` (the dark toast is hard to see on the scrim in light mode).

## Out

Toast colours, inline errors in the import prompt, the confirm step.

## Tests

`customDecks.test.js`: delete works; `setItem` throwing gives `deleted: false` and both decks; an unknown id gives
`deleted: true` and changes no deck.

## Done when

- `npm run build` and `npm test` pass; `npx prettier --check` passes on the files you touched.
- This file is moved to `Specs/done/`.
