// Load and save logic for the game tracker, kept out of the React hook so it
// can be tested without a DOM. `useProgress.js` wires it to React state.

import { addEdit, applyEdits } from "./progressEdits"

const SAVE_DEBOUNCE_MS = 300
// Waits after a failed save that may work later (network, 5xx, 429): the
// last one repeats for as long as the page is open.
const RETRY_DELAYS_MS = [5000, 15000, 60000]
// A failed first load waits the same way.
const LOAD_RETRY_DELAYS_MS = RETRY_DELAYS_MS
// A tab shown again loads the record if the last load or save is older than this.
const REFRESH_AFTER_MS = 30000
// A load or save with no answer by then is aborted and counts as a network error.
const REQUEST_TIMEOUT_MS = 15000
// Browsers refuse `keepalive` when the bodies in flight add up to 64 KB.
const KEEPALIVE_MAX_BYTES = 60000
// This many 409s in a row count as a failed save (the spec 48 retry waits apply).
const MAX_CONFLICTS = 3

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

// Runs `run(signal)` and gives up after REQUEST_TIMEOUT_MS: the request is
// aborted and the promise rejects, even if the fetch ignores the signal.
const withTimeout = run =>
  new Promise((resolve, reject) => {
    const controller = new AbortController()
    const timeout = setTimeout(() => {
      controller.abort()
      reject(new Error("timed out"))
    }, REQUEST_TIMEOUT_MS)
    new Promise(start => start(run(controller.signal))).then(
      value => {
        clearTimeout(timeout)
        resolve(value)
      },
      err => {
        clearTimeout(timeout)
        reject(err)
      },
    )
  })

const KEY_REJECTED_MESSAGE = "Write key rejected. Unlock again."

const byteLength = text => new TextEncoder().encode(text).length

// The version a stored record counts as having: its `updatedAt`, else "none".
const versionOf = raw =>
  typeof raw?.updatedAt === "string" && raw.updatedAt ? raw.updatedAt : "none"

const isRecord = value =>
  typeof value === "object" && value !== null && !Array.isArray(value)

// True when `version` is a real stamp older than the real stamp `than`. A late
// reply must not move the base back past one we already have. ("none" and
// unknown are never "older": they carry no time.)
const isOlder = (version, than) =>
  typeof than === "string" &&
  than !== "none" &&
  version !== "none" &&
  version < than

// Reads a JSON reply; null when there is no body or it is not JSON.
const readJson = async res => {
  try {
    return await res.json()
  } catch {
    return null
  }
}

// onStatus(status, error): `error` is undefined when the error text should be
// left alone, null when it should be cleared, a string when it is set.
//
// Saving and merging. The page shows `view` = `applyEdits(base, [...sending,
// ...pending])`:
//   base         the last record known to be on the server
//   baseVersion  its `updatedAt`, "none" if it has none, null if unknown
//   sending      edits that went into a request (until a 2xx confirms them)
//   pending      later edits, not sent yet
// Every save sends the whole view with `X-Base-Updated-At: baseVersion`, never
// without it. The server refuses (409) if its record moved on and answers with
// that record; we take it as the new base, put our unconfirmed edits on top
// (this page's change wins for the same item) and save again. The local base
// after a 200 is the state we sent; the server may store it slightly cleaned
// up (sanitize), and the next 409 or load corrects that.
//
// One normal save (or a reload) at a time; a change made meanwhile is sent when
// it ends. The state is clean only when a 2xx reply covered every edit.
// `flush()` is the one send that may run beside another request.
export function createProgressSync({
  url,
  fetchFn = (/** @type {Parameters<typeof fetch>} */ ...args) => fetch(...args),
  getKey,
  onState,
  onStatus,
  onKeyRejected,
}) {
  let base = EMPTY_STATE
  let baseVersion = "none" // null: unknown, load again before the next save
  let sending = []
  let pending = []
  let state = EMPTY_STATE // the view
  let loaded = false
  let stopped = false
  // Bumped by load() and stop(): an answer from an older load is ignored.
  let loadGeneration = 0

  let lastChangeAt = 0
  let editedSinceSend = false // update() ran after the newest request started
  const flying = [] // requests in flight: { edits: Set, state }
  let reloading = false // loading the base again before a save
  let wantSend = false // verifyKey() arrived while a request was in flight
  let keyRejected = false // a 401 came back and no save has started since
  let retryCount = 0
  let conflicts = 0 // 409s in a row
  let sendTimer = null
  let retryTimer = null
  // Failed first load: the timer for the next try (null: none is waiting).
  let loadRetryTimer = null
  let loadRetryCount = 0
  let loadError = false // the error text from a failed load is showing
  let lastSyncAt = 0 // when a load or a save last worked
  let refreshing = false // a quiet refresh is running
  let saveStarts = 0 // counts saves that began; a refresh ignores its answer if it moved

  const clearTimers = () => {
    clearTimeout(sendTimer)
    clearTimeout(retryTimer)
    sendTimer = null
    retryTimer = null
  }

  const isClean = () => sending.length === 0 && pending.length === 0
  const isBusy = () => flying.length > 0 || reloading
  const refreshView = () => {
    state = applyEdits(base, [...sending, ...pending])
  }
  // Outcomes that are not an error for the person using the page.
  const isGood = outcome => outcome === "ok" || outcome === "conflict"
  const isCarried = edit => flying.some(req => req.edits.has(edit))
  const isUnconfirmed = edit => sending.includes(edit) || pending.includes(edit)

  const fetchRecord = () =>
    withTimeout(signal =>
      fetchFn(url, { signal }).then(res => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        return res.json()
      }),
    )

  // Takes `record` (a reply from the server) as the base, with our unconfirmed
  // edits on top.
  const adopt = record => {
    lastSyncAt = Date.now()
    base = normalize(record)
    baseVersion = versionOf(record)
    refreshView()
    onState(state)
  }

  // Loads the base again, then sends. Used when the version is unknown.
  const reloadThenSend = keepalive => {
    reloading = true
    // Edits made before or during the reload go out with the save after it.
    editedSinceSend = false
    clearTimers()
    return fetchRecord().then(
      record => {
        reloading = false
        adopt(record)
        return send(keepalive)
      },
      err => {
        reloading = false
        // Beside a save in flight: its own end decides what happens next.
        if (flying.length > 0) return Promise.resolve()
        return settle("retry", `Save failed: could not load (${err.message})`)
      },
    )
  }

  // Sends the view. Normal sends never run beside another request; only
  // `keepalive` (flush) may.
  const send = (keepalive = false) => {
    const writeKey = getKey()
    if (!writeKey || !loaded) return Promise.resolve()
    if (reloading || (!keepalive && flying.length > 0)) return Promise.resolve()
    wantSend = false
    saveStarts++
    if (baseVersion === null) return reloadThenSend(keepalive)
    clearTimers()
    keyRejected = false
    sending = [...sending, ...pending]
    pending = []
    editedSinceSend = false
    const sentState = applyEdits(base, sending)
    const body = JSON.stringify(sentState)
    const req = { edits: new Set(sending), state: sentState }
    flying.push(req)
    onStatus("saving")
    return withTimeout(signal =>
      fetchFn(url, {
        method: "PUT",
        keepalive: keepalive && byteLength(body) <= KEEPALIVE_MAX_BYTES,
        headers: {
          "Content-Type": "application/json",
          "X-Tracker-Key": writeKey,
          "X-Base-Updated-At": baseVersion,
        },
        body,
        signal,
      }).then(async res => {
        if (res.status === 401) {
          return { outcome: "key", message: KEY_REJECTED_MESSAGE }
        }
        if (res.status === 409) {
          const answer = await readJson(res)
          return {
            outcome: "conflict",
            current: isRecord(answer?.current) ? answer.current : null,
          }
        }
        if (res.ok) {
          // A 2xx without `updatedAt` (204 from an older function) saved, but
          // we cannot tell which version it made.
          const answer = await readJson(res)
          const stamp = answer?.updatedAt
          return {
            outcome: "ok",
            updatedAt: typeof stamp === "string" && stamp ? stamp : null,
          }
        }
        // 400 and 413 would fail again with the same body; so would any
        // other refusal. Only a busy or broken server is worth waiting for.
        const retryable = res.status === 429 || res.status >= 500
        return {
          outcome: retryable ? "retry" : "fatal",
          message: `Save failed: HTTP ${res.status}`,
        }
      }),
    )
      .catch(err => ({
        outcome: "retry",
        message: `Save failed: ${err.message}`,
      }))
      .then(result => finish(req, result))
  }

  const finish = (req, result) => {
    flying.splice(flying.indexOf(req), 1)
    let { outcome, message } = result
    const confirm = () => {
      sending = sending.filter(edit => !req.edits.has(edit))
      pending = pending.filter(edit => !req.edits.has(edit))
    }

    if (outcome !== "conflict") conflicts = 0
    if (outcome === "ok") {
      confirm()
      retryCount = 0
      lastSyncAt = Date.now()
      if (result.updatedAt === null) {
        base = req.state
        baseVersion = null
      } else if (!isOlder(result.updatedAt, baseVersion)) {
        base = req.state
        baseVersion = result.updatedAt
      }
    } else if (outcome === "conflict") {
      conflicts++
      if (!result.current) baseVersion = null
      else if (!isOlder(versionOf(result.current), baseVersion)) {
        adopt(result.current)
      }
      if (conflicts >= MAX_CONFLICTS) {
        conflicts = 0
        outcome = "retry"
        message = "Save failed: HTTP 409"
      }
    } else if (outcome === "key") {
      keyRejected = true
      onKeyRejected()
    }
    // A failed request whose edits another request already stored changes
    // nothing: the state is saved. (They are confirmed already.)
    if (
      (outcome === "retry" || outcome === "fatal") &&
      req.edits.size > 0 &&
      ![...req.edits].some(isUnconfirmed)
    ) {
      outcome = "ok"
    }
    // A 401 on any request of a racing pair outlives the other one's 2xx.
    if (keyRejected) message = KEY_REJECTED_MESSAGE

    if (flying.length > 0) {
      onStatus("saving", isGood(outcome) && !keyRejected ? null : message)
      return Promise.resolve()
    }
    return settle(outcome, message)
  }

  // Nothing is in flight any more: decide what happens next.
  const settle = (outcome, message) => {
    // Edits no request stored go back in front of the later ones.
    pending = [...sending, ...pending]
    sending = []
    if (keyRejected || !isGood(outcome)) onStatus("error", message)
    else onStatus(isClean() ? "saved" : "saving", null)

    if (keyRejected) return Promise.resolve() // entering a key sends the state
    if (wantSend) return send()
    if (isClean()) return Promise.resolve()
    // Merge done: save again at once.
    if (outcome === "conflict") return send()
    if (editedSinceSend) {
      // A change was made while this save ran: send it the normal way.
      retryCount = 0
      const wait = lastChangeAt + SAVE_DEBOUNCE_MS - Date.now()
      if (wait <= 0) return send()
      sendTimer = setTimeout(() => {
        sendTimer = null
        send()
      }, wait)
      return Promise.resolve()
    }
    if (outcome === "retry" && !stopped) {
      const delay =
        RETRY_DELAYS_MS[Math.min(retryCount, RETRY_DELAYS_MS.length - 1)]
      retryCount++
      retryTimer = setTimeout(() => {
        retryTimer = null
        send()
      }, delay)
      return Promise.resolve()
    }
    // A 2xx left edits behind (a flush beside it had failed): send them now.
    if (outcome === "ok") return send()
    return Promise.resolve()
  }

  // Loads the record for the first time. A failure is retried (see
  // `scheduleLoadRetry`); the error text stays until a load works.
  const runLoad = () => {
    const generation = ++loadGeneration
    stopped = false
    return fetchRecord()
      .then(data => {
        if (generation !== loadGeneration) return
        base = normalize(data)
        baseVersion = versionOf(data)
        refreshView()
        loaded = true
        lastSyncAt = Date.now()
        onState(state)
        onStatus("idle", loadError ? null : undefined)
        loadError = false
      })
      .catch(err => {
        if (generation !== loadGeneration) return
        loadError = true
        onStatus("error", `Could not load progress: ${err.message}`)
        scheduleLoadRetry()
      })
  }

  const scheduleLoadRetry = () => {
    clearTimeout(loadRetryTimer)
    const delay =
      LOAD_RETRY_DELAYS_MS[
        Math.min(loadRetryCount, LOAD_RETRY_DELAYS_MS.length - 1)
      ]
    loadRetryCount++
    loadRetryTimer = setTimeout(() => {
      loadRetryTimer = null
      runLoad()
    }, delay)
  }

  const load = () => {
    clearTimeout(loadRetryTimer)
    loadRetryTimer = null
    loadRetryCount = 0
    return runLoad()
  }

  // The network or the page came back after a failed first load: try now
  // instead of waiting. A timer is only waiting while no load is running, so
  // this never starts a second load.
  const retryLoadNow = () => {
    if (loadRetryTimer === null) return Promise.resolve()
    clearTimeout(loadRetryTimer)
    loadRetryTimer = null
    return runLoad()
  }

  // Loads the record again without a status change, for a tab shown after a
  // while. The answer goes under any edits made since; it is dropped if a save
  // started meanwhile (that save carries the newer state) or if it is older
  // than what we have. A failure is ignored.
  const refresh = () => {
    const generation = loadGeneration
    const startedSaves = saveStarts
    refreshing = true
    return fetchRecord()
      .then(record => {
        if (generation !== loadGeneration || startedSaves !== saveStarts) return
        if (isOlder(versionOf(record), baseVersion)) return
        adopt(record)
      })
      .catch(() => {})
      .then(() => {
        refreshing = false
      })
  }

  // `edit` is described in progressEdits.js. The whole state is still sent.
  const update = edit => {
    if (!getKey() || !loaded) return
    pending = addEdit(pending, edit)
    editedSinceSend = true
    refreshView()
    lastChangeAt = Date.now()
    retryCount = 0
    clearTimers()
    // While a request is in flight, finish() sends the newest state.
    if (!isBusy()) {
      sendTimer = setTimeout(() => {
        sendTimer = null
        send()
      }, SAVE_DEBOUNCE_MS)
    }
    onState(state)
  }

  // Send unsaved state at once (page hidden: phone lock, tab switch). The page
  // may die a moment later, so this may run beside a save in flight. It always
  // carries `X-Base-Updated-At`, so a tab loaded long ago cannot erase what
  // another device saved. If the running save lands first, this one gets a 409,
  // and a page that is still alive merges and saves again. If the page was
  // killed, only the edits made during that last save are lost. With an unknown
  // version the base is loaded first, which a dying page may not survive.
  const flush = () => {
    if (!loaded || !getKey() || reloading) return Promise.resolve()
    // The newest state is already on its way (pagehide and visibilitychange
    // usually fire together).
    if (![...sending, ...pending].some(edit => !isCarried(edit))) {
      return Promise.resolve()
    }
    return send(true)
  }

  // The network or the page came back: send unsaved state now, unless a
  // request is running.
  const retryNow = () => {
    if (!loaded) return retryLoadNow()
    if (!getKey() || isBusy() || isClean()) return Promise.resolve()
    return send()
  }

  // The page is shown again: do what `retryNow` does; if nothing is unsent or
  // running and the last load or save is old, load the record quietly.
  const becameVisible = () => {
    if (!loaded || !isClean()) return retryNow()
    if (isBusy() || refreshing) return Promise.resolve()
    if (Date.now() - lastSyncAt <= REFRESH_AFTER_MS) return Promise.resolve()
    return refresh()
  }

  // Test the key by writing the current state back, but never before the
  // initial load has landed (would wipe the stored record). A 409 also proves
  // the key was accepted (the server checks it first).
  const verifyKey = () => {
    if (!loaded) return Promise.resolve()
    if (isBusy()) {
      wantSend = true
      return Promise.resolve()
    }
    return send()
  }

  // A late load answer is ignored and no retry is scheduled; a save that is
  // already waiting or running still goes out.
  const stop = () => {
    loadGeneration++
    stopped = true
    clearTimeout(retryTimer)
    retryTimer = null
    clearTimeout(loadRetryTimer)
    loadRetryTimer = null
  }

  return {
    load,
    update,
    flush,
    retryNow,
    becameVisible,
    verifyKey,
    getState: () => state,
    stop,
  }
}
