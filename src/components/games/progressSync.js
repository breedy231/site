// Load and save logic for the game tracker, kept out of the React hook so it
// can be tested without a DOM. `useProgress.js` wires it to React state.

import { applyEdit } from "./progressEdits"

const SAVE_DEBOUNCE_MS = 300
// Waits after a failed save that may work later (network, 5xx, 429): the
// last one repeats for as long as the page is open.
const RETRY_DELAYS_MS = [5000, 15000, 60000]
// A load or save with no answer by then is aborted and counts as a network error.
const REQUEST_TIMEOUT_MS = 15000
// Browsers refuse `keepalive` when the bodies in flight add up to 64 KB.
const KEEPALIVE_MAX_BYTES = 60000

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

// onStatus(status, error): `error` is undefined when the error text should be
// left alone, null when it should be cleared, a string when it is set.
//
// Saving rules: one normal save at a time; a change made meanwhile is sent when
// it ends. The state is "unsaved" (`version > savedVersion`) until a 2xx reply
// for a save that held the latest change. `flush()` is the one send that may run
// beside another request.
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
  let stopped = false
  // Bumped by load() and stop(): an answer from an older load is ignored.
  let loadGeneration = 0

  let version = 0 // counts changes
  let savedVersion = 0 // newest change a 2xx reply has confirmed
  let sentVersion = 0 // newest change put in a request so far
  let lastChangeAt = 0
  const flying = [] // `version` of every request in flight
  let racing = false // a flush started beside another request
  let wantSend = false // verifyKey() arrived while a request was in flight
  let keyRejected = false // a 401 came back and no save has started since
  let retryCount = 0
  let sendTimer = null
  let retryTimer = null

  const clearTimers = () => {
    clearTimeout(sendTimer)
    clearTimeout(retryTimer)
    sendTimer = null
    retryTimer = null
  }

  const isClean = () => savedVersion >= version

  // Sends the current state. Normal sends never run beside another request;
  // only `keepalive` (flush) may.
  const send = (keepalive = false) => {
    wantSend = false
    const writeKey = getKey()
    if (!writeKey || !loaded) return Promise.resolve()
    if (!keepalive && flying.length > 0) return Promise.resolve()
    clearTimers()
    keyRejected = false
    const body = JSON.stringify(state)
    const sentAt = version
    sentVersion = Math.max(sentVersion, sentAt)
    flying.push(sentAt)
    onStatus("saving")
    return withTimeout(signal =>
      fetchFn(url, {
        method: "PUT",
        keepalive: keepalive && byteLength(body) <= KEEPALIVE_MAX_BYTES,
        headers: {
          "Content-Type": "application/json",
          "X-Tracker-Key": writeKey,
        },
        body,
        signal,
      }),
    )
      .then(
        res => {
          if (res.status === 401) {
            return {
              outcome: "key",
              message: KEY_REJECTED_MESSAGE,
            }
          }
          if (res.ok) return { outcome: "ok" }
          // 400 and 413 would fail again with the same body; so would any
          // other refusal. Only a busy or broken server is worth waiting for.
          const retryable = res.status === 429 || res.status >= 500
          return {
            outcome: retryable ? "retry" : "fatal",
            message: `Save failed: HTTP ${res.status}`,
          }
        },
        err => ({ outcome: "retry", message: `Save failed: ${err.message}` }),
      )
      .then(result => finish(sentAt, result))
  }

  const finish = (sentAt, { outcome, message }) => {
    flying.splice(flying.indexOf(sentAt), 1)
    if (outcome === "ok") {
      // After a flush beside another save the older one may have landed last,
      // so only the final re-send (below) can make the state clean.
      if (!racing) savedVersion = Math.max(savedVersion, sentAt)
      retryCount = 0
    }
    if (outcome === "key") {
      keyRejected = true
      onKeyRejected()
    }
    // A 401 on any request of a racing pair outlives the other one's 2xx.
    if (keyRejected) message = KEY_REJECTED_MESSAGE

    if (flying.length > 0) {
      onStatus("saving", outcome === "ok" && !keyRejected ? null : message)
      return
    }
    if (keyRejected || outcome !== "ok") onStatus("error", message)
    else onStatus(isClean() ? "saved" : "saving", null)

    if (keyRejected) {
      // The key is gone: no re-send. Entering a key sends the state.
      racing = false
      return
    }
    if (racing) {
      racing = false
      // Send the newest state once more, at once. If the last reply was a
      // failure worth waiting for, the retry wait below applies instead.
      if (outcome !== "retry") return send()
    }
    if (wantSend) return send()
    if (isClean()) return
    if (version > sentVersion) {
      // A change was made while this save ran: send it the normal way.
      retryCount = 0
      const wait = lastChangeAt + SAVE_DEBOUNCE_MS - Date.now()
      if (wait <= 0) return send()
      sendTimer = setTimeout(() => {
        sendTimer = null
        send()
      }, wait)
      return
    }
    if (outcome === "retry" && !stopped) {
      const delay =
        RETRY_DELAYS_MS[Math.min(retryCount, RETRY_DELAYS_MS.length - 1)]
      retryCount++
      retryTimer = setTimeout(() => {
        retryTimer = null
        send()
      }, delay)
    }
  }

  const load = () => {
    const generation = ++loadGeneration
    stopped = false
    return withTimeout(signal =>
      fetchFn(url, { signal }).then(res => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        return res.json()
      }),
    )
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

  // `edit` is described in progressEdits.js. The whole state is still sent.
  const update = edit => {
    if (!getKey() || !loaded) return
    state = applyEdit(state, edit)
    version++
    lastChangeAt = Date.now()
    retryCount = 0
    clearTimers()
    // While a request is in flight, finish() sends the newest state.
    if (flying.length === 0) {
      sendTimer = setTimeout(() => {
        sendTimer = null
        send()
      }, SAVE_DEBOUNCE_MS)
    }
    onState(state)
  }

  // Send unsaved state at once (page hidden: phone lock, tab switch). The page
  // may die a moment later, so this may run beside a save in flight.
  const flush = () => {
    if (!loaded || !getKey() || isClean()) return Promise.resolve()
    // The newest state is already on its way (pagehide and visibilitychange
    // usually fire together).
    if (flying.some(v => v >= version)) return Promise.resolve()
    if (flying.length > 0) racing = true
    return send(true)
  }

  // The network or the page came back: send unsaved state now, unless a
  // request is running.
  const retryNow = () => {
    if (!loaded || !getKey() || flying.length > 0 || isClean()) {
      return Promise.resolve()
    }
    return send()
  }

  // Test the key by writing the current state back, but never before the
  // initial load has landed (would wipe the stored record).
  const verifyKey = () => {
    if (!loaded) return Promise.resolve()
    if (flying.length > 0) {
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
  }

  return {
    load,
    update,
    flush,
    retryNow,
    verifyKey,
    getState: () => state,
    stop,
  }
}
