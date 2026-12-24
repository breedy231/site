// netlify/functions/lib/progress-backups.js
// One copy per UTC day of a saved progress record, taken just before a save
// overwrites it, so a bad save always has something to go back to.
//
// Own store ("progress-backups"); never written into "game-tracker" or
// "lang-plan". Keys: <kind>/<key>/YYYY-MM-DD, where kind is "game" or "lang"
// and key is the blob key of the record (e.g. game/elden-ring/2026-12-24).
// The newest 30 copies per record are kept.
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
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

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
    .filter(k => k.startsWith(prefix) && DATE_RE.test(k.slice(prefix.length)))
    .sort()
  const stale = dated.slice(0, Math.max(0, dated.length - KEEP))
  const results = await Promise.allSettled(stale.map(k => store.delete(k)))
  for (const result of results) {
    if (result.status === "rejected") {
      console.error("Progress backup failed:", result.reason)
    }
  }
}
