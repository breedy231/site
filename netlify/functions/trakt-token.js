// netlify/functions/trakt-token.js
// Trakt OAuth code exchange. Replaces the site's stored Trakt tokens, so it is
// key-gated: the X-Tracker-Key header must match the TRACKER_KEY env var.

import { isAuthedForWrite } from "./lib/tracker-key.js"
import { saveTokens } from "./lib/trakt-tokens.js"

const unauthorized = () =>
  new Response(JSON.stringify({ error: "Unauthorized" }), {
    status: 401,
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
    return new Response(
      JSON.stringify({ message: `Method ${req.method} not allowed` }),
      {
        status: 405,
        headers: { "Content-Type": "application/json" },
      },
    )
  }

  // Auth comes first: nothing below (body parsing, the Trakt call, the Blobs
  // write) runs without the key. No key configured means nobody gets in.
  const auth = isAuthedForWrite(req)
  if (!auth.configured) {
    console.error(
      "trakt-token: TRACKER_KEY is not set; rejecting all requests. Set it in the Netlify environment to allow Trakt re-authentication.",
    )
    return unauthorized()
  }
  if (!auth.ok) return unauthorized()

  try {
    // Parse JSON body for modern Netlify functions
    const body = await req.json()
    const { code } = body

    if (!code) {
      return new Response(
        JSON.stringify({ message: "Missing authorization code" }),
        {
          status: 400,
          headers: { "Content-Type": "application/json" },
        },
      )
    }

    // Get the current host from the request headers
    const host = req.headers.get("host") || new URL(req.url).host
    const protocol = req.headers.get("x-forwarded-proto") || "https"
    const currentOrigin = `${protocol}://${host}`

    const redirectUri =
      process.env.NODE_ENV === "development"
        ? "http://localhost:4321/callback/oauth"
        : `${currentOrigin}/callback/oauth`

    const clientId =
      process.env.TRAKT_CLIENT_ID || process.env.GATSBY_TRAKT_CLIENT_ID
    const clientSecret =
      process.env.TRAKT_CLIENT_SECRET || process.env.GATSBY_TRAKT_CLIENT_SECRET

    const response = await fetch("https://api.trakt.tv/oauth/token", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: "authorization_code",
      }),
    })

    const data = await response.json()

    if (!response.ok) {
      console.error("Trakt API error:", response.status, data?.error)
      throw new Error(
        data.error_description ||
          data.error ||
          `HTTP ${response.status}: Failed to exchange token`,
      )
    }

    // Persist tokens to Blobs so history.js can use them immediately
    try {
      await saveTokens(data)
      console.log("Tokens saved to Blobs store")
    } catch (blobError) {
      console.error("Failed to save tokens to Blobs:", blobError)
      // Still return success — tokens are in the response for manual fallback
    }

    return new Response(JSON.stringify(data), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    })
  } catch (error) {
    console.error("Token exchange error:", error)
    return new Response(JSON.stringify({ error: error.message }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    })
  }
}
