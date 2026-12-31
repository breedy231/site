// Changes to a game record, described as data. The page builds an edit from
// what is on screen; `applyEdit` puts it on a record. Edits say what the state
// should become (not "flip it"), so applying one twice gives the same result
// as once, and an edit can be put on top of a newer record from the server.
//
//   { type: "done", id, value }          done[id] = true, or the key removed
//   { type: "complete", id }             done[id] = true; pin cleared if it was id
//   { type: "pin", id }                  pin = id (null clears it)
//   { type: "note", id, value }          notes[id] = value
//   { type: "stat", key, value }         stats[key] = value
//   { type: "closed", id, value }        as "done", on `closed`
//   { type: "addCustom", regionId, item } append item unless its id is there
//   { type: "removeCustom", regionId, id } take an added item out, with its
//                                        tick, note and pin. Only ever an item
//                                        in that region's `custom` list: a YAML
//                                        id or an unknown id changes nothing.

const withFlag = (map = {}, id, value) => {
  const next = { ...map }
  if (value) next[id] = true
  else delete next[id]
  return next
}

// Returns a new state; never changes `state`. An unknown type returns `state`.
export function applyEdit(state, edit) {
  switch (edit?.type) {
    case "done":
      return { ...state, done: withFlag(state.done, edit.id, edit.value) }
    case "complete":
      return {
        ...state,
        done: withFlag(state.done, edit.id, true),
        pin: state.pin === edit.id ? null : state.pin,
      }
    case "pin":
      return { ...state, pin: edit.id }
    case "note":
      return { ...state, notes: { ...state.notes, [edit.id]: edit.value } }
    case "stat":
      return { ...state, stats: { ...state.stats, [edit.key]: edit.value } }
    case "closed":
      return { ...state, closed: withFlag(state.closed, edit.id, edit.value) }
    case "addCustom": {
      const list = state.custom?.[edit.regionId] ?? []
      if (list.some(item => item.id === edit.item.id)) return state
      return {
        ...state,
        custom: { ...state.custom, [edit.regionId]: [...list, edit.item] },
      }
    }
    case "removeCustom": {
      const list = state.custom?.[edit.regionId]
      if (!list || !list.some(item => item.id === edit.id)) return state
      const rest = list.filter(item => item.id !== edit.id)
      const custom = { ...state.custom }
      if (rest.length) custom[edit.regionId] = rest
      else delete custom[edit.regionId]
      const done = { ...state.done }
      delete done[edit.id]
      const notes = { ...state.notes }
      delete notes[edit.id]
      return {
        ...state,
        custom,
        done,
        notes,
        pin: state.pin === edit.id ? null : state.pin,
      }
    }
    default:
      return state
  }
}

export const applyEdits = (state, edits) => edits.reduce(applyEdit, state)

// Types that only ever append: two of them are two different changes.
const APPEND_ONLY = new Set(["complete", "addCustom"])

// Adds `edit` to a list of edits. A newer edit of the same type for the same id
// (or stat key) replaces the older one and goes to the end, so typing in a note
// does not add a line per key press. Returns a new list.
export function addEdit(edits, edit) {
  if (APPEND_ONLY.has(edit.type)) return [...edits, edit]
  const target = edit.type === "stat" ? edit.key : edit.id
  return [
    ...edits.filter(old => {
      const oldTarget = old.type === "stat" ? old.key : old.id
      return !(old.type === edit.type && oldTarget === target)
    }),
    edit,
  ]
}
