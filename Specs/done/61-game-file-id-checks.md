# 61: Game files: catch id changes that would orphan saved ticks

## Goal

Progress is saved by item id. Rename an id in `src/content/games/*.yaml` and its tick, note and pin are no
longer shown, with no warning. Also refuse the ids and keys the server would silently drop. These files are edited
whenever Brendan is stuck in a game, so a slip is likely.

## True today

- Nothing compares ids with an earlier version (read: `src/content.config.ts`).
- The schema takes any string as `stats[].key`. Run against `game-progress.js`: a stat key `"bad key"` is
  dropped on save with a 204. `slug` is also any string, but the server answers 400 unless it matches
  `/^[a-z0-9-]{1,40}$/`, so such a game could never load or save.
- Not checked either: two regions with the same id (custom items are stored by region id), ids in
  `hud.inventory.order` that do not exist, and a `stat` in `hud.counters` or `hud.readouts` that is not in
  `stats`.

## In

- New `src/components/games/gameRules.js`: pure `gameProblems(game)` returning a list of messages. Move the four
  existing checks from `superRefine` into it with the same texts (duplicate item id, unknown kind, unknown hud
  kind, unknown route item), and add the five above. `content.config.ts` calls it and adds one issue per message.
  Every optional part may be missing.
- New `src/content/games/saved-ids.json`: `{ "<slug>": ["<item id>", ...] }` in file order. Today that is 56 ids
  for `elden-ring` and 123 for `metroid-prime-remastered`.
- New `src/components/games/savedIds.test.js`: read each YAML file as text. In these files, region ids are at two
  spaces (`  - id: x`) and item ids at six (`      - id: x`); collect the item ids with a regular expression. Do not
  import a YAML package: it is not a direct dependency. Compare both ways:
  - in the JSON but not in the YAML: "Item id X is gone from <slug>. Saved ticks and notes for it will not show.
    Put the id back, or remove it from saved-ids.json if that is intended."
  - in the YAML but not in the JSON: "Add X to saved-ids.json."
- `CLAUDE.md` "Game tracker notes": one line saying that ids must not be renamed, and that new ids go in
  `saved-ids.json`.

## Out

Changing any YAML file, moving saved progress, the server.

## Tests

`gameRules.test.js`: a minimal valid game gives `[]`; one row per rule, each giving exactly its message; a game
with no `hud`, `route` or `stats` does not throw. Check the id guard by hand: rename one id in a YAML file, see the
test fail with the first message, and undo it.

## Done when

- `npm run build` and `npm test` pass; `npx prettier --check` passes on the
  files you touched.
- The build still accepts both game files unchanged.
