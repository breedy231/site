// The tracker passphrase as kept in this browser. Same localStorage slot and
// request header as the reading-soundtrack unlock on /pages-per-day; the
// server checks it against the TRACKER_KEY env var.

export const TRACKER_KEY_STORAGE = "tracker-key"
export const TRACKER_KEY_HEADER = "X-Tracker-Key"

export function readTrackerKey() {
  try {
    return window.localStorage.getItem(TRACKER_KEY_STORAGE) || ""
  } catch {
    return ""
  }
}

export function saveTrackerKey(value) {
  const trimmed = (value || "").trim()
  try {
    if (trimmed) window.localStorage.setItem(TRACKER_KEY_STORAGE, trimmed)
    else window.localStorage.removeItem(TRACKER_KEY_STORAGE)
  } catch {
    // ignore storage failures; the caller still has the value in memory
  }
  return trimmed
}
