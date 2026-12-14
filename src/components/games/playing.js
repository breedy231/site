import { pickPlayingGame } from "./selectors"

// Fetch every game's saved progress in parallel and hand the records to
// `pickPlayingGame`. A failed, non-OK or non-JSON reply counts as a missing
// record for that game, so one bad game never hides the others.
// `getUrl` maps an endpoint name to its URL (dev/prod differ).
export const loadPlayingGame = async (
  games,
  getUrl,
  now,
  fetchFn = globalThis.fetch,
) => {
  if (!games || games.length === 0) return null

  const records = await Promise.all(
    games.map(async game => {
      try {
        const res = await fetchFn(
          `${getUrl("game-progress")}?game=${encodeURIComponent(game.slug)}`,
        )
        if (!res.ok) return null
        return await res.json()
      } catch {
        return null
      }
    }),
  )

  const progressBySlug = {}
  games.forEach((game, i) => {
    if (records[i]) progressBySlug[game.slug] = records[i]
  })
  return pickPlayingGame(games, progressBySlug, now)
}
