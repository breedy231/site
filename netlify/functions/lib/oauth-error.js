// netlify/functions/lib/oauth-error.js
// Token errors never carry the other site's reply text (spec 41 rule). The
// only part of a failed token reply that may be kept is the standard OAuth
// `error` code (e.g. "invalid_grant"): a fixed word that says what to do.

const CODE = /^[a-z_]{1,40}$/

/**
 * Returns the `error` field of a JSON reply if it is a short lowercase code,
 * else null. Never throws.
 */
export function oauthErrorCode(text) {
  try {
    const code = JSON.parse(text)?.error
    return typeof code === "string" && CODE.test(code) ? code : null
  } catch {
    return null
  }
}

/**
 * Reads a failed token reply and returns "<prefix> (<status>)", plus
 * ": <code>" when the reply carried one. Reading the reply can fail; then the
 * status alone is used.
 */
export async function tokenFailureMessage(prefix, response) {
  let code = null
  try {
    code = oauthErrorCode(await response.text())
  } catch {
    // status only
  }
  return `${prefix} (${response.status})${code ? `: ${code}` : ""}`
}
