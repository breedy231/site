import { resolveKinds } from "./kinds.js"

// Checks a parsed game file for mistakes the schema's field types cannot see.
// Returns a list of messages; empty means fine. Used by the content schema
// (src/content.config.ts), which turns each message into a build error.
// Every optional part of the game may be missing.

// Must match ID_RE and SLUG_RE in netlify/functions/game-progress.js.
const KEY_RE = /^[A-Za-z0-9_-]{1,64}$/
const SLUG_RE = /^[a-z0-9-]{1,40}$/

export function gameProblems(game) {
  const problems = []
  const kinds = resolveKinds(game.kinds)
  const regions = game.regions || []
  const stats = game.stats || []
  const hud = game.hud || {}

  if (!SLUG_RE.test(game.slug)) {
    problems.push(
      `Slug "${game.slug}" must be 1-40 lowercase letters, digits or "-"; the server refuses any other`,
    )
  }

  const ids = new Set()
  for (const region of regions) {
    for (const item of region.items || []) {
      if (ids.has(item.id)) {
        problems.push(`Duplicate item id "${item.id}"`)
      }
      ids.add(item.id)
      if (!Object.hasOwn(kinds, item.kind)) {
        problems.push(`Item "${item.id}" has unknown kind "${item.kind}"`)
      }
    }
  }

  const hudKinds = [
    hud.inventory?.kind,
    ...(hud.counters || []).map(c => c.kind),
    ...(hud.readouts || []).map(c => c.kind),
  ].filter(Boolean)
  for (const kind of hudKinds) {
    if (!Object.hasOwn(kinds, kind)) {
      problems.push(`hud references unknown kind "${kind}"`)
    }
  }

  for (const id of game.route || []) {
    if (!ids.has(id)) {
      problems.push(`Route references unknown item "${id}"`)
    }
  }

  // Custom items are stored under their region's id.
  const regionIds = new Set()
  for (const region of regions) {
    if (regionIds.has(region.id)) {
      problems.push(`Duplicate region id "${region.id}"`)
    }
    regionIds.add(region.id)
  }

  const statKeys = new Set()
  for (const stat of stats) {
    statKeys.add(stat.key)
    if (!KEY_RE.test(stat.key)) {
      problems.push(
        `Stat key "${stat.key}" must be 1-64 letters, digits, "_" or "-"; the server drops any other`,
      )
    }
  }

  for (const id of hud.inventory?.order || []) {
    if (!ids.has(id)) {
      problems.push(`hud.inventory.order references unknown item "${id}"`)
    }
  }

  for (const part of ["counters", "readouts"]) {
    for (const entry of hud[part] || []) {
      if (entry.stat && !statKeys.has(entry.stat)) {
        problems.push(`hud.${part} references unknown stat "${entry.stat}"`)
      }
    }
  }

  return problems
}
