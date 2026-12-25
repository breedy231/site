// netlify/functions/history.js
// Trakt watch history with automatic token refresh via Netlify Blobs

import { isAuthedForWrite } from "./lib/tracker-key.js"
import { getTokens, refreshTokens } from "./lib/trakt-tokens.js"

// A missing poster is allowed, so TMDB gets a short limit. Trakt gets longer.
const TMDB_TIMEOUT_MS = 3000
const TRAKT_TIMEOUT_MS = 8000

// Read at call time (not module load) so env changes take effect.
const getTmdbApiKey = () =>
  process.env.TMDB_API_KEY || process.env.GATSBY_TMDB_API_KEY

function traktHeaders(accessToken) {
  return {
    "Content-Type": "application/json",
    "User-Agent": "brendanreed-site/1.0",
    Authorization: `Bearer ${accessToken}`,
    "trakt-api-version": "2",
    "trakt-api-key":
      process.env.TRAKT_CLIENT_ID || process.env.GATSBY_TRAKT_CLIENT_ID,
  }
}

async function getTMDBImage(type, id) {
  const apiKey = getTmdbApiKey()
  if (!id || !apiKey) return null

  try {
    const response = await fetch(
      `https://api.themoviedb.org/3/${type}/${id}?api_key=${apiKey}`,
      { signal: AbortSignal.timeout(TMDB_TIMEOUT_MS) },
    )
    if (!response.ok) return null

    const data = await response.json()
    return data.poster_path
      ? `https://image.tmdb.org/t/p/w300${data.poster_path}`
      : null
  } catch (error) {
    console.error(`Error fetching TMDB image for ${type} ${id}:`, error)
    return null
  }
}

// Messages written for the public response. Any other error that reaches the
// outer catch is logged but answered with a fixed message.
class PublicError extends Error {
  constructor(message, status = 500) {
    super(message)
    this.name = "PublicError"
    this.status = status
  }
}

// Each signal also covers reading the reply body, so it is passed to fetch and
// never cleared early. A timeout is a DOMException named "TimeoutError".
async function fetchHistory(accessToken) {
  try {
    return await fetchTraktHistory(accessToken)
  } catch (error) {
    if (error?.name === "TimeoutError") {
      console.error("Trakt history call timed out")
      throw new PublicError("Trakt did not answer in time", 504)
    }
    throw error
  }
}

async function fetchTraktHistory(accessToken) {
  const headers = traktHeaders(accessToken)

  const [episodesRes, moviesRes] = await Promise.all([
    fetch(
      "https://api.trakt.tv/users/me/history/episodes?limit=3&extended=full",
      { headers, signal: AbortSignal.timeout(TRAKT_TIMEOUT_MS) },
    ),
    fetch(
      "https://api.trakt.tv/users/me/history/movies?limit=3&extended=full",
      { headers, signal: AbortSignal.timeout(TRAKT_TIMEOUT_MS) },
    ),
  ])

  if (episodesRes.status === 401 || moviesRes.status === 401) {
    return { authFailed: true }
  }

  if (!episodesRes.ok || !moviesRes.ok) {
    const failedRes = !episodesRes.ok ? episodesRes : moviesRes
    const contentType = failedRes.headers.get("content-type") || ""
    if (contentType.includes("text/html")) {
      throw new PublicError(
        `Trakt API blocked (status ${failedRes.status}) — possible Cloudflare challenge`,
      )
    }
    // Log Trakt's reply here; the thrown PublicError message is shown publicly.
    const errorText = await failedRes.text()
    console.error(
      `Trakt history error body (${failedRes.status}):`,
      errorText.slice(0, 500),
    )
    throw new PublicError(`Failed to fetch history (${failedRes.status})`)
  }

  const [episodes, movies] = await Promise.all([
    episodesRes.json(),
    moviesRes.json(),
  ])

  return { authFailed: false, episodes, movies }
}

async function enrichWithPosters(episodes, movies) {
  if (!getTmdbApiKey()) return { episodes, movies }

  const [showImages, movieImages] = await Promise.all([
    Promise.all(episodes.map(ep => getTMDBImage("tv", ep.show?.ids?.tmdb))),
    Promise.all(movies.map(mv => getTMDBImage("movie", mv.movie?.ids?.tmdb))),
  ])

  return {
    episodes: episodes.map((ep, i) => ({ ...ep, image: showImages[i] })),
    movies: movies.map((mv, i) => ({ ...mv, image: movieImages[i] })),
  }
}

// The message is fixed text: Trakt's replies stay in the function log.
function authRequired(message) {
  return new Response(JSON.stringify({ message, authRequired: true }), {
    status: 401,
    headers: { "Content-Type": "application/json" },
  })
}

export default async function handler(req) {
  if (req.method !== "GET") {
    return new Response(JSON.stringify({ message: "Method not allowed" }), {
      status: 405,
      headers: { "Content-Type": "application/json" },
    })
  }

  // Admin-only: skip initial fetch and go straight to refresh to test the flow.
  // A refresh rewrites the token store, so it needs the tracker key
  // (X-Tracker-Key). Without it the parameter is ignored and this is a normal
  // public read.
  const url = new URL(req.url)
  const forceRefresh =
    url.searchParams.get("force-refresh") === "true" && isAuthedForWrite(req).ok

  try {
    const tokens = await getTokens()

    if (!tokens) {
      return new Response(
        JSON.stringify({
          message: "No Trakt tokens configured",
        }),
        {
          status: 500,
          headers: { "Content-Type": "application/json" },
        },
      )
    }

    let result

    if (forceRefresh) {
      console.log("force-refresh: skipping initial fetch, refreshing tokens")
      result = { authFailed: true }
    } else {
      result = await fetchHistory(tokens.access_token)
    }

    // Auto-refresh on 401 and retry once
    if (result.authFailed) {
      console.log("Trakt token expired or force-refresh — attempting refresh")
      let fresh
      try {
        fresh = await refreshTokens(tokens.refresh_token)
        console.log("Token refresh succeeded, retrying fetch")
      } catch (refreshError) {
        console.error("Token refresh failed:", refreshError)
        // Trakt rotates the refresh token, so a concurrent request that
        // refreshed first makes this one fail. If the store now holds a
        // different pair, use it (once, no loop).
        try {
          const latest = await getTokens()
          if (
            latest?.access_token &&
            latest.access_token !== tokens.access_token
          ) {
            console.log("Using tokens saved by a concurrent refresh")
            fresh = latest
          }
        } catch (rereadError) {
          console.error("Re-reading tokens failed:", rereadError)
        }
        if (!fresh) {
          return authRequired("Token refresh failed. Manual re-auth required.")
        }
      }

      result = await fetchHistory(fresh.access_token)
      if (result.authFailed) {
        return authRequired(
          "Auth still failing after token refresh. Manual re-auth required.",
        )
      }
    }

    const enriched = await enrichWithPosters(result.episodes, result.movies)

    return new Response(
      JSON.stringify({
        tv: enriched.episodes,
        movies: enriched.movies,
      }),
      {
        status: 200,
        headers: { "Content-Type": "application/json" },
      },
    )
  } catch (error) {
    console.error("Error fetching history:", error)
    return new Response(
      JSON.stringify({
        message:
          error instanceof PublicError
            ? error.message
            : "Internal server error",
      }),
      {
        status: error instanceof PublicError ? error.status : 500,
        headers: { "Content-Type": "application/json" },
      },
    )
  }
}
