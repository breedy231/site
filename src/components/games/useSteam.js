import { useEffect, useState } from "react"
import { EMPTY, createSteamSync } from "./steamSync"

const getApiUrl = () =>
  import.meta.env.DEV ? "/api/steam" : "/.netlify/functions/steam"

const DAY_MS = 24 * 60 * 60 * 1000

export const formatUnlockDate = unixSeconds => {
  if (!unixSeconds) return null
  return new Date(unixSeconds * 1000).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  })
}

// "3.2h this week · last played Sun" — omits whichever half is unknown.
export const formatPlaytimeLine = ({ playtime2w, lastPlayed }) => {
  const parts = []
  if (playtime2w) parts.push(`${(playtime2w / 60).toFixed(1)}h this week`)
  if (lastPlayed) {
    const when = new Date(lastPlayed * 1000)
    const ageMs = Date.now() - when.getTime()
    const label =
      ageMs < 7 * DAY_MS
        ? when.toLocaleDateString(undefined, { weekday: "short" })
        : when.toLocaleDateString(undefined, { month: "short", day: "numeric" })
    parts.push(`last played ${label}`)
  }
  return parts.length > 0 ? parts.join(" · ") : null
}

// Read-only Steam overlay for a game. Fails soft: a failed first load leaves
// the achievement map empty and the tracker behaves exactly as before. Steam
// ticks are never saved to the progress record.
export default function useSteam(appid) {
  const [data, setData] = useState(EMPTY)
  const [loading, setLoading] = useState(Boolean(appid))

  useEffect(() => {
    if (!appid || typeof window === "undefined") {
      setData(EMPTY)
      setLoading(false)
      return
    }

    setLoading(true)

    const sync = createSteamSync({
      url: `${getApiUrl()}?appid=${encodeURIComponent(appid)}`,
      fetchFn: (url, init) => fetch(url, init),
      // Called for the first answer (good or empty) and for later changes.
      onData: next => {
        setData(next)
        setLoading(false)
      },
    })
    sync.load()

    // A tab shown again after a while fetches again (the sync decides if).
    const onVisibility = () => {
      if (document.visibilityState === "visible") sync.becameVisible()
    }
    document.addEventListener("visibilitychange", onVisibility)

    return () => {
      sync.stop()
      document.removeEventListener("visibilitychange", onVisibility)
    }
  }, [appid])

  return { ...data, loading }
}
