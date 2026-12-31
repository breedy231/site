# 84: Game tracker: remove an item you added

Surface: React island (`src/components/games/`).

## Goal

A typo in "Add an item" can be taken out again, instead of staying for good and counting in the totals.

## True today (read)

`progressEdits.js` has `addCustom` only. Added items live in `state.custom[regionId]` and are listed by both
`RegionSection` (full checklist) and `GameTracker`'s `renderDetail` / `renderItem`.

## In

Decided 2026-12-28: yes, with a confirm.

- New edit `{ type: "removeCustom", regionId, id }` in `applyEdit`. If `id` is not in `state.custom[regionId]`,
  return `state` itself. Otherwise remove that item (drop the region key if its list becomes empty), delete
  `done[id]` and `notes[id]`, and set `pin` to null only if it is `id`. Add it to the comment table. It is not
  in `APPEND_ONLY`.
- `ChecklistItem` gets an optional `onRemove`. When it is given and `canWrite` is true, show a "remove" text
  button in the badge row with `aria-label="Remove <name>"`. Pass it only for items in
  `state.custom[regionId]`, both from `RegionSection` and from `renderItem`.
- The tap runs `window.confirm('Remove "<name>"? Its tick and note go too.')`. A no changes nothing.
- A detail panel of type `item` for the removed id is closed (`setFocus(null)`).

## What is never lost

- Items from the game YAML, and their ticks and notes, can never be removed: the edit does nothing for an id
  that is not in that region's `custom` list.
- Other added items, `stats`, `closed`, and ticks, notes and pin for other ids stay as they are.
- Nothing is removed without a yes. The server's daily copy holds only the state before the day's first save,
  so it is not a full safety net: keep the confirm.

## Out

Renaming, undo, `netlify/functions/`, the storage format (no new field).

## Tests

`progressEdits.test.js`: removes item, tick, note and pin; everything listed under "never lost" is unchanged in
a mixed state; a YAML id, an unknown id and the wrong region each return the same object; applying twice equals
once; `addCustom` then `removeCustom` through `applyEdits` leaves no item.
`progressSync.test.js`: a removal answered with 409 is replayed on the newer record, which keeps the other
device's ticks, notes and added items.

## Done when

- `npm run build`, `npm run typecheck` and `npm test` pass; `npx prettier --check` passes on the files you touched.
- This file is moved to `Specs/done/`.
