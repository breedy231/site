import { useCallback, useEffect, useRef, useState } from "react"
import { EMPTY_STATE, createProgressSync } from "./progressSync"

// Own slot: /pages-per-day keeps the (different) soundtrack key in "tracker-key".
const KEY_STORAGE = "game-tracker-key"
const getApiUrl = () =>
  import.meta.env.DEV
    ? "/api/game-progress"
    : "/.netlify/functions/game-progress"

export { EMPTY_STATE }

const readStoredKey = () => {
  if (typeof window === "undefined") return null
  try {
    return window.localStorage.getItem(KEY_STORAGE)
  } catch {
    return null
  }
}

export default function useProgress(slug) {
  const [state, setState] = useState(EMPTY_STATE)
  const [status, setStatus] = useState("loading")
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState(null)
  const [key, setKeyState] = useState(null)

  const keyRef = useRef(null)
  const syncRef = useRef(null)

  keyRef.current = key

  useEffect(() => {
    setKeyState(readStoredKey())
  }, [])

  const clearKey = useCallback(() => {
    try {
      window.localStorage.removeItem(KEY_STORAGE)
    } catch {
      // ignore storage failures
    }
    setKeyState(null)
  }, [])

  // One sync object per mount. The slug is fixed while mounted: each game is
  // its own page, so the URL is captured once here.
  if (!syncRef.current) {
    syncRef.current = createProgressSync({
      url: `${getApiUrl()}?game=${encodeURIComponent(slug)}`,
      getKey: () => keyRef.current,
      // Only called with a real record: after the first load or a later change.
      onState: next => {
        setLoaded(true)
        setState(next)
      },
      onStatus: (next, nextError) => {
        setStatus(next)
        if (nextError !== undefined) setError(nextError)
      },
      onKeyRejected: clearKey,
    })
  }
  const sync = syncRef.current

  // Initial load.
  useEffect(() => {
    sync.load()
    return () => sync.stop()
  }, [sync])

  // Flush a pending save when the page is hidden (phone lock, tab switch);
  // send unsaved state again when the page is visible or the network is back
  // (a failed first load is tried again then); a tab shown again after a
  // while loads the record again.
  useEffect(() => {
    const flush = () => sync.flush()
    const retry = () => sync.retryNow()
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flush()
      else sync.becameVisible()
    }
    window.addEventListener("pagehide", flush)
    window.addEventListener("online", retry)
    document.addEventListener("visibilitychange", onVisibility)
    return () => {
      window.removeEventListener("pagehide", flush)
      window.removeEventListener("online", retry)
      document.removeEventListener("visibilitychange", onVisibility)
    }
  }, [sync])

  const setKey = useCallback(
    value => {
      const trimmed = (value || "").trim()
      if (!trimmed) return
      try {
        window.localStorage.setItem(KEY_STORAGE, trimmed)
      } catch {
        // ignore storage failures
      }
      keyRef.current = trimmed
      setKeyState(trimmed)
      setError(null)
      sync.verifyKey()
    },
    [sync],
  )

  return {
    state,
    update: sync.update,
    status,
    loaded,
    canWrite: Boolean(key),
    setKey,
    clearKey,
    error,
    dismissError: () => setError(null),
  }
}
