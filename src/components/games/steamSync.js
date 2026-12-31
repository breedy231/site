// Fetches the Steam overlay for one game and fetches it again when the tab
// comes back after a while. No React in here, so it can be tested with fake
// timers. The page shows whatever `onData` last gave it.
//
// Rules:
// - First load: a failure gives EMPTY (the tracker works without Steam).
// - Later fetches never take data away: a failed fetch, or a reply with a
//   `warning` and no achievements, leaves what is shown as it is.
// - `becameVisible` fetches only if nothing is running and the last fetch
//   started more than 10 minutes ago (the server caches for 10 minutes).
// - Never sends `?refresh=1`; the server's cache stays in charge.
// - Each request gets 15 seconds, reply body included. At the limit the fetch
//   is aborted and the request counts as failed, so a reply that never comes
//   cannot block later fetches. A reply after that is ignored.

export const EMPTY = {
  achievements: {},
  playtime2w: null,
  playtimeForever: null,
  lastPlayed: null,
  warning: null,
}

export const REFETCH_AFTER_MS = 10 * 60 * 1000
const REQUEST_TIMEOUT_MS = 15 * 1000

// Runs `run(signal)` and rejects at the limit even if it ignores the signal.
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

const normalize = payload => ({
  achievements: payload?.achievements || {},
  playtime2w: payload?.playtime2w ?? null,
  playtimeForever: payload?.playtimeForever ?? null,
  lastPlayed: payload?.lastPlayed ?? null,
  warning: payload?.warning ?? null,
})

export function createSteamSync({ url, fetchFn, onData }) {
  let stopped = false
  let settled = false // the first load has finished, well or not
  let inFlight = false
  let lastStartedAt = null
  // The last real reply we showed; null until one arrives.
  let shown = null

  const request = async () => {
    inFlight = true
    lastStartedAt = Date.now()
    let next = null
    try {
      next = await withTimeout(async signal => {
        const res = await fetchFn(url, { signal })
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        return normalize(await res.json())
      })
    } catch {
      next = null
    }
    inFlight = false
    if (stopped) return

    if (next) {
      const warningOnly =
        next.warning && Object.keys(next.achievements).length === 0
      if (shown && warningOnly) return
      shown = next
      onData(next)
    } else if (!settled) {
      // First load failed: the empty value, as before.
      onData(EMPTY)
    }
    settled = true
  }

  return {
    load() {
      if (stopped || inFlight) return
      return request()
    },
    becameVisible() {
      if (stopped || inFlight || lastStartedAt === null) return
      if (Date.now() - lastStartedAt <= REFETCH_AFTER_MS) return
      return request()
    },
    stop() {
      stopped = true
    },
  }
}
