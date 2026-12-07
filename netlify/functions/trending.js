// netlify/functions/trending.js
// "Now Trending" deck: aggregates Wikipedia's daily most-viewed articles over
// the last 14 complete days into a Heads Up-friendly word list.

import {
  DAYS_TO_FETCH,
  START_OFFSET_DAYS,
  dateParts,
  rankWords,
} from "./lib/trending.js"

const USER_AGENT = "brendanreed-site/1.0"

async function fetchDay(daysAgo) {
  const { year, month, day } = dateParts(daysAgo)
  const url = `https://wikimedia.org/api/rest_v1/metrics/pageviews/top/en.wikipedia/all-access/${year}/${month}/${day}`
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
    })
    if (!res.ok) return []
    const data = await res.json()
    return data?.items?.[0]?.articles || []
  } catch (error) {
    console.error(
      `trending: failed to fetch pageviews for ${year}-${month}-${day}`,
      error,
    )
    return []
  }
}

async function buildTrendingWords() {
  const offsets = Array.from(
    { length: DAYS_TO_FETCH },
    (_, i) => START_OFFSET_DAYS + i,
  )
  const days = await Promise.all(offsets.map(fetchDay))

  return rankWords(days)
}

export default async function handler(req) {
  if (req.method !== "GET") {
    return new Response(JSON.stringify({ message: "Method not allowed" }), {
      status: 405,
      headers: { "Content-Type": "application/json" },
    })
  }

  try {
    const words = await buildTrendingWords()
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
    return new Response(
      JSON.stringify({ message: error.message || "Internal server error" }),
      {
        status: 500,
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
        },
      },
    )
  }
}
