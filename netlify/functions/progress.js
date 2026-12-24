// netlify/functions/progress.js
// Cross-device sync for the language tracker, backed by Netlify Blobs.
// Guarded by the same signed cookie that auth.js issues.
//
//   GET  /api/progress[?plan=<slug>] -> { checked, start }   (default if nothing stored yet)
//   POST /api/progress[?plan=<slug>]  { checked, start }      -> 204
//
// Daily copies of the stored record (see lib/progress-backups.js), for the same
// plan param. The cookie check above covers them.
//
//   GET  ?plan=<slug>&backups=1       -> { backups: [name, ...] }, newest first
//   GET  ?plan=<slug>&backup=<name>   -> that copy, or 404
//   POST ?plan=<slug>&restore=<name>  -> { restored: name }; no body is read
//
// On POST, `start` must be a real YYYY-MM-DD date (else the plan default is
// saved) and `checked` must be an object (else {} is saved).
//
// No `plan` param keeps the original behavior (key "progress", honeymoon
// default start) so the archived honeymoon page needs no changes.

import { getStore } from "@netlify/blobs"
import { isAuthed } from "./lib/auth-cookie.js"
import { isRealDate } from "./lib/real-date.js"
import {
  backupBeforeSave,
  parseBackupRequest,
  readStoredForBackup,
  serveBackupAction,
} from "./lib/progress-backups.js"

const STORE_NAME = "lang-plan"
const MAX_BODY_BYTES = 64 * 1024

// Whitelist of known plans: query value -> { blob key, default start date }.
// `plan` omitted/absent maps to the legacy honeymoon plan for backward compat.
const PLANS = {
  default: { key: "progress", start: "2026-06-08" },
  spanish: { key: "spanish", start: "2026-11-02" },
}

const json = (body, status) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  })

// Accept only the shape the client owns; ignore anything else that's posted.
function sanitize(input, defaultStart) {
  const out = { checked: {}, start: defaultStart }
  if (input && typeof input === "object") {
    if (isRealDate(input.start)) out.start = input.start
    if (
      input.checked &&
      typeof input.checked === "object" &&
      !Array.isArray(input.checked)
    ) {
      for (const [id, v] of Object.entries(input.checked)) {
        if (v) out.checked[id] = 1
      }
    }
  }
  return out
}

export default async function handler(req) {
  if (!isAuthed(req)) return json({ error: "Unauthorized" }, 401)

  const url = new URL(req.url)
  const planParam = url.searchParams.get("plan")
  const plan = PLANS[planParam ?? "default"]
  if (!plan) return json({ error: "Unknown plan" }, 400)

  // Strong consistency so a write on one device is immediately visible on another.
  const openStore = () => getStore({ name: STORE_NAME, consistency: "strong" })

  const backupRequest = parseBackupRequest(url, req.method)
  if (backupRequest) {
    return serveBackupAction({
      ...backupRequest,
      kind: "lang",
      key: plan.key,
      openMainStore: openStore,
      build: copy => sanitize(copy, plan.start),
      now: new Date(),
    })
  }

  if (req.method === "GET") {
    try {
      const data = await openStore().get(plan.key, { type: "json" })
      return json(data ?? { checked: {}, start: plan.start }, 200)
    } catch (error) {
      console.error("Error in progress function:", error)
      return json({ error: "Failed to load progress" }, 500)
    }
  }

  if (req.method === "POST") {
    let rawText
    try {
      rawText = await req.text()
    } catch {
      return json({ error: "Bad request" }, 400)
    }
    // Limits what is parsed and stored; the body is already read by now.
    if (Buffer.byteLength(rawText, "utf8") > MAX_BODY_BYTES) {
      return json({ error: "Payload too large" }, 413)
    }
    let body
    try {
      body = JSON.parse(rawText)
    } catch {
      return json({ error: "Bad request" }, 400)
    }
    // Valid JSON that is not an object would sanitize to the defaults and
    // overwrite the saved progress; refuse it instead.
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return json({ error: "Bad request" }, 400)
    }
    try {
      const store = openStore()
      // Daily copy of what is about to be overwritten; cannot fail the save.
      await backupBeforeSave({
        kind: "lang",
        key: plan.key,
        record: await readStoredForBackup(store, plan.key),
        now: new Date(),
      })
      await store.setJSON(plan.key, sanitize(body, plan.start))
    } catch (error) {
      console.error("Error in progress function:", error)
      return json({ error: "Failed to save progress" }, 500)
    }
    return new Response(null, { status: 204 })
  }

  return json({ error: "Method Not Allowed" }, 405)
}
