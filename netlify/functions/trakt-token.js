// netlify/functions/trakt-token.js
// Trakt OAuth code exchange. Replaces the site's stored Trakt tokens, so it is
// key-gated: the X-Tracker-Key header must match the TRACKER_KEY env var.

import { oauthErrorCode } from "./lib/oauth-error.js"
import { isAuthedForWrite } from "./lib/tracker-key.js"
import { saveTokens } from "./lib/trakt-tokens.js"

// Upper bound on the authorization code we will forward to Trakt.
const MAX_CODE_LENGTH = 512

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  })

export default async function handler(req) {
  // Handle preflight request
  if (req.method === "OPTIONS") {
    return new Response(null, {
      status: 200,
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type",
      },
    })
  }

  if (req.method !== "POST") {
    return json({ message: `Method ${req.method} not allowed` }, 405)
  }

  // Auth comes first: nothing below (body parsing, the Trakt call, the Blobs
  // write) runs without the key. No key configured means nobody gets in; that
  // gets its own status so the page can tell it apart from a wrong passphrase.
  const auth = isAuthedForWrite(req)
  if (!auth.configured) {
    console.error(
      "trakt-token: TRACKER_KEY is not set; rejecting all requests. Set it in the Netlify environment to allow Trakt re-authentication.",
    )
    return json({ error: "Not configured" }, 503)
  }
  if (!auth.ok) return json({ error: "Unauthorized" }, 401)

  // A body that is not JSON, or not a JSON object, is the caller's mistake: 400
  // with a fixed message (the parser's own text is not passed on).
  let body
  try {
    body = await req.json()
  } catch {
    return json({ message: "Bad request" }, 400)
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return json({ message: "Bad request" }, 400)
  }

  const { code } = body
  if (
    typeof code !== "string" ||
    code === "" ||
    code.length > MAX_CODE_LENGTH
  ) {
    return json({ message: "Missing authorization code" }, 400)
  }

  try {
    // Get the current host from the request headers
    const host = req.headers.get("host") || new URL(req.url).host
    const protocol = req.headers.get("x-forwarded-proto") || "https"
    const currentOrigin = `${protocol}://${host}`

    const isDev = process.env.NODE_ENV === "development"
    const redirectUri = isDev
      ? "http://localhost:4321/callback/oauth"
      : `${currentOrigin}/callback/oauth`

    const clientId =
      process.env.TRAKT_CLIENT_ID || process.env.GATSBY_TRAKT_CLIENT_ID
    const clientSecret =
      process.env.TRAKT_CLIENT_SECRET || process.env.GATSBY_TRAKT_CLIENT_SECRET

    let response
    try {
      response = await fetch("https://api.trakt.tv/oauth/token", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          // Cloudflare blocks Trakt requests that have no User-Agent.
          "User-Agent": "brendanreed-site/1.0",
        },
        body: JSON.stringify({
          code,
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: redirectUri,
          grant_type: "authorization_code",
        }),
        signal: AbortSignal.timeout(8000),
      })
    } catch (error) {
      // Network error or timeout: Trakt never answered us, so the code may or
      // may not have been used up. Nothing was saved, so the page can offer
      // "Try again".
      console.error("trakt-token: could not reach Trakt:", error)
      return json(
        {
          error: "Could not reach Trakt, so nothing was saved. Try again.",
          retry: true,
        },
        502,
      )
    }

    // Trakt (or Cloudflare in front of it) can answer with an HTML page. That
    // is not a verdict on the code, so the same code can be sent again.
    // The same goes for a reply that breaks off halfway.
    let replyText = ""
    let data = null
    try {
      replyText = await response.text()
      data = JSON.parse(replyText)
    } catch {
      data = null
    }
    if (!data || typeof data !== "object") {
      console.error(
        "trakt-token: Trakt sent a non-JSON reply, status",
        response.status,
      )
      return json(
        {
          error:
            "Trakt sent a reply we could not read, so nothing was saved. The sign-in code was probably not used up: try again.",
          retry: true,
        },
        502,
      )
    }

    if (!response.ok) {
      // Only the standard OAuth error code is kept (spec 41 rule): never
      // Trakt's description or any other text from its reply.
      const errorCode = oauthErrorCode(replyText)
      console.error(
        "trakt-token: Trakt refused the exchange, status",
        response.status,
        errorCode ?? "(no code)",
      )
      return json(
        {
          error: `Failed to exchange token (${response.status})${errorCode ? `: ${errorCode}` : ""}`,
        },
        500,
      )
    }

    if (!data.access_token || !data.refresh_token) {
      console.error("trakt-token: Trakt's reply had no tokens")
      return json(
        { error: "Trakt's reply had no tokens, so nothing was saved." },
        502,
      )
    }

    // Persist tokens to Blobs so history.js can use them immediately
    try {
      await saveTokens(data)
      console.log("Tokens saved to Blobs store")
    } catch (blobError) {
      console.error("Failed to save tokens to Blobs:", blobError)
      // Local setup copies the tokens into .env by hand, and the code is
      // already spent, so development still gets them when the save fails.
      if (isDev) return json({ ok: true, saved: false, ...data }, 200)
      return json(
        {
          error:
            "Exchanged with Trakt but the tokens were not saved. Re-authenticate from /now?admin.",
        },
        500,
      )
    }

    // The tokens stay on the server. Local development gets them back so they
    // can be copied into .env, as before.
    return json(isDev ? { ok: true, ...data } : { ok: true })
  } catch (error) {
    console.error("Token exchange error:", error)
    return json({ error: "Token exchange failed" }, 500)
  }
}
