# 28: Heads Up custom decks: skip corrupt localStorage entries, and add tests

## Goal

`src/components/headsup/customDecks.js` `loadCustomDecks()` returns any parsed
array as-is. One bad entry (`null`, a number, a deck with no `words`, a
non-string `title`) crashes the whole picker: `CategoryPicker.jsx` reads
`deck.words.length` and `deck.title` for every custom deck (lines ~297, 309),
and `uniqueDeckTitle` / `importCustomDeck` call `deck.title.toLowerCase()` and
`deck.words.every`. `/headsup` is a public page, and the saved decks are the
user's own data, so loading must never throw. The module has no tests.

Surface: pure module `src/components/headsup/customDecks.js` (no DOM; tests use
a fake `localStorage`).

## Scope

In:

- `customDecks.js`: make `loadCustomDecks()` keep only valid entries: a plain
  object with a non-empty string `id`, non-empty string `title`, and `words`
  an array of strings. Drop the rest silently (do not rewrite storage on
  read). Keep the order, and keep the existing fields on valid decks
  untouched (`emoji`, `custom`). Keep the existing never-throws behaviour for
  missing key, invalid JSON, non-array JSON, and `localStorage` access that
  throws. Storage key `headsupCustomDecks` must not change (saved data must
  keep loading).
- New `src/components/headsup/customDecks.test.js` next to the module (vitest
  default node env: use `vi.stubGlobal("localStorage", fake)` with a small
  Map-backed fake exposing `getItem`/`setItem`, and `vi.unstubAllGlobals()`
  in `afterEach`). Rows:
  - empty, invalid JSON, `{}` and `"x"` JSON all give `[]`;
  - a `localStorage` whose `getItem` throws gives `[]`;
  - a mixed array (`null`, `5`, deck without words, deck with `words: [1]`,
    deck with empty title, two valid decks) gives exactly the two valid ones,
    in order;
  - `createCustomDeck` saves and a later `loadCustomDecks` returns it;
    `setItem` throwing does not throw (use `vi.useFakeTimers` or a stubbed
    `Date.now` for the id);
  - `deleteCustomDeck` removes by id and returns the rest;
  - `uniqueDeckTitle`: free title unchanged; "Pub Quiz" -> "Pub Quiz (2)" ->
    "(3)"; case-insensitive clash; a 40-character title still fits
    `MAX_TITLE_LENGTH` after the suffix;
  - `importCustomDeck`: new deck saved with `alreadySaved: false`; same title
    and words again gives `alreadySaved: true` and no second copy; same title
    with different words gets the "(2)" title.

Out: `CategoryPicker.jsx`, `deckShare.js` (`SHARE_VERSION` unchanged), the deck
format, any visual change.

## Done when

- The mixed-array row fails on the old code and passes on the new.
- `npm run build` and `npm test` pass; `npx prettier --check` passes on the
  files you touched.
