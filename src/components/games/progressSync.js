// Load and save logic for the game tracker, kept out of the React hook so it
// can be tested without a DOM. `useProgress.js` wires it to React state.

const SAVE_DEBOUNCE_MS = 300

export const EMPTY_STATE = {
  stats: {},
  done: {},
  notes: {},
  pin: null,
  custom: {},
  closed: {},
}

export const normalize = raw => ({
  stats: raw?.stats ?? {},
  done: raw?.done ?? {},
  notes: raw?.notes ?? {},
  pin: raw?.pin ?? null,
  custom: raw?.custom ?? {},
  closed: raw?.closed ?? {},
})

// onStatus(status, error): `error` is undefined when the error text should be
// left alone, null when it should be cleared, a string when it is set.
export function createProgressSync({
  url,
  fetchFn = (...args) => fetch(...args),
  getKey,
  onState,
  onStatus,
  onKeyRejected,
}) {
  let state = EMPTY_STATE
  let loaded = false
  let dirty = false
  let timer = null
  // Bumped by load() and stop(): an answer from an older load is ignored.
  let loadGeneration = 0

  const save = (payload, keepalive = false) => {
    const writeKey = getKey()
    if (!writeKey) return Promise.resolve()
    dirty = false
    onStatus("saving")
    return fetchFn(url, {
      method: "PUT",
      keepalive,
      headers: {
        "Content-Type": "application/json",
        "X-Tracker-Key": writeKey,
      },
      body: JSON.stringify(payload),
    })
      .then(res => {
        if (res.status === 401) {
          onKeyRejected()
          onStatus("error", "Write key rejected. Unlock again.")
          return
        }
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        onStatus("saved", null)
      })
      .catch(err => {
        onStatus("error", `Save failed: ${err.message}`)
      })
  }

  const load = () => {
    const generation = ++loadGeneration
    return fetchFn(url)
      .then(res => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        return res.json()
      })
      .then(data => {
        if (generation !== loadGeneration) return
        state = normalize(data)
        loaded = true
        onState(state)
        onStatus("idle")
      })
      .catch(err => {
        if (generation !== loadGeneration) return
        onStatus("error", `Could not load progress: ${err.message}`)
      })
  }

  const update = fn => {
    if (!getKey() || !loaded) return
    state = fn(state)
    dirty = true
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => {
      timer = null
      save(state)
    }, SAVE_DEBOUNCE_MS)
    onState(state)
  }

  // Send a waiting save at once (page hidden: phone lock, tab switch).
  const flush = () => {
    if (!dirty || !getKey()) return Promise.resolve()
    if (timer) {
      clearTimeout(timer)
      timer = null
    }
    return save(state, true)
  }

  // Test the key by writing the current state back, but never before the
  // initial load has landed (would wipe the stored record).
  const verifyKey = () => {
    if (!loaded) return Promise.resolve()
    return save(state)
  }

  // A late load answer is ignored; a pending save still runs.
  const stop = () => {
    loadGeneration++
  }

  return { load, update, flush, verifyKey, getState: () => state, stop }
}
