import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { parseShelf } from "./goodreads.js"

const handler = (await import("../goodreads.js")).default

function item({
  title = "A Book",
  author = "An Author",
  link = "https://www.goodreads.com/review/show/1",
  image = "https://img.example/1.jpg",
  published = "2001",
  read = "Sat, 01 Jan 2022 00:00:00 -0800",
} = {}) {
  return `<item>
    <title><![CDATA[${title}]]></title>
    <link><![CDATA[${link}]]></link>
    <book_image_url>${image}</book_image_url>
    <author_name>${author}</author_name>
    <book_published>${published}</book_published>
    <user_read_at><![CDATA[${read}]]></user_read_at>
  </item>`
}

const feed = (...items) =>
  `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel><title>Shelf</title>${items.join("")}</channel></rss>`

describe("parseShelf", () => {
  it("returns [] for a feed with no items", () => {
    expect(parseShelf(feed())).toEqual([])
  })

  it("treats an empty channel as no items", () => {
    expect(parseShelf(`<rss version="2.0"><channel></channel></rss>`)).toEqual(
      [],
    )
  })

  it("skips empty <item/> elements", () => {
    expect(parseShelf(feed("<item/>"))).toEqual([])
    expect(parseShelf(feed("<item/>", item({ title: "Real" })))).toHaveLength(1)
  })

  it("returns an array for a single item", () => {
    const out = parseShelf(feed(item({ title: "Dune" })))
    expect(out).toHaveLength(1)
    expect(out[0]).toEqual({
      title: "Dune",
      author: "An Author",
      link: "https://www.goodreads.com/review/show/1",
      imageUrl: "https://img.example/1.jpg",
      publishedYear: "2001",
      dateRead: "Sat, 01 Jan 2022 00:00:00 -0800",
    })
  })

  it("keeps order for several items", () => {
    const out = parseShelf(
      feed(...[1, 2, 3, 4, 5].map(n => item({ title: `Book ${n}` }))),
    )
    expect(out.map(b => b.title)).toEqual([
      "Book 1",
      "Book 2",
      "Book 3",
      "Book 4",
      "Book 5",
    ])
  })

  it("keeps numeric-looking text as strings", () => {
    const [book] = parseShelf(
      feed(item({ title: "1984", author: "07", published: "1949" })),
    )
    expect(book.title).toBe("1984")
    expect(book.author).toBe("07")
    expect(book.publishedYear).toBe("1949")
    expect(parseShelf(feed(item({ title: "007" })))[0].title).toBe("007")
  })

  it("gives null for empty or absent tags", () => {
    const xml = feed(
      `<item><title>T</title><book_published></book_published><user_read_at></user_read_at></item>`,
    )
    const [book] = parseShelf(xml)
    expect(book.publishedYear).toBeNull()
    expect(book.dateRead).toBeNull()
    expect(book.author).toBeNull()
    expect(book.imageUrl).toBeNull()
    expect(book.title).toBe("T")
  })

  it("treats whitespace-only values as null and trims others", () => {
    const [book] = parseShelf(
      feed(
        `<item><title>  Spaced  </title><book_published>   </book_published></item>`,
      ),
    )
    expect(book.title).toBe("Spaced")
    expect(book.publishedYear).toBeNull()
  })

  it("decodes CDATA and entities", () => {
    const [book] = parseShelf(
      feed(
        item({ title: "Fish & Chips" }),
        `<item><title>Salt &amp; Pepper</title></item>`,
      ),
    )
    expect(book.title).toBe("Fish & Chips")
    expect(
      parseShelf(feed(`<item><title>Salt &amp; Pepper</title></item>`))[0]
        .title,
    ).toBe("Salt & Pepper")
  })

  it.each([
    ["an HTML page", "<html><body><h1>Sign in</h1></body></html>"],
    ["plain text", "Service Unavailable"],
    ["an empty body", ""],
    ["an rss with no channel", `<rss version="2.0"></rss>`],
  ])("throws for %s", (_name, body) => {
    expect(() => parseShelf(body)).toThrow(/Goodreads response/)
  })
})

describe("handler", () => {
  let fetchMock
  let current
  let read

  const respond = (xml, status = 200) => new Response(xml, { status })

  beforeEach(() => {
    current = respond(feed())
    read = respond(feed())
    fetchMock = vi.fn(async url =>
      String(url).includes("shelf=currently-reading") ? current : read,
    )
    vi.stubGlobal("fetch", fetchMock)
    vi.spyOn(console, "error").mockImplementation(() => {})
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  const get = () =>
    handler(new Request("https://x.test/.netlify/functions/goodreads"))

  it("returns the first current book and up to three recent ones", async () => {
    current = respond(feed(item({ title: "Now 1" }), item({ title: "Now 2" })))
    read = respond(
      feed(...[1, 2, 3, 4, 5].map(n => item({ title: `Read ${n}` }))),
    )
    const res = await get()
    expect(res.status).toBe(200)
    expect(res.headers.get("Content-Type")).toBe("application/json")
    const body = await res.json()
    expect(body.currentlyReading).toEqual({
      title: "Now 1",
      author: "An Author",
      link: "https://www.goodreads.com/review/show/1",
      imageUrl: "https://img.example/1.jpg",
      publishedYear: "2001",
    })
    expect(body.currentlyReading).not.toHaveProperty("dateRead")
    expect(body.recentlyRead.map(b => b.title)).toEqual([
      "Read 1",
      "Read 2",
      "Read 3",
    ])
    expect(body.recentlyRead[0].dateRead).toBe(
      "Sat, 01 Jan 2022 00:00:00 -0800",
    )
  })

  it("handles a single item on each shelf", async () => {
    current = respond(feed(item({ title: "Only" })))
    read = respond(feed(item({ title: "Done" })))
    const body = await (await get()).json()
    expect(body.currentlyReading.title).toBe("Only")
    expect(body.recentlyRead.map(b => b.title)).toEqual(["Done"])
  })

  it("uses null when the currently-reading shelf is empty", async () => {
    read = respond(feed(item()))
    const body = await (await get()).json()
    expect(body.currentlyReading).toBeNull()
    expect(body.recentlyRead).toHaveLength(1)
  })

  it("keeps numeric-looking titles as strings in the response", async () => {
    current = respond(feed(item({ title: "1984", published: "1949" })))
    const body = await (await get()).json()
    expect(body.currentlyReading.title).toBe("1984")
    expect(body.currentlyReading.publishedYear).toBe("1949")
  })

  it.each([
    ["currently-reading shelf is 503", "current"],
    ["read shelf is 503", "read"],
  ])("answers 502 when the %s", async (_name, which) => {
    const bad = respond("Service Unavailable", 503)
    if (which === "current") current = bad
    else read = bad
    const res = await get()
    expect(res.status).toBe(502)
    expect(await res.json()).toEqual({
      message: "Failed to fetch Goodreads data",
    })
    expect(console.error).toHaveBeenCalled()
  })

  it("logs the shelf and status for a non-ok response", async () => {
    read = respond("nope", 503)
    await get()
    const logged = console.error.mock.calls.flat().join(" ")
    expect(logged).toContain('shelf "read"')
    expect(logged).toContain("503")
  })

  it.each(["current", "read"])(
    "answers 502 when the %s shelf returns HTML with status 200",
    async which => {
      const html = respond("<html><body>Sign in</body></html>", 200)
      if (which === "current") current = html
      else read = html
      const res = await get()
      expect(res.status).toBe(502)
      expect(await res.json()).toEqual({
        message: "Failed to fetch Goodreads data",
      })
    },
  )

  it("answers 500 when fetch rejects", async () => {
    fetchMock.mockRejectedValue(new Error("network down"))
    const res = await get()
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({
      message: "Failed to fetch Goodreads data",
    })
  })

  it("answers 405 for POST", async () => {
    const res = await handler(
      new Request("https://x.test/.netlify/functions/goodreads", {
        method: "POST",
      }),
    )
    expect(res.status).toBe(405)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
