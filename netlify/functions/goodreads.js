// netlify/functions/goodreads.js
import { getStore } from "@netlify/blobs"
import { parseWidget, UpstreamError, usableCache } from "./lib/goodreads.js"

const GOODREADS_USER_ID = "21084560"

// Last good answer, served when Goodreads fails. `now-cache` is also the
// store listening.js uses (other keys); it is separate from game-tracker.
const CACHE_STORE = "now-cache"
const CACHE_KEY = "goodreads"
const cacheStore = () => getStore({ name: CACHE_STORE, consistency: "strong" })

const jsonResponse = (body, status, headers = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  })

// Fetch one shelf widget and parse it. Anything that isn't a 2xx widget for
// the shelf asked for is an UpstreamError (-> 502), with the shelf and status
// in the log.
async function fetchShelf(shelf, widget, query) {
  const res = await fetch(
    `https://www.goodreads.com/review/${widget}/${GOODREADS_USER_ID}?shelf=${shelf}${query}`,
    { signal: AbortSignal.timeout(8000) },
  )
  if (!res.ok) {
    throw new UpstreamError(
      `Goodreads shelf "${shelf}" responded with status ${res.status}`,
    )
  }
  let parsed
  try {
    parsed = parseWidget(await res.text())
  } catch (error) {
    if (error instanceof UpstreamError) {
      throw new UpstreamError(
        `Goodreads shelf "${shelf}" (status ${res.status}): ${error.message}`,
      )
    }
    throw error
  }
  // custom_widget ignores `shelf=`: never show another shelf's books under
  // this shelf's heading.
  if (parsed.shelf !== null && parsed.shelf !== shelf) {
    throw new UpstreamError(
      `Goodreads answered shelf "${parsed.shelf}" when asked for "${shelf}"`,
    )
  }
  return parsed.books
}

export default async function handler(req) {
  if (req.method !== "GET") {
    return jsonResponse({ message: "Method not allowed" }, 405)
  }

  let response
  try {
    // custom_widget has the author but only ever shows currently-reading;
    // grid_widget shows any shelf, without authors.
    const [currentlyReadingShelf, readShelf] = await Promise.all([
      fetchShelf(
        "currently-reading",
        "custom_widget",
        "&num_books=5&show_author=1&show_cover=1&show_title=1",
      ),
      fetchShelf("read", "grid_widget", "&num_books=5&sort=date_read&order=d"),
    ])

    const current = currentlyReadingShelf[0]
    response = {
      currentlyReading: current
        ? {
            title: current.title,
            author: current.author,
            link: current.link,
            imageUrl: current.imageUrl,
            publishedYear: current.publishedYear,
          }
        : null,
      recentlyRead: readShelf.slice(0, 3),
    }
  } catch (error) {
    console.error("Error fetching Goodreads data:", error)
    try {
      const saved = usableCache(
        await cacheStore().get(CACHE_KEY, { type: "json" }),
        Date.now(),
      )
      if (saved) {
        return jsonResponse({ ...saved, stale: true }, 200, {
          "Cache-Control": "no-store",
        })
      }
    } catch (cacheError) {
      console.error("Could not read saved Goodreads data:", cacheError)
    }
    return jsonResponse(
      { message: "Failed to fetch Goodreads data" },
      error instanceof UpstreamError ? 502 : 500,
    )
  }

  // Only after a good fetch. A failed save never changes the answer.
  try {
    await cacheStore().setJSON(CACHE_KEY, {
      ...response,
      fetchedAt: Date.now(),
    })
  } catch (error) {
    console.error("Could not save Goodreads data:", error)
  }
  return jsonResponse(response, 200)
}
