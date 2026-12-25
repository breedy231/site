// netlify/functions/game-progress.js
// Per-game progress store for the game checklist tracker, backed by Netlify Blobs.
// Public reads, key-gated writes. X-Tracker-Key must match GAME_TRACKER_KEY
// (a low-stakes passphrase, separate from TRACKER_KEY, which also gates the
// paid reading-soundtrack calls); falls back to TRACKER_KEY when unset.
//
//   GET  /api/game-progress?game=<slug>              -> stored JSON, or {}
//   PUT  /api/game-progress?game=<slug>  { ... }      -> 204
//   POST /api/game-progress?game=<slug>  { ... }      -> 204 (same as PUT)
//
// Optional request header on PUT and POST: X-Base-Updated-At, the `updatedAt`
// of the record the client loaded, or `none` if that record had no `updatedAt`
// (nothing stored, or saved before the stamp existed). Without it the save is
// unconditional and answers 204, as above. With it the save only goes through
// if the stored record still has that `updatedAt`:
//
//   same     -> 200 { updatedAt: <new stamp> }
//   changed  -> 409 { error, current: <stored record, or {}> }, nothing written
//               (also when another save lands between our read and write)
//
// Both answers carry Cache-Control: no-store.
//
// Daily copies of the stored record (see lib/progress-backups.js). All three
// need the write key; the plain GET above stays public.
//
//   GET  ?game=<slug>&backups=1           -> { backups: [name, ...] }, newest first
//   GET  ?game=<slug>&backup=<name>       -> that copy, or 404
//   POST ?game=<slug>&restore=<name>      -> { restored: name }; no body is read
//
// Every accepted write stamps `updatedAt` (server clock, ISO string) on the
// stored record; a client-sent `updatedAt` is ignored. The /now "Playing"
// card uses it to find the game changed most recently.

import { getStore } from "@netlify/blobs"
import { isAuthedForWrite } from "./lib/tracker-key.js"
import {
  backupBeforeSave,
  parseBackupRequest,
  readStoredForBackup,
  serveBackupAction,
} from "./lib/progress-backups.js"
import {
  MAX_CUSTOM_NAME,
  MAX_CUSTOM_PER_REGION,
  MAX_NOTE,
  MAX_STAT,
} from "./lib/progress-limits.js"

const STORE_NAME = "game-tracker"
const MAX_BODY_BYTES = 64 * 1024

const SLUG_RE = /^[a-z0-9-]{1,40}$/
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/
const CUSTOM_KINDS = new Set(["boss", "item", "quest", "area"])

const json = (body, status, headers = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  })

const NO_STORE = { "Cache-Control": "no-store" }

// Accept only the shape the client owns; ignore anything else that's sent.
function sanitize(input) {
  const out = {
    stats: {},
    done: {},
    notes: {},
    pin: null,
    custom: {},
    closed: {},
  }
  if (!input || typeof input !== "object") return out

  if (input.stats && typeof input.stats === "object") {
    for (const [key, v] of Object.entries(input.stats)) {
      if (!ID_RE.test(key)) continue
      if (typeof v !== "string" && !Number.isFinite(v)) continue
      out.stats[key] = String(v).slice(0, MAX_STAT)
    }
  }

  if (input.done && typeof input.done === "object") {
    for (const [id, v] of Object.entries(input.done)) {
      if (!ID_RE.test(id)) continue
      if (v) out.done[id] = true
    }
  }

  if (input.notes && typeof input.notes === "object") {
    for (const [id, v] of Object.entries(input.notes)) {
      if (!ID_RE.test(id)) continue
      if (typeof v !== "string" || v.length === 0) continue
      out.notes[id] = v.slice(0, MAX_NOTE)
    }
  }

  if (typeof input.pin === "string" && ID_RE.test(input.pin)) {
    out.pin = input.pin
  }

  if (input.custom && typeof input.custom === "object") {
    for (const [regionId, list] of Object.entries(input.custom)) {
      if (!ID_RE.test(regionId)) continue
      if (!Array.isArray(list)) continue
      const cleaned = []
      for (const entry of list.slice(0, MAX_CUSTOM_PER_REGION)) {
        if (!entry || typeof entry !== "object") continue
        const { id, kind, name } = entry
        if (typeof id !== "string" || !ID_RE.test(id)) continue
        if (typeof kind !== "string" || !CUSTOM_KINDS.has(kind)) continue
        if (typeof name !== "string" || name.length === 0) continue
        cleaned.push({ id, kind, name: name.slice(0, MAX_CUSTOM_NAME) })
      }
      if (cleaned.length > 0) out.custom[regionId] = cleaned
    }
  }

  if (input.closed && typeof input.closed === "object") {
    for (const [regionId, v] of Object.entries(input.closed)) {
      if (!ID_RE.test(regionId)) continue
      if (v) out.closed[regionId] = true
    }
  }

  return out
}

// null when the request carries the write key, else the 503 / 401 to send.
function denyUnlessAuthed(req) {
  const auth = isAuthedForWrite(
    req,
    process.env.GAME_TRACKER_KEY ? "GAME_TRACKER_KEY" : "TRACKER_KEY",
  )
  if (!auth.configured) {
    return json({ error: "GAME_TRACKER_KEY not configured" }, 503)
  }
  if (!auth.ok) return json({ error: "Unauthorized" }, 401)
  return null
}

const openStore = () => getStore({ name: STORE_NAME, consistency: "strong" })

// The `updatedAt` a stored record counts as having: its stamp, else "none".
const versionOf = data =>
  typeof data?.updatedAt === "string" ? data.updatedAt : "none"

const conflict = data =>
  json(
    {
      error: "Progress changed on another device",
      current: data ?? {},
    },
    409,
    NO_STORE,
  )

// A save that names the version it started from (X-Base-Updated-At). Refuses
// with 409 if the stored record has moved on, including when another save
// lands between the read here and the write.
async function saveIfUnchanged({ store, game, base, now, record }) {
  const stored = await store.getWithMetadata(game, { type: "json" })
  const data = stored ? stored.data : null
  if (base !== versionOf(data)) return conflict(data)

  await backupBeforeSave({ kind: "game", key: game, record: data, now })

  let options
  if (!stored) options = { onlyIfNew: true }
  else if (stored.etag) options = { onlyIfMatch: stored.etag }
  const written = await store.setJSON(game, record, options)
  if (written?.modified === false) {
    const latest = await store.getWithMetadata(game, { type: "json" })
    return conflict(latest ? latest.data : null)
  }
  return json({ updatedAt: record.updatedAt }, 200, NO_STORE)
}

async function handleWrite(req, game) {
  const denied = denyUnlessAuthed(req)
  if (denied) return denied

  let rawText
  try {
    rawText = await req.text()
  } catch {
    // The client dropped mid-upload and the body stream failed.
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
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return json({ error: "Bad request" }, 400)
  }

  const base = req.headers.get("x-base-updated-at")

  try {
    const store = openStore()
    const now = new Date()
    if (base !== null) {
      return await saveIfUnchanged({
        store,
        game,
        base,
        now,
        record: { ...sanitize(body), updatedAt: now.toISOString() },
      })
    }
    // Daily copy of what is about to be overwritten; cannot fail the save.
    await backupBeforeSave({
      kind: "game",
      key: game,
      record: await readStoredForBackup(store, game),
      now,
    })
    await store.setJSON(game, {
      ...sanitize(body),
      updatedAt: now.toISOString(),
    })
  } catch (error) {
    console.error("Error in game-progress function:", error)
    return json({ error: "Failed to save progress" }, 500)
  }
  return new Response(null, { status: 204 })
}

export default async function handler(req) {
  const url = new URL(req.url)
  const game = url.searchParams.get("game")
  if (!game || !SLUG_RE.test(game)) {
    return json({ error: "Bad game slug" }, 400)
  }

  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204 })
  }

  const backupRequest = parseBackupRequest(url, req.method)
  if (backupRequest) {
    const denied = denyUnlessAuthed(req)
    if (denied) return denied
    const now = new Date()
    return serveBackupAction({
      ...backupRequest,
      kind: "game",
      key: game,
      openMainStore: openStore,
      build: copy => ({ ...sanitize(copy), updatedAt: now.toISOString() }),
      now,
    })
  }

  if (req.method === "GET") {
    let data
    try {
      const store = openStore()
      data = await store.get(game, { type: "json" })
    } catch (error) {
      console.error("Error in game-progress function:", error)
      return json({ error: "Failed to load progress" }, 500)
    }
    return new Response(JSON.stringify(data ?? {}), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      },
    })
  }

  if (req.method === "PUT" || req.method === "POST") {
    return handleWrite(req, game)
  }

  return json({ error: "Method Not Allowed" }, 405)
}
