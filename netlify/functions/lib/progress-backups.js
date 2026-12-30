// netlify/functions/lib/progress-backups.js
// One copy per UTC day of a saved progress record, taken just before a save
// overwrites it, so a bad save always has something to go back to.
//
// Own store ("progress-backups"); never written into "game-tracker" or
// "lang-plan". Keys: <kind>/<key>/YYYY-MM-DD, where kind is "game" or "lang"
// and key is the blob key of the record (e.g. game/elden-ring/2026-12-24).
// The newest 30 copies per record are kept.
//
// Restoring (see serveBackupAction) first saves the record it is about to
// replace as <kind>/<key>/<YYYY-MM-DD>-before-restore-<ms since epoch>. Those
// names sort right after their day's copy and count toward the 30; a restore
// does not prune, so the count is only brought back down by the next UTC day's
// first save. All dates are UTC days.
//
// Nothing here throws, and each step (the pre-save read, the backup) waits at
// most TIMEOUT_MS, so a hung Blobs call delays a save by up to 4 s in total
// but never fails it: the user's save must not depend on the backup.
//
// Limits, by design: the copy is the state before the first save of the UTC
// day that gets through, so a bad save later the same day does not touch it,
// but good work saved earlier that day is not in it either. If the pre-save
// read or the backup write fails, a later save that day can still make the
// copy, with the state before that later save. A prune that fails is not
// retried until the next UTC day's first save, so the count is "about 30".

import { getStore } from "@netlify/blobs"

const BACKUP_STORE = "progress-backups"
const KEEP = 30
const TIMEOUT_MS = 2000
const MAX_NAME_TRIES = 10
// A copy's name: the UTC day, or the day plus "-before-restore-<ms>".
const NAME_RE = /^\d{4}-\d{2}-\d{2}(-before-restore-\d{1,16})?$/

export const backupPrefix = (kind, key) => `${kind}/${key}/`

// Resolves with `work`'s result, or rejects after TIMEOUT_MS so a hung Blobs
// call cannot hold up the save. The timer is cleared as soon as `work` settles.
function withTimeout(work) {
  let timer
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(
      () => reject(new Error("Timed out after " + TIMEOUT_MS + " ms")),
      TIMEOUT_MS,
    )
  })
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer))
}

// The record as stored now, or undefined if it cannot be read in time.
// Never throws.
export async function readStoredForBackup(store, key) {
  try {
    return await withTimeout(store.get(key, { type: "json" }))
  } catch (error) {
    console.error("Progress pre-save read failed:", error)
    return undefined
  }
}

// `record` is what is stored now, before the save. Nothing stored: nothing to
// keep. The day's first save keeps the state from before it (`onlyIfNew`);
// later saves that day change nothing.
export async function backupBeforeSave({ kind, key, record, now }) {
  if (record === null || record === undefined) return
  try {
    await withTimeout(copyAndPrune({ kind, key, record, now }))
  } catch (error) {
    console.error("Progress backup failed:", error)
  }
}

async function copyAndPrune({ kind, key, record, now }) {
  const store = getStore({ name: BACKUP_STORE, consistency: "strong" })
  const prefix = backupPrefix(kind, key)
  const date = now.toISOString().slice(0, 10)
  const written = await store.setJSON(prefix + date, record, {
    onlyIfNew: true,
  })
  if (written?.modified !== true) return

  const { blobs } = await store.list({ prefix })
  const dated = blobs
    .map(blob => blob.key)
    .filter(k => k.startsWith(prefix) && NAME_RE.test(k.slice(prefix.length)))
    .sort()
  const stale = dated.slice(0, Math.max(0, dated.length - KEEP))
  const results = await Promise.allSettled(stale.map(k => store.delete(k)))
  for (const result of results) {
    if (result.status === "rejected") {
      console.error("Progress backup failed:", result.reason)
    }
  }
}

// ---- list, read and restore -------------------------------------------------

const json = (body, status) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  })

// Which backup request is this, if any? null means "not one": the caller
// carries on with its normal read or write. Only GET lists and reads, only
// POST restores; the name is not checked here.
export function parseBackupRequest(url, method) {
  const params = url.searchParams
  if (method === "GET") {
    if (params.has("backup")) {
      return { action: "read", name: params.get("backup") }
    }
    if (params.get("backups") === "1") return { action: "list" }
  }
  if (method === "POST" && params.has("restore")) {
    return { action: "restore", name: params.get("restore") }
  }
  return null
}

// Answers a request from parseBackupRequest. The caller has already done auth.
//   openMainStore  () => the store that holds the live record
//   build          (copy) => what to save over the live record
// An invalid name is refused before any store is opened. Errors are logged
// without record content.
/**
 * @param {{
 *   action: string,
 *   name?: string | null,
 *   kind: string,
 *   key: string,
 *   openMainStore: () => any, // a Netlify Blobs store; its type is not worth restating here
 *   build: (copy: any) => any, // takes a parsed stored record, returns the one to save
 *   now: Date,
 * }} options
 */
export async function serveBackupAction({
  action,
  name,
  kind,
  key,
  openMainStore,
  build,
  now,
}) {
  if (action !== "list" && !NAME_RE.test(name)) {
    return json({ error: "Bad backup name" }, 400)
  }
  const prefix = backupPrefix(kind, key)
  const failure =
    action === "restore" ? "Failed to restore" : "Failed to load backups"
  try {
    const store = getStore({ name: BACKUP_STORE, consistency: "strong" })

    if (action === "list") {
      const { blobs } = await store.list({ prefix })
      const names = blobs
        .map(blob => blob.key)
        .filter(
          k => k.startsWith(prefix) && NAME_RE.test(k.slice(prefix.length)),
        )
        .map(k => k.slice(prefix.length))
        .sort()
        .reverse()
      return json({ backups: names }, 200)
    }

    const copy = await store.get(prefix + name, { type: "json" })
    if (copy === null || copy === undefined) {
      return json({ error: "No such backup" }, 404)
    }
    if (action === "read") return json(copy, 200)

    // A copy that is not a plain object would sanitize to an empty record and
    // blank the live one.
    if (typeof copy !== "object" || Array.isArray(copy)) {
      throw new Error("Backup " + name + " is not an object")
    }
    const mainStore = openMainStore()
    // A plain read, not readStoredForBackup: a restore must fail loudly if it
    // cannot see what it is about to replace.
    const current = await mainStore.get(key, { type: "json" })
    if (current !== null && current !== undefined) {
      await saveBeforeRestore({ store, prefix, current, now })
    }
    await mainStore.setJSON(key, build(copy))
    return json({ restored: name }, 200)
  } catch (error) {
    console.error("Progress backup request failed:", error)
    return json({ error: failure }, 500)
  }
}

// Keep the record about to be replaced. Throws if it cannot be kept: unlike a
// daily backup, a restore does not go ahead without it. Two restores in the
// same millisecond collide on the name; the later one takes the next ms.
async function saveBeforeRestore({ store, prefix, current, now }) {
  const date = now.toISOString().slice(0, 10)
  let ms = now.getTime()
  for (let tries = 0; tries < MAX_NAME_TRIES; tries++, ms++) {
    const written = await store.setJSON(
      `${prefix}${date}-before-restore-${ms}`,
      current,
      { onlyIfNew: true },
    )
    if (written?.modified === true) return
    if (written?.modified !== false) throw new Error("Unexpected write answer")
  }
  throw new Error("No free before-restore name")
}
