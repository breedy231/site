// netlify/functions/lib/goodreads.js
// Pure mapping from a Goodreads shelf widget to JSON.
//
// Goodreads retired its shelf RSS feeds in October 2026. What is left for a
// public shelf is the embeddable widget: a small script that does
// `var widget_code = '<html…>'`. Two widgets are used:
//   - custom_widget: title, cover, link and author. It always shows the
//     currently-reading shelf, whatever `shelf=` says.
//   - grid_widget: title, cover and link for the shelf asked for. No author
//     and no dates.

// Thrown when Goodreads answers with something that isn't a usable shelf
// widget (error page, sign-in page, non-2xx, the wrong shelf). The handler
// maps it to a 502.
export class UpstreamError extends Error {
  constructor(message) {
    super(message)
    this.name = "UpstreamError"
  }
}

const NAMED_ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" }

const decodeEntities = value =>
  value.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (whole, name) => {
    const lower = name.toLowerCase()
    if (lower.startsWith("#")) {
      const code = lower.startsWith("#x")
        ? parseInt(lower.slice(2), 16)
        : parseInt(lower.slice(1), 10)
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole
    }
    return NAMED_ENTITIES[lower] ?? whole
  })

const text = value => {
  if (typeof value !== "string") return null
  const trimmed = decodeEntities(value.replace(/<[^>]*>/g, "")).trim()
  return trimmed === "" ? null : trimmed
}

// The widget's HTML sits in a single-quoted JS string: undo `\n`, `\"`, `\'`,
// `\/` and `\\`.
const unescapeJs = value =>
  value.replace(/\\([\s\S])/g, (_whole, char) => (char === "n" ? "\n" : char))

// Goodreads adds tracking parameters to every link; drop them.
const cleanLink = value => {
  const link = text(value)
  if (!link) return null
  try {
    const url = new URL(link)
    for (const key of [...url.searchParams.keys()]) {
      if (key.startsWith("utm_")) url.searchParams.delete(key)
    }
    return url.toString()
  } catch {
    return null
  }
}

// Covers come at 75px tall (`._SY75_.`); ask for one that is sharp at the
// size the page shows it.
const biggerCover = value => {
  const src = text(value)
  return src ? src.replace(/\._S[XY]\d+_\./, "._SY160_.") : null
}

// Returns { shelf, books }. `shelf` is the shelf the widget says it shows
// (null if it does not say), so the caller can check it got the one it asked
// for.
export function parseWidget(script) {
  const match =
    typeof script === "string" &&
    script.match(/var\s+widget_code\s*=\s*'((?:[^'\\]|\\[\s\S])*)'/)
  if (!match) {
    throw new UpstreamError("Goodreads response is not a shelf widget")
  }
  const html = unescapeJs(match[1])
  const shelf = html.match(/\/review\/list\/[^"']*?[?&;]shelf=([\w-]+)/)

  // One block per book: custom_widget wraps each in gr_custom_each_container_,
  // grid_widget in gr_grid_book_container.
  const blocks = html
    .split(/<div class="(?:gr_custom_each_container_|gr_grid_book_container)">/)
    .slice(1)
  const books = []
  for (const block of blocks) {
    const cover = block.match(
      /<a\b[^>]*\btitle="([^"]*)"[^>]*\bhref="([^"]*)"[^>]*>\s*<img\b[^>]*\bsrc="([^"]*)"/,
    )
    const author = block.match(
      /class="gr_custom_author_">[\s\S]*?<a\b[^>]*>([\s\S]*?)<\/a>/,
    )
    const title = text(cover?.[1])
    if (!title) continue
    books.push({
      title,
      author: text(author?.[1]),
      link: cleanLink(cover[2]),
      imageUrl: biggerCover(cover[3]),
      // The widgets carry neither of these (the RSS feed did).
      publishedYear: null,
      dateRead: null,
    })
  }
  return { shelf: shelf ? shelf[1] : null, books }
}
