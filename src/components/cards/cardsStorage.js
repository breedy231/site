// Storage for the /cards leaderboard (localStorage key `cards-tracker-v1`).
//
// The saved text is user data and may be damaged, and a second tab may have
// saved since this one loaded. So a change never writes the state this tab
// holds: it reads the stored text again, applies the unsaved changes on top,
// and writes that. Damaged text is kept under `<key>-damaged-<ms>` first.
// Nothing in here throws.

export const STORAGE_KEY = "cards-tracker-v1"

export const DEFAULT_STATE = {
  players: { a: "Brendan", b: "Scott" },
  // leaderboard[gameId] = { a: winsForPlayerA, b: winsForPlayerB, played }
  leaderboard: {},
}

function freshDefaults() {
  return {
    players: { ...DEFAULT_STATE.players },
    leaderboard: {},
  }
}

function isPlainObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function has(object, key) {
  return Object.prototype.hasOwnProperty.call(object, key)
}

// Returns a new leaderboard with one win added; the input is not changed.
// A missing row or count is 0.
export function addWin(leaderboard, gameId, winnerKey) {
  const row = has(leaderboard, gameId) ? leaderboard[gameId] : undefined
  const a = row?.a || 0
  const b = row?.b || 0
  const played = row?.played || 0
  return {
    ...leaderboard,
    [gameId]: {
      a: a + (winnerKey === "a" ? 1 : 0),
      b: b + (winnerKey === "b" ? 1 : 0),
      played: played + 1,
    },
  }
}

// A count is a whole number of 0 or more. Returns { value, ok }: a numeric
// string such as "3" is turned into a number (not ok); other bad values give 0.
function cleanCount(raw) {
  if (Number.isInteger(raw) && raw >= 0) return { value: raw + 0, ok: true }
  if (typeof raw === "string" && /^\d{1,15}$/.test(raw)) {
    return { value: Number(raw), ok: false }
  }
  return { value: 0, ok: false }
}

// Never throws. Returns { state, damaged }. Missing or empty text gives the
// defaults and is not damaged. Anything the page would have to guess at is
// damaged; the good parts are kept.
export function cleanCards(text) {
  const state = freshDefaults()
  if (text === null || text === undefined || text === "") {
    return { state, damaged: false }
  }
  let parsed
  try {
    parsed = JSON.parse(text)
  } catch {
    return { state, damaged: true }
  }
  if (!isPlainObject(parsed)) return { state, damaged: true }

  let damaged = false

  if (has(parsed, "players")) {
    if (isPlainObject(parsed.players)) {
      for (const key of ["a", "b"]) {
        if (!has(parsed.players, key)) continue
        const name = parsed.players[key]
        if (typeof name !== "string") damaged = true
        else if (name !== "") state.players[key] = name
      }
    } else {
      damaged = true
    }
  }

  if (has(parsed, "leaderboard")) {
    if (isPlainObject(parsed.leaderboard)) {
      const entries = []
      for (const id of Object.keys(parsed.leaderboard)) {
        const raw = parsed.leaderboard[id]
        if (!isPlainObject(raw)) {
          damaged = true
          continue
        }
        const row = { a: 0, b: 0, played: 0 }
        for (const field of ["a", "b", "played"]) {
          if (!has(raw, field)) continue
          const count = cleanCount(raw[field])
          row[field] = count.value
          if (!count.ok) damaged = true
        }
        entries.push([id, row])
      }
      // fromEntries defines own properties, so an id like "__proto__" is safe.
      state.leaderboard = Object.fromEntries(entries)
    } else {
      damaged = true
    }
  }

  return { state, damaged }
}

function applyChange(fn, state) {
  try {
    return { state: fn(state), ok: true }
  } catch {
    return { state, ok: false }
  }
}

// getStorage: () => Storage (called inside try; reading localStorage can throw)
// clean: text => { state, damaged }
// Creating the store reads and cleans the stored text and writes nothing.
export function createStore(getStorage, key, clean) {
  let state
  try {
    state = clean(getStorage().getItem(key)).state
  } catch {
    state = clean(null).state
  }
  // Changes not yet written. They go out again with the next change.
  let pending = []

  function getState() {
    return state
  }

  // fn: pure state => state. Returns { state, saved }.
  function change(fn) {
    pending.push(fn)

    let storage
    let text
    try {
      storage = getStorage()
      text = storage.getItem(key)
    } catch {
      // Cannot read: never write. The earlier changes are already in `state`.
      const result = applyChange(fn, state)
      if (!result.ok) pending.pop()
      else state = result.state
      return { state, saved: false }
    }

    const cleaned = clean(text)
    let next = cleaned.state
    pending = pending.filter(pendingFn => {
      const result = applyChange(pendingFn, next)
      if (result.ok) next = result.state
      return result.ok
    })
    state = next

    let copyKey = null
    if (cleaned.damaged) {
      try {
        let stamp = Date.now()
        while (storage.getItem(`${key}-damaged-${stamp}`) !== null) stamp++
        copyKey = `${key}-damaged-${stamp}`
        storage.setItem(copyKey, text)
      } catch {
        // No copy, so the damaged text must not be overwritten.
        if (copyKey !== null) {
          try {
            storage.removeItem(copyKey)
          } catch {
            // nothing more to do
          }
        }
        return { state, saved: false }
      }
    }

    try {
      storage.setItem(key, JSON.stringify(next))
    } catch {
      if (copyKey !== null) {
        try {
          storage.removeItem(copyKey)
        } catch {
          // leave the extra copy; the original is still in place
        }
      }
      return { state, saved: false }
    }

    pending = []
    return { state, saved: true }
  }

  return { getState, change }
}
