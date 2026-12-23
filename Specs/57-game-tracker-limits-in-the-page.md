# 57: Game tracker: stop at the server's limits instead of losing text

## Goal

The server shortens long values and still answers 204, and the page has no limits. The page
shows the full text until the next reload; then the rest is gone.

## True today

Run against `game-progress.js`: a 2500-character note is stored as 2000; the stat
`"11111111111111111111"` as 16 characters; a 250-character custom item name as 200; of 101 custom
items in a region, 100 are kept, so the newest is lost. The answer is 204 each time.
`ChecklistItem.jsx`, `StatFields.jsx` and `AddItemForm.jsx` have no `maxLength`.

## In

- New `netlify/functions/lib/progress-limits.js` with constants only and no imports:
  `MAX_NOTE = 2000`, `MAX_STAT = 16`, `MAX_CUSTOM_NAME = 200`, `MAX_CUSTOM_PER_REGION = 100`.
  `game-progress.js` uses them in place of its numbers (same values), and the page imports the same
  file, so the two cannot drift apart.
- `maxLength` on the note text area, the stat inputs and the "Add an item" input.
  (`maxLength` and `slice` both count UTF-16 units, so they agree.)
- A region with 100 custom items: the add form is disabled in the same way as without a key, with the
  placeholder "List is full (100 items)". Pass `full` to `AddItemForm` from
  `GameTracker.jsx`. `RegionSection.jsx` has its own inline add form and does not use
  `AddItemForm`: give it the same `maxLength`, disabled state and placeholder.
- A pure `canAddCustom(custom, regionId)` in `selectors.js` decides this. The add handler in
  `GameTracker.jsx` also checks it.

## Out

Raising limits, the 64 KB body limit (it already gives a visible error), a character counter, changing
what the server does with long values.

## Tests

`selectors.test.js`: 99 can add, 100 and 101 cannot, an unknown region can. `game-progress.test.js`:
the existing limit rows pass unchanged, and a value exactly at each limit is stored whole.

## Done when

- `npm run build` and `npm test` pass; `npx prettier --check` passes on the
  files you touched.
