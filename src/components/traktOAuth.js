// OAuth `state` for the Trakt re-auth flow. /now?admin makes a random value,
// keeps it in sessionStorage and sends it to Trakt; /callback/oauth only
// accepts a code that comes back with the same value. Without this, a link to
// /callback/oauth?code=<someone else's code> opened on a device that holds
// the passphrase would store that person's Trakt account.

export const STATE_STORAGE = "trakt-oauth-state"

function randomState() {
  const bytes = new Uint8Array(16)
  globalThis.crypto.getRandomValues(bytes)
  return Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("")
}

/** Start a login: remember a fresh state and return the Trakt authorize URL. */
export function beginLogin(storage, { clientId, redirectUri }) {
  const state = randomState()
  storage.setItem(STATE_STORAGE, state)
  const params = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: redirectUri,
    state,
  })
  return `https://trakt.tv/oauth/authorize?${params}`
}

/**
 * Check the callback URL against the state this browser stored. The stored
 * state is removed on every call, so a link works once at most.
 * Returns { ok: true, code } or { ok: false, reason: "state" | "no-code" }.
 */
export function readCallback(search, storage) {
  let expected = null
  try {
    expected = storage.getItem(STATE_STORAGE)
    storage.removeItem(STATE_STORAGE)
  } catch {
    expected = null
  }

  const params = new URLSearchParams(search)
  const state = params.get("state")
  if (!expected || !state || state !== expected) {
    return { ok: false, reason: "state" }
  }

  const code = params.get("code")
  if (!code) return { ok: false, reason: "no-code" }
  return { ok: true, code }
}

export const EXCHANGE_FAILED = "Failed to exchange code for token"

/**
 * The text to show when trakt-token.js answers with a non-OK status. Its
 * errors use `error` (upstream failures) or `message` (bad request, 405);
 * anything else gets the generic text.
 */
export function exchangeErrorMessage(data) {
  if (data && typeof data === "object") {
    for (const key of ["error", "message"]) {
      const value = data[key]
      if (typeof value === "string" && value) return value
    }
  }
  return EXCHANGE_FAILED
}

/**
 * Did the code exchange work? trakt-token.js answers success with
 * `{ ok: true }` (development adds the tokens). A 200 with any other body
 * is not a success.
 */
export function exchangeSucceeded(data) {
  return (
    data !== null &&
    typeof data === "object" &&
    !Array.isArray(data) &&
    data.ok === true
  )
}
