// netlify/functions/auth.js
// Single shared-password gate. POST { password } -> sets a signed HttpOnly cookie.
// GET -> reports whether the current request is already authenticated.

import crypto from "node:crypto"
import { isAuthed, makeAuthCookie } from "./lib/auth-cookie.js"

// Hash both values to fixed-length digests, then timingSafeEqual them, so the
// compare itself does not depend on the password's content or length (hashing
// time still scales with input length).
function safeEqual(a, b) {
  const digest = v => crypto.createHash("sha256").update(v).digest()
  return crypto.timingSafeEqual(digest(a), digest(b))
}

const json = (body, status, headers = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  })

export default async function handler(req) {
  if (req.method === "GET") {
    return json({ authed: isAuthed(req) }, 200)
  }

  if (req.method !== "POST") {
    return json({ error: "Method Not Allowed" }, 405)
  }

  const expected = process.env.SITE_PASSWORD
  // makeAuthCookie() throws without SITE_AUTH_SECRET, so treat it as required.
  if (!expected || !process.env.SITE_AUTH_SECRET) {
    return json({ error: "Server not configured" }, 500)
  }

  let password
  try {
    ;({ password } = await req.json())
  } catch {
    return json({ error: "Bad request" }, 400)
  }

  if (typeof password !== "string" || !safeEqual(password, expected)) {
    return json({ error: "Incorrect password" }, 401)
  }

  return json({ authed: true }, 200, { "Set-Cookie": makeAuthCookie() })
}
