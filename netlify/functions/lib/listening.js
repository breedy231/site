// netlify/functions/lib/listening.js
// Pure checks for the listening summary a home job pushes to /api/listening.
// Nothing sent by the job is trusted: only known fields are kept, strings are
// cut to size, and a cover must be a small JPEG.

export const COVER_ID_RE = /^[a-f0-9]{16,64}$/
export const MAX_RECENT = 10
export const MAX_TOP = 5
export const MAX_COVERS = MAX_RECENT + MAX_TOP
export const MAX_COVER_BYTES = 60 * 1024

const str = (value, max) =>
  typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null

// Returns the decoded JPEG bytes, or null if `value` is not a base64 JPEG of
// an acceptable size.
export function decodeCover(value) {
  if (typeof value !== "string" || value.length === 0) return null
  // 4 base64 characters carry 3 bytes: refuse an oversized one before decoding.
  if (value.length > Math.ceil(MAX_COVER_BYTES / 3) * 4 + 4) return null
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(value)) return null
  const bytes = Buffer.from(value, "base64")
  if (bytes.length < 4 || bytes.length > MAX_COVER_BYTES) return null
  // JPEG files start FF D8 FF.
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) return null
  return bytes
}

function track(input, coverIds) {
  if (!input || typeof input !== "object") return null
  const name = str(input.name, 200)
  const artist = str(input.artist, 200)
  if (!name || !artist) return null
  const cover =
    typeof input.cover === "string" && coverIds.has(input.cover)
      ? input.cover
      : null
  return { name, artist, album: str(input.album, 200), cover }
}

// Returns { summary, covers }: `summary` is what gets stored and served,
// `covers` is a Map of id -> JPEG bytes for the covers the summary uses.
export function sanitizeListening(input) {
  const body = input && typeof input === "object" ? input : {}

  const sent = new Map()
  if (body.covers && typeof body.covers === "object") {
    for (const [id, value] of Object.entries(body.covers)) {
      if (sent.size >= MAX_COVERS) break
      if (!COVER_ID_RE.test(id)) continue
      const bytes = decodeCover(value)
      if (bytes) sent.set(id, bytes)
    }
  }

  const list = (value, max) => (Array.isArray(value) ? value.slice(0, max) : [])

  const recentTracks = []
  for (const raw of list(body.recentTracks, MAX_RECENT)) {
    const base = track(raw, sent)
    if (!base) continue
    const at = Number(raw.timestamp)
    recentTracks.push({
      ...base,
      timestamp: Number.isFinite(at) && at > 0 ? Math.round(at) : null,
    })
  }

  const topTracks = []
  for (const raw of list(body.topTracks, MAX_TOP)) {
    const base = track(raw, sent)
    if (!base) continue
    const plays = Number(raw.playcount)
    topTracks.push({
      ...base,
      playcount:
        Number.isInteger(plays) && plays > 0 ? Math.min(plays, 100000) : 1,
    })
  }

  const used = new Set(
    [...recentTracks, ...topTracks].map(t => t.cover).filter(Boolean),
  )
  const covers = new Map([...sent].filter(([id]) => used.has(id)))
  return { summary: { recentTracks, topTracks }, covers }
}

// The shape the Listening card reads (the same one the Last.fm function gave).
export function toResponse(stored) {
  const image = t => (t.cover ? `/api/listening?cover=${t.cover}` : null)
  return {
    recentTracks: (stored.recentTracks ?? []).map(t => ({
      name: t.name,
      artist: t.artist,
      album: t.album,
      url: null,
      image: image(t),
      isNowPlaying: false,
      timestamp: t.timestamp,
    })),
    topTracks: (stored.topTracks ?? []).map(t => ({
      name: t.name,
      artist: t.artist,
      album: t.album,
      playcount: t.playcount,
      url: null,
      image: image(t),
    })),
    updatedAt: stored.updatedAt ?? null,
  }
}
