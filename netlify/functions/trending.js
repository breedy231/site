// netlify/functions/trending.js
// "Now Trending" deck: aggregates Wikipedia's daily most-viewed articles over
// the last 14 complete days into a Heads Up-friendly word list.

import {
  DAYS_TO_FETCH,
  START_OFFSET_DAYS,
  countLoadedDays,
  dateParts,
  hasEnoughDays,
  rankWords,
} from "./lib/trending.js"

const USER_AGENT = "brendanreed-site/1.0"
// Per day. The signal also covers reading the body, so it is never cleared
// early. A timeout is a failed day, like any other error.
const DAY_TIMEOUT_MS = 6000

// Resolves to the day's article array, or null if the day failed to load. An
// empty array (`articles: []`) is a loaded day; a 200 answer with no article
// list at all is a failed one.
async function fetchDay(daysAgo) {
  const { year, month, day } = dateParts(daysAgo)
  const url = `https://wikimedia.org/api/rest_v1/metrics/pageviews/top/en.wikipedia/all-access/${year}/${month}/${day}`
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
      signal: AbortSignal.timeout(DAY_TIMEOUT_MS),
    })
    if (!res.ok) return null
    const data = await res.json()
    const articles = data?.items?.[0]?.articles
    if (Array.isArray(articles)) return articles
    // A 200 without an article list (an error payload, `{ items: [] }`) is a
    // failed day. Log the date only, never the body.
    console.error(`trending: no article list for ${year}-${month}-${day}`)
    return null
  } catch (error) {
    console.error(
      `trending: failed to fetch pageviews for ${year}-${month}-${day}`,
      error,
    )
    return null
  }
}

async function buildTrendingWords() {
  const offsets = Array.from(
    { length: DAYS_TO_FETCH },
    (_, i) => START_OFFSET_DAYS + i,
  )
  const days = await Promise.all(offsets.map(fetchDay))

  return { words: rankWords(days), loadedDays: countLoadedDays(days) }
}

export default async function handler(req) {
  if (req.method !== "GET") {
    return new Response(JSON.stringify({ message: "Method not allowed" }), {
      status: 405,
      headers: { "Content-Type": "application/json" },
    })
  }

  try {
    const { words, loadedDays } = await buildTrendingWords()
    if (words.length === 0) {
      // Don't let the CDN cache an empty deck: the client treats it as an
      // error, and a retry has to be able to succeed.
      return new Response(
        JSON.stringify({ message: "No trending data available" }),
        {
          status: 502,
          headers: {
            "Content-Type": "application/json",
            "Cache-Control": "no-store",
          },
        },
      )
    }
    if (!hasEnoughDays(loadedDays)) {
      // Too many days failed: a thin deck must not be cached for 6 hours.
      return new Response(
        JSON.stringify({ message: "Trending data incomplete" }),
        {
          status: 503,
          headers: {
            "Content-Type": "application/json",
            "Cache-Control": "no-store",
          },
        },
      )
    }
    return new Response(
      JSON.stringify({ updated: new Date().toISOString(), words }),
      {
        status: 200,
        headers: {
          "Content-Type": "application/json",
          "Cache-Control":
            "public, max-age=0, s-maxage=21600, stale-while-revalidate=86400",
        },
      },
    )
  } catch (error) {
    console.error("Error building trending deck:", error)
    return new Response(JSON.stringify({ message: "Internal server error" }), {
      status: 500,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      },
    })
  }
}
