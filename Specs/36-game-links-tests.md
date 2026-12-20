# 36: Tests for the game link builder (`links.js`)

## Goal

`src/components/games/links.js` builds the map and wiki links on every
checklist row (`ChecklistItem.jsx` calls `buildLink`) from the templates in
the game YAML (`{q}` and `{q+}`). It has no tests; `kinds.js` and
`selectors.js` next to it do. Its name-trimming (`queryName`, cuts at " — ",
" (", " →", " + ") and encoding are easy to break, and two edge cases are
untested and possibly wrong:

- `queryName(undefined)` / `buildLink(t, undefined)` throws (`name.indexOf`),
  which would crash the checklist for an item with a missing `name`.
- `String.replace` with a string pattern changes only the FIRST `{q}` or
  `{q+}`, so a template that uses the placeholder twice leaves a literal
  `{q}` in the link.

Surface: pure module, vitest default node env.

## Scope

In:

- New `src/components/games/links.test.js`. Rows: `queryName` trims at each
  separator (use real item names in the YAML under `src/content/games/` as
  inspiration, for example a name with " — " and one with " (" ), cuts at the
  EARLIEST separator when several are present, trims whitespace, leaves a
  plain name unchanged, and does not cut when a separator is at index 0.
  `buildLink`: `null`/`""` template gives `null`; `{q}` is percent-encoded
  (spaces, `&`, `'`, non-ASCII such as "é"); `{q+}` joins words with `+` and
  a literal `+` in the name stays `+`; a template with neither placeholder
  comes back unchanged; the wiki templates in the two real YAML files
  (read `links:` from `src/content/games/*.yaml` and copy the template text
  into the test as strings, do not parse YAML) produce the expected URL for
  one sample name each.
- Fix both edge cases with the smallest change: in `queryName`, return `""`
  when `name` is not a string; in `buildLink`, replace ALL occurrences of
  `{q+}` and `{q}` (`replaceAll`). A non-string or empty name gives a link
  built from the empty query (no throw). Existing outputs for normal inputs
  must not change. Add rows for both fixes.

Out: `ChecklistItem.jsx`, the YAML files, the schema in `content.config.ts`.

## Done when

- The two edge-case rows fail on the old code and pass on the new.
- `npm run build` and `npm test` pass; `npx prettier --check` passes on the
  files you touched.
