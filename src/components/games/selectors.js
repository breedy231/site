import { MAX_CUSTOM_PER_REGION } from "../../../netlify/functions/lib/progress-limits.js"

// An item is "done" if it was hand-ticked in the progress blob OR Steam says
// one of its achievements is unlocked. Steam-derived done flags are never
// written back to the blob — they're a read-only overlay.

export const steamNamesFor = item => {
  const steam = item?.steam
  if (!steam) return []
  return Array.isArray(steam) ? steam : [steam]
}

// Unlock timestamp (unix seconds) if Steam confirms this item, else null.
export const steamUnlockAt = (item, achievements) => {
  if (!achievements) return null
  for (const name of steamNamesFor(item)) {
    const at = achievements[name]
    if (at !== undefined && at !== null) return at
  }
  return null
}

export const isItemDone = (item, state, achievements) =>
  Boolean(state?.done?.[item.id]) || steamUnlockAt(item, achievements) !== null

export const countDone = (items, state, achievements) =>
  items.filter(item => isItemDone(item, state, achievements)).length

// What to do next, in priority order:
//   1. the pinned item, if it exists and isn't done
//   2. the first undone item on the game's suggested `route` (ids)
//   3. the first undone item in document order
// `items` must already be in document order.
export const pickNextUp = (items, state, achievements, route = []) => {
  const undone = item => item && !isItemDone(item, state, achievements)
  const byId = id => items.find(item => item.id === id)

  const pin = state?.pin
  if (pin) {
    const pinned = byId(pin)
    if (undone(pinned)) return pinned
  }
  for (const id of route) {
    const step = byId(id)
    if (undone(step)) return step
  }
  return items.find(undone) || null
}

// Whether a region can take one more custom item. The server keeps only the
// first MAX_CUSTOM_PER_REGION and still answers 204, so the page stops there.
export const canAddCustom = (custom, regionId) =>
  (custom?.[regionId]?.length ?? 0) < MAX_CUSTOM_PER_REGION

export const flattenItems = (regions, custom = {}) =>
  regions.flatMap(region => [...region.items, ...(custom[region.id] || [])])

// The route steps after the current objective that are still undone.
export const pickWaypoints = (
  items,
  state,
  achievements,
  route = [],
  currentId = null,
  limit = 2,
) => {
  const out = []
  for (const id of route) {
    if (id === currentId) continue
    const item = items.find(i => i.id === id)
    if (!item || isItemDone(item, state, achievements)) continue
    out.push(item)
    if (out.length >= limit) break
  }
  return out
}

export const PLAYING_WINDOW_DAYS = 30

const DAY_MS = 24 * 60 * 60 * 1000
const CLOCK_SKEW_MS = 5 * 60 * 1000

// "What I'm playing": the game whose progress changed most recently, if that
// was within PLAYING_WINDOW_DAYS. `progressBySlug` maps slug -> record, where
// a record may carry `updatedAt` (ISO string). `now` is a Date or ms number,
// passed in so this stays pure. Steam is not consulted (achievements = null).
export const pickPlayingGame = (games, progressBySlug, now) => {
  const nowMs = now instanceof Date ? now.getTime() : Number(now)
  if (Number.isNaN(nowMs)) return null
  let best = null
  let bestAt = -Infinity

  for (const game of games) {
    const record = progressBySlug?.[game.slug]
    if (typeof record?.updatedAt !== "string") continue
    const at = Date.parse(record.updatedAt)
    if (Number.isNaN(at)) continue
    if (at > nowMs + CLOCK_SKEW_MS) continue
    if (at < nowMs - PLAYING_WINDOW_DAYS * DAY_MS) continue
    // Strictly later wins, so a tie keeps the earlier game in the array.
    if (at > bestAt) {
      best = { game, record }
      bestAt = at
    }
  }
  if (!best) return null

  const { game, record } = best
  const items = flattenItems(game.regions ?? [], record.custom ?? {})
  const nextUp = pickNextUp(items, record, null, game.route ?? [])
  return {
    slug: game.slug,
    name: game.title,
    nextUp,
    done: countDone(items, record, null),
    total: items.length,
    complete: items.length > 0 && nextUp === null,
  }
}

// The status word on the HUD. A failed save or first load must not read as
// "editing" (STATUS_LIGHTS in VisorHud.jsx has no entry for the two error
// texts, so their lights stay off).
export const statusLabel = ({ status, canEdit, loaded }) => {
  if (status === "loading") return "loading…"
  if (status === "saving") return "saving…"
  if (status === "error" && !loaded) return "not loaded"
  if (status === "error" && canEdit) return "not saved"
  return canEdit ? "editing" : "read-only"
}
