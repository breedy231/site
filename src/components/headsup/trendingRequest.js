// One "Now Trending" request that can be called off.
//
//   const request = createTrendingRequest()
//   const words = await request.run() // word list, or null if cancelled
//   request.cancel() // call off every run still going
//
// run() rejects on a failed or empty answer, or when nothing has come back
// after TIMEOUT_MS (that limit also covers reading the body). A run that was
// cancelled before it settled resolves null, whatever its fetch does later,
// so the caller can tell "the user moved on" from "it failed". A cancel only
// touches the runs going at that moment: a later run() works normally.

const TRENDING_URL = "/.netlify/functions/trending"
export const TIMEOUT_MS = 15000

async function fetchWords(fetchFn, signal) {
  const res = await fetchFn(TRENDING_URL, { signal })
  if (!res.ok) throw new Error("Request failed")
  const data = await res.json()
  const words = Array.isArray(data?.words) ? data.words : []
  if (words.length === 0) throw new Error("Empty word list")
  return words
}

export function createTrendingRequest({
  // Not `fetch` itself: a bare fetch stored on an object throws in browsers.
  fetchFn = (/** @type {Parameters<typeof fetch>} */ ...args) => fetch(...args),
} = {}) {
  const running = new Set()

  const run = () =>
    new Promise((resolve, reject) => {
      const controller = new AbortController()
      let settled = false
      const handle = {}
      const settle = (done, value) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        running.delete(handle)
        done(value)
      }
      const timer = setTimeout(() => {
        controller.abort()
        settle(reject, new Error("Timed out"))
      }, TIMEOUT_MS)
      handle.cancel = () => {
        controller.abort()
        settle(resolve, null)
      }
      running.add(handle)
      fetchWords(fetchFn, controller.signal).then(
        words => settle(resolve, words),
        error => settle(reject, error),
      )
    })

  const cancel = () => {
    for (const handle of [...running]) handle.cancel()
  }

  return { run, cancel }
}
