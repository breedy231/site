# 49: Game tracker: describe each change as data, not as a function

Project A, step 5 of 8. Needs spec 48.

## Goal

To put a change on top of a newer record from the server (spec 51), the page must
know WHAT changed. Today `GameTracker.jsx` passes functions, and `toggleFlag`
flips whatever is there: run again on a record where the item is already ticked, it
would un-tick it.

## In

- New `src/components/games/progressEdits.js`, pure:

| edit                                    | effect on the record                                              |
| --------------------------------------- | ----------------------------------------------------------------- |
| `{ type: "done", id, value }`           | true sets `done[id] = true`, false removes the key                |
| `{ type: "complete", id }`              | `done[id] = true`; `pin` becomes `null` only if it was `id`       |
| `{ type: "pin", id }`                   | `pin = id` (`null` clears it)                                     |
| `{ type: "note", id, value }`           | `notes[id] = value`                                               |
| `{ type: "stat", key, value }`          | `stats[key] = value`                                              |
| `{ type: "closed", id, value }`         | as `done`, on `closed`                                            |
| `{ type: "addCustom", regionId, item }` | appends `item` unless that region already has an item with its id |

- `applyEdit(state, edit)` returns a new state and never changes its input. An
  unknown type returns the same state. `applyEdits(state, edits)` folds. Applying
  an edit twice gives the same result as once.
- `addEdit(edits, edit)`: a new edit of the same type for the same id or key
  replaces the older one and goes to the end. `complete` and `addCustom` are only
  appended. This keeps typing in a note from growing the list by a line per key
  press.
- `progressSync.update(edit)` takes an edit and applies it. It still sends the whole
  state, exactly as after spec 48. Do not keep an edit list in the sync module yet.
- `GameTracker.jsx`: every handler builds an edit. Work out the new value from what
  is on screen (`value: !state.done[id]`; pin: `id: state.pin === id ? null : id`).
  The custom item (`c${Date.now()}`, kind `area`) is built in the handler, so
  replaying it keeps its id. Remove `toggleFlag`.

## Out

The server, markup, texts, the saved shape.

## Tests

`progressEdits.test.js`: each row of the table; frozen input is not changed; each
edit applied twice; `complete` keeps a pin on another item; `addEdit` with 20 note
edits for one id leaves one, and keeps edits for other ids in order; `done: true`
then `done: false` ends un-ticked. Adapt the sync tests to pass edits. Except for
that, their expectations stay as they are.

## Done when

- `npm run build` and `npm test` pass; `npx prettier --check` passes on the
  files you touched.
- `grep -rn "update(prev" src/components/games` finds nothing.
