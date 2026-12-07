// netlify/functions/lib/goodreads.js
// Pure XML -> JSON mapping for a Goodreads shelf RSS feed.

import { XMLParser } from "fast-xml-parser"

// Thrown when Goodreads answers with something that isn't a usable RSS feed
// (error page, sign-in page, non-2xx). The handler maps it to a 502.
export class UpstreamError extends Error {
  constructor(message) {
    super(message)
    this.name = "UpstreamError"
  }
}

// parseTagValue: false keeps every value a string ("1984" and "007" must not
// become numbers); text is trimmed by the parser (trimValues defaults to true).
const parser = new XMLParser({ parseTagValue: false })

const text = value => {
  if (typeof value !== "string") return null
  const trimmed = value.trim()
  return trimmed === "" ? null : trimmed
}

export function parseShelf(xml) {
  let doc
  try {
    doc = parser.parse(xml)
  } catch (error) {
    throw new UpstreamError(`Goodreads response is not XML: ${error.message}`)
  }
  const channel = doc?.rss?.channel
  // An empty <channel/> parses to "": a valid feed with no items.
  if (channel !== "" && (!channel || typeof channel !== "object")) {
    throw new UpstreamError("Goodreads response is not an RSS feed")
  }

  // An empty <item/> parses to "", not an object; skip it.
  const items = [channel?.item ?? []]
    .flat()
    .filter(item => item && typeof item === "object")
  return items.map(item => ({
    title: text(item.title),
    author: text(item.author_name),
    link: text(item.link),
    imageUrl: text(item.book_image_url),
    publishedYear: text(item.book_published),
    dateRead: text(item.user_read_at),
  }))
}
