// netlify/functions/listening.js
// What I've been listening to, for the /now "Listening" card.
//
// Last.fm put its API behind a paid plan, and the music lives on a Plex server
// at home that Netlify cannot reach. So a job at home reads Plex's play
// history and pushes a small summary here; this function stores it in Netlify
// Blobs and serves it. Public reads, key-gated writes: X-Tracker-Key must
// match LISTENING_KEY (falls back to TRACKER_KEY when unset).
//
//   GET  /api/listening               -> { recentTracks, topTracks, updatedAt }
//   GET  /api/listening?cover=<id>    -> the album cover (JPEG)
//   POST /api/listening  { recentTracks, topTracks, covers: { <id>: base64 } }
//        -> 204. Replaces the summary and the covers.

import { getStore } from "@netlify/blobs"
import { COVER_ID_RE, sanitizeListening, toResponse } from "./lib/listening.js"
import { isAuthedForWrite } from "./lib/tracker-key.js"

const STORE_NAME = "now-cache"
const SUMMARY_KEY = "listening"
const COVER_PREFIX = "listening-cover:"
// 15 covers of up to 60 KB, base64 (4/3), plus the track lists.
const MAX_BODY_BYTES = 1400 * 1024

const json = (body, status) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  })

const store = () => getStore({ name: STORE_NAME, consistency: "strong" })

async function handleWrite(req) {
  const auth = isAuthedForWrite(
    req,
    process.env.LISTENING_KEY ? "LISTENING_KEY" : "TRACKER_KEY",
  )
  if (!auth.configured) {
    return json({ error: "LISTENING_KEY not configured" }, 503)
  }
  if (!auth.ok) return json({ error: "Unauthorized" }, 401)

  let rawText
  try {
    rawText = await req.text()
  } catch {
    // The sender dropped mid-upload and the body stream failed.
    return json({ error: "Bad request" }, 400)
  }
  if (Buffer.byteLength(rawText, "utf8") > MAX_BODY_BYTES) {
    return json({ error: "Payload too large" }, 413)
  }
  let body
  try {
    body = JSON.parse(rawText)
  } catch {
    return json({ error: "Bad request" }, 400)
  }

  const { summary, covers } = sanitizeListening(body)
  // A push with no usable recent track is a mistake at the sender (Plex down, a
  // wrong shape): keep what is stored rather than blanking the card.
  if (summary.recentTracks.length === 0) {
    return json({ error: "No recent tracks in the push" }, 422)
  }
  const blobs = store()
  // Covers first, so the summary never points at one that is not stored yet.
  await Promise.all(
    [...covers].map(([id, bytes]) =>
      blobs.set(`${COVER_PREFIX}${id}`, new Blob([bytes])),
    ),
  )
  await blobs.setJSON(SUMMARY_KEY, {
    ...summary,
    updatedAt: new Date().toISOString(),
  })
  // Drop covers nothing uses any more. Decide from what is stored NOW, not
  // from this request, so two pushes that overlap cannot delete each other's
  // covers. A failure here only leaves a few small files behind.
  try {
    const current = await blobs.get(SUMMARY_KEY, { type: "json" })
    const inUse = new Set(
      [...(current?.recentTracks ?? []), ...(current?.topTracks ?? [])]
        .map(t => t.cover)
        .filter(Boolean),
    )
    const { blobs: stored } = await blobs.list({ prefix: COVER_PREFIX })
    await Promise.all(
      stored
        .filter(({ key }) => !inUse.has(key.slice(COVER_PREFIX.length)))
        .map(({ key }) => blobs.delete(key)),
    )
  } catch (error) {
    console.error("Listening: could not remove old covers:", error)
  }
  return new Response(null, { status: 204 })
}

async function handleCover(id) {
  if (!COVER_ID_RE.test(id)) return json({ error: "Bad cover id" }, 400)
  const bytes = await store().get(`${COVER_PREFIX}${id}`, {
    type: "arrayBuffer",
  })
  if (!bytes) return json({ error: "Not found" }, 404)
  return new Response(bytes, {
    status: 200,
    headers: {
      "Content-Type": "image/jpeg",
      // The id is a hash of the image, so the address never changes meaning.
      "Cache-Control": "public, max-age=604800, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  })
}

export default async function handler(req) {
  try {
    if (req.method === "POST") return await handleWrite(req)
    if (req.method !== "GET") {
      return json({ message: "Method not allowed" }, 405)
    }
    const cover = new URL(req.url).searchParams.get("cover")
    if (cover !== null) return await handleCover(cover)

    const stored = await store().get(SUMMARY_KEY, { type: "json" })
    if (!stored) return json({ message: "No listening data yet" }, 404)
    return json(toResponse(stored), 200)
  } catch (error) {
    console.error("Error in listening function:", error)
    return json({ message: "Failed to load listening data" }, 500)
  }
}
