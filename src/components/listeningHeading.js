// Heading for the "Top Tracks" list on /now. The home job pushes the list
// weekly; if it stops, say which week the list is from instead of "this week".

const FRESH_HEADING = "Top Tracks This Week"
const MAX_FRESH_AGE_MS = 8 * 24 * 60 * 60 * 1000

export function topTracksHeading(updatedAt, now) {
  if (typeof updatedAt !== "string" || updatedAt === "") return FRESH_HEADING
  const updated = new Date(updatedAt)
  const age = now.getTime() - updated.getTime()
  if (Number.isNaN(age) || age < 0 || age <= MAX_FRESH_AGE_MS) {
    return FRESH_HEADING
  }
  const day = updated.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  })
  return `Top Tracks (week to ${day})`
}
