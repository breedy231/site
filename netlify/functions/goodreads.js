// netlify/functions/goodreads.js
import { parseShelf, UpstreamError } from "./lib/goodreads.js"

const GOODREADS_USER_ID = "21084560"

const jsonResponse = (body, status) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  })

// Fetch one shelf and parse it. Anything that isn't a 2xx RSS feed is an
// UpstreamError (-> 502), with the shelf and status in the log.
async function fetchShelf(shelf, query) {
  const res = await fetch(
    `https://www.goodreads.com/review/list_rss/${GOODREADS_USER_ID}?shelf=${shelf}${query}`,
  )
  if (!res.ok) {
    throw new UpstreamError(
      `Goodreads shelf "${shelf}" responded with status ${res.status}`,
    )
  }
  try {
    return parseShelf(await res.text())
  } catch (error) {
    if (error instanceof UpstreamError) {
      throw new UpstreamError(
        `Goodreads shelf "${shelf}" (status ${res.status}): ${error.message}`,
      )
    }
    throw error
  }
}

export default async function handler(req) {
  if (req.method !== "GET") {
    return jsonResponse({ message: "Method not allowed" }, 405)
  }

  try {
    // Fetch both currently-reading and read shelves
    const [currentlyReadingShelf, readShelf] = await Promise.all([
      fetchShelf("currently-reading", ""),
      fetchShelf("read", "&sort=date_read&order=d"),
    ])

    const current = currentlyReadingShelf[0]
    const response = {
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

    return jsonResponse(response, 200)
  } catch (error) {
    console.error("Error fetching Goodreads data:", error)
    return jsonResponse(
      { message: "Failed to fetch Goodreads data" },
      error instanceof UpstreamError ? 502 : 500,
    )
  }
}
