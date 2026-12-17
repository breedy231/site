import { readFileSync } from "node:fs"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { parseWidget, usableCache } from "./goodreads.js"

const store = {
  get: vi.fn(),
  setJSON: vi.fn(),
}

vi.mock("@netlify/blobs", () => ({
  getStore: vi.fn(() => store),
}))

const { getStore } = await import("@netlify/blobs")
const handler = (await import("../goodreads.js")).default

// Real answers from Goodreads, saved 2026-12-15.
const fixture = name =>
  readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8")
const CUSTOM_FIXTURE = fixture("goodreads-custom-widget.js.txt")
const GRID_FIXTURE = fixture("goodreads-grid-widget.js.txt")

// Escape HTML the way the widget script does inside its single-quoted string.
const asScript = html =>
  `  var widget_code = '${html
    .replace(/\\/g, "\\\\")
    .replace(/'/g, "\\'")
    .replace(/"/g, '\\"')
    .replace(/\//g, "\\/")
    .replace(
      /\n/g,
      "\\n",
    )}'\n  var widget_div = document.getElementById('gr_custom_widget_')\n`

const header = shelf =>
  `<h2><a rel="nofollow" href="https://www.goodreads.com/review/list/1-someone?shelf=${shelf}&amp;utm_medium=api&amp;utm_source=custom_widget">Books</a></h2>`

function customBook({
  title = "A Book",
  author = "An Author",
  link = "https://www.goodreads.com/review/show/1?utm_medium=api&amp;utm_source=custom_widget",
  image = "https://i.gr-assets.com/images/S/books/1l/1._SY75_.jpg",
} = {}) {
  return `<div class="gr_custom_each_container_">
    <div class="gr_custom_book_container_">
      <a title="${title}" rel="nofollow" href="${link}"><img alt="${title}" border="0" src="${image}" /></a>
    </div>
    <div class="gr_custom_title_"><a rel="nofollow" href="${link}">${title}</a></div>
    ${author === null ? "" : `<div class="gr_custom_author_">\n by <a rel="nofollow" href="https://www.goodreads.com/author/show/1.X">${author}</a>\n</div>`}
  </div>`
}

const gridBook = ({
  title = "A Book",
  link = "https://www.goodreads.com/review/show/2?utm_medium=api&amp;utm_source=grid_widget",
  image = "https://i.gr-assets.com/images/S/books/2l/2._SX98_.jpg",
} = {}) =>
  `<div class="gr_grid_book_container"><a title="${title}" rel="nofollow" href="${link}"><img alt="${title}" border="0" src="${image}" /></a></div>`

const customWidget = (shelf, ...books) =>
  asScript(
    `<div class="gr_custom_container_">${header(shelf)}${books.join("")}<br style="clear: both"/></div>`,
  )
const gridWidget = (shelf, ...books) =>
  asScript(
    `${header(shelf)}<div class="gr_grid_container">${books.join("")}<br style="clear: both"/></div>`,
  )

describe("parseWidget", () => {
  it("reads the real custom widget (currently reading, with author)", () => {
    const { shelf, books } = parseWidget(CUSTOM_FIXTURE)
    expect(shelf).toBe("currently-reading")
    expect(books).toEqual([
      {
        title: "Angel Down",
        author: "Daniel Kraus",
        link: "https://www.goodreads.com/review/show/9060695654",
        imageUrl:
          "https://i.gr-assets.com/images/S/compressed.photo.goodreads.com/books/1778522455l/220160849._SY160_.jpg",
        publishedYear: null,
        dateRead: null,
      },
    ])
  })

  it("reads the real grid widget (read shelf, no authors)", () => {
    const { shelf, books } = parseWidget(GRID_FIXTURE)
    expect(shelf).toBe("read")
    expect(books.map(b => b.title)).toEqual([
      "Angela's Ashes",
      "Deep House: The Gayest Love Story Ever Told",
      "The Murder of Roger Ackroyd (Hercule Poirot, #4)",
    ])
    expect(books.every(b => b.author === null)).toBe(true)
    expect(books[0].link).toBe(
      "https://www.goodreads.com/review/show/8728987633",
    )
    expect(books[0].imageUrl).toMatch(/\._SY160_\.jpg$/)
  })

  it("returns no books for a widget with an empty shelf", () => {
    expect(parseWidget(customWidget("currently-reading"))).toEqual({
      shelf: "currently-reading",
      books: [],
    })
  })

  it("decodes entities and escaped quotes in titles and authors", () => {
    const { books } = parseWidget(
      customWidget(
        "currently-reading",
        customBook({
          title: "Salt &amp; Pepper&#39;s &quot;Best&quot;",
          author: "O&#39;Brien",
        }),
      ),
    )
    expect(books[0].title).toBe(`Salt & Pepper's "Best"`)
    expect(books[0].author).toBe("O'Brien")
  })

  it("keeps numeric-looking titles as strings", () => {
    const { books } = parseWidget(
      gridWidget("read", gridBook({ title: "1984" })),
    )
    expect(books[0].title).toBe("1984")
  })

  it("uses null for a missing author and skips a book with no title", () => {
    const { books } = parseWidget(
      customWidget(
        "currently-reading",
        customBook({ title: "  " }),
        customBook({ title: "Kept", author: null }),
      ),
    )
    expect(books).toHaveLength(1)
    expect(books[0]).toMatchObject({ title: "Kept", author: null })
  })

  it("drops only the tracking parameters from a link", () => {
    const { books } = parseWidget(
      gridWidget(
        "read",
        gridBook({
          link: "https://www.goodreads.com/review/show/2?page=3&amp;utm_source=grid_widget",
        }),
        gridBook({ title: "Bad link", link: "not a url" }),
      ),
    )
    expect(books[0].link).toBe("https://www.goodreads.com/review/show/2?page=3")
    expect(books[1].link).toBeNull()
  })

  it("leaves a cover address it does not recognise alone", () => {
    const { books } = parseWidget(
      gridWidget("read", gridBook({ image: "https://img.example/cover.jpg" })),
    )
    expect(books[0].imageUrl).toBe("https://img.example/cover.jpg")
  })

  it("only passes on https links to Goodreads and https covers", () => {
    const { books } = parseWidget(
      gridWidget(
        "read",
        gridBook({ title: "Script", link: "javascript:alert(1)" }),
        gridBook({ title: "Elsewhere", link: "https://evil.example/x" }),
        gridBook({
          title: "Lookalike",
          link: "https://notgoodreads.com/review/show/2",
        }),
        gridBook({
          title: "Plain http cover",
          image: "http://x.example/a.jpg",
        }),
        gridBook({ title: "Data cover", image: "data:image/gif;base64,AAAA" }),
      ),
    )
    expect(books.slice(0, 3).map(b => b.link)).toEqual([null, null, null])
    expect(books.slice(3).map(b => b.imageUrl)).toEqual([null, null])
    expect(books[3].link).toBe("https://www.goodreads.com/review/show/2")
  })

  it("still finds the books when the wrapper gains attributes or classes", () => {
    const script = gridWidget("read", gridBook({ title: "Kept" })).replace(
      'class=\\"gr_grid_book_container\\"',
      'data-x=\\"1\\" class=\\"gr_grid_book_container wide\\"',
    )
    expect(script).toContain("wide")
    expect(parseWidget(script).books.map(b => b.title)).toEqual(["Kept"])
  })

  it("throws when book markup is there but none of it can be read", () => {
    const script = gridWidget("read", gridBook()).replace(/title=/g, "data-t=")
    expect(() => parseWidget(script)).toThrow(/markup was not recognised/)
  })

  it("refuses a huge body before parsing it", () => {
    const huge = asScript('<a title="" href="" '.repeat(20_000))
    const started = Date.now()
    expect(() => parseWidget(huge)).toThrow(/too large/)
    expect(Date.now() - started).toBeLessThan(500)
  })

  it("reports a null shelf when the widget does not name one", () => {
    expect(parseWidget(asScript(gridBook())).shelf).toBeNull()
  })

  it.each([
    ["an HTML page", "<html><body><h1>Sign in</h1></body></html>"],
    ["plain text", "Service Unavailable"],
    ["an empty body", ""],
    ["an RSS feed", `<rss version="2.0"><channel></channel></rss>`],
    ["not a string", undefined],
  ])("throws for %s", (_name, body) => {
    expect(() => parseWidget(body)).toThrow(/not a shelf widget/)
  })
})

const DAY = 24 * 60 * 60 * 1000

describe("usableCache", () => {
  const NOW = Date.parse("2026-12-17T12:00:00Z")
  const saved = (extra = {}) => ({
    currentlyReading: { title: "Saved" },
    recentlyRead: [{ title: "Old" }],
    fetchedAt: NOW - 2 * DAY,
    ...extra,
  })

  it("returns the body without fetchedAt", () => {
    expect(usableCache(saved(), NOW)).toEqual({
      currentlyReading: { title: "Saved" },
      recentlyRead: [{ title: "Old" }],
    })
  })

  it("accepts a null currentlyReading and an empty recentlyRead", () => {
    expect(
      usableCache(saved({ currentlyReading: null, recentlyRead: [] }), NOW),
    ).toEqual({ currentlyReading: null, recentlyRead: [] })
  })

  it("accepts a value just under 30 days old, refuses one over", () => {
    expect(
      usableCache(saved({ fetchedAt: NOW - 30 * DAY }), NOW),
    ).not.toBeNull()
    expect(
      usableCache(saved({ fetchedAt: NOW - 30 * DAY - 1 }), NOW),
    ).toBeNull()
    expect(usableCache(saved({ fetchedAt: NOW - 31 * DAY }), NOW)).toBeNull()
  })

  it.each([
    ["null", null],
    ["undefined", undefined],
    ["a string", "x"],
    ["an array", []],
    ["{}", {}],
    ["missing recentlyRead", { currentlyReading: null, fetchedAt: NOW }],
    ["recentlyRead not an array", saved({ recentlyRead: "no" })],
    ["currentlyReading missing", saved({ currentlyReading: undefined })],
    ["currentlyReading a string", saved({ currentlyReading: "no" })],
    ["missing fetchedAt", saved({ fetchedAt: undefined })],
    ["fetchedAt a string", saved({ fetchedAt: "2026-12-16" })],
    ["fetchedAt NaN", saved({ fetchedAt: NaN })],
  ])("returns null for %s", (_name, value) => {
    expect(usableCache(value, NOW)).toBeNull()
  })
})

describe("handler", () => {
  let fetchMock
  let current
  let read

  const respond = (body, status = 200) => new Response(body, { status })

  beforeEach(() => {
    current = respond(customWidget("currently-reading"))
    read = respond(gridWidget("read"))
    fetchMock = vi.fn(async url =>
      String(url).includes("shelf=currently-reading") ? current : read,
    )
    vi.stubGlobal("fetch", fetchMock)
    vi.spyOn(console, "error").mockImplementation(() => {})
    store.get.mockReset().mockResolvedValue(null)
    store.setJSON.mockReset().mockResolvedValue(undefined)
    getStore.mockClear()
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  const get = () =>
    handler(new Request("https://x.test/.netlify/functions/goodreads"))

  it("asks the custom widget for currently-reading and the grid widget for read", async () => {
    await get()
    const urls = fetchMock.mock.calls.map(c => String(c[0]))
    expect(urls).toHaveLength(2)
    expect(urls.every(u => !u.includes("list_rss"))).toBe(true)
    expect(urls.find(u => u.includes("/review/custom_widget/"))).toContain(
      "shelf=currently-reading",
    )
    const grid = urls.find(u => u.includes("/review/grid_widget/"))
    expect(grid).toContain("shelf=read")
    expect(grid).toContain("sort=date_read&order=d")
  })

  it("returns the first current book and up to three recent ones", async () => {
    current = respond(
      customWidget(
        "currently-reading",
        customBook({ title: "Now 1" }),
        customBook({ title: "Now 2" }),
      ),
    )
    read = respond(
      gridWidget(
        "read",
        ...[1, 2, 3, 4, 5].map(n => gridBook({ title: `Read ${n}` })),
      ),
    )
    const res = await get()
    expect(res.status).toBe(200)
    expect(res.headers.get("Content-Type")).toBe("application/json")
    const body = await res.json()
    expect(body.currentlyReading).toEqual({
      title: "Now 1",
      author: "An Author",
      link: "https://www.goodreads.com/review/show/1",
      imageUrl: "https://i.gr-assets.com/images/S/books/1l/1._SY160_.jpg",
      publishedYear: null,
    })
    expect(body.currentlyReading).not.toHaveProperty("dateRead")
    expect(body.recentlyRead.map(b => b.title)).toEqual([
      "Read 1",
      "Read 2",
      "Read 3",
    ])
    expect(body.recentlyRead[0]).toMatchObject({ author: null, dateRead: null })
  })

  it("works end to end on the real saved answers", async () => {
    current = respond(CUSTOM_FIXTURE)
    read = respond(GRID_FIXTURE)
    const body = await (await get()).json()
    expect(body.currentlyReading.title).toBe("Angel Down")
    expect(body.currentlyReading.author).toBe("Daniel Kraus")
    expect(body.recentlyRead).toHaveLength(3)
  })

  it("uses null when the currently-reading shelf is empty", async () => {
    read = respond(gridWidget("read", gridBook()))
    const body = await (await get()).json()
    expect(body.currentlyReading).toBeNull()
    expect(body.recentlyRead).toHaveLength(1)
  })

  it("answers 502 when a widget shows a different shelf than the one asked for", async () => {
    read = respond(gridWidget("currently-reading", gridBook()))
    const res = await get()
    expect(res.status).toBe(502)
    const logged = console.error.mock.calls.flat().join(" ")
    expect(logged).toContain('"currently-reading" when asked for "read"')
  })

  it.each([
    ["currently-reading shelf is 503", "current"],
    ["read shelf is 404", "read"],
  ])("answers 502 when the %s", async (_name, which) => {
    if (which === "current") current = respond("Service Unavailable", 503)
    else read = respond("<html>Page not found</html>", 404)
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
    expect(getStore).not.toHaveBeenCalled()
    expect(store.get).not.toHaveBeenCalled()
    expect(store.setJSON).not.toHaveBeenCalled()
  })

  describe("last good answer", () => {
    const savedValue = (ageMs = 2 * DAY) => ({
      currentlyReading: { title: "Saved Book", author: "Someone" },
      recentlyRead: [{ title: "Saved Read" }],
      fetchedAt: Date.now() - ageMs,
    })
    const expectStale = async res => {
      expect(res.status).toBe(200)
      expect(res.headers.get("Cache-Control")).toBe("no-store")
      expect(await res.json()).toEqual({
        currentlyReading: { title: "Saved Book", author: "Someone" },
        recentlyRead: [{ title: "Saved Read" }],
        stale: true,
      })
    }

    it("saves a good answer once, under the goodreads key in now-cache", async () => {
      read = respond(gridWidget("read", gridBook({ title: "R" })))
      const res = await get()
      expect(res.status).toBe(200)
      const body = await res.json()
      expect(body).not.toHaveProperty("stale")
      expect(body).not.toHaveProperty("fetchedAt")
      expect(getStore).toHaveBeenCalledWith(
        expect.objectContaining({ name: "now-cache" }),
      )
      expect(store.setJSON).toHaveBeenCalledTimes(1)
      const [key, value] = store.setJSON.mock.calls[0]
      expect(key).toBe("goodreads")
      expect(value).toMatchObject(body)
      expect(Number.isFinite(value.fetchedAt)).toBe(true)
      expect(Math.abs(value.fetchedAt - Date.now())).toBeLessThan(5000)
    })

    it("still answers the same 200 when saving fails", async () => {
      read = respond(gridWidget("read", gridBook({ title: "R" })))
      store.setJSON.mockRejectedValue(new Error("blobs down"))
      const res = await get()
      expect(res.status).toBe(200)
      const body = await res.json()
      expect(body.recentlyRead.map(b => b.title)).toEqual(["R"])
      expect(body).not.toHaveProperty("stale")
      expect(console.error).toHaveBeenCalled()
    })

    it("still answers 200 when there is no Blobs context at all", async () => {
      getStore.mockImplementationOnce(() => {
        throw new Error("no Blobs environment")
      })
      const res = await get()
      expect(res.status).toBe(200)
      expect((await res.json()).recentlyRead).toEqual([])
    })

    it("serves the saved answer, stale, when a shelf answers 500", async () => {
      store.get.mockResolvedValue(savedValue())
      read = respond("boom", 500)
      const res = await get()
      await expectStale(res)
      expect(store.get).toHaveBeenCalledWith("goodreads", { type: "json" })
      expect(store.setJSON).not.toHaveBeenCalled()
      const logged = console.error.mock.calls.flat().join(" ")
      expect(logged).toContain("500")
    })

    it("serves the saved answer when fetch rejects", async () => {
      store.get.mockResolvedValue(savedValue())
      fetchMock.mockRejectedValue(new Error("network down"))
      await expectStale(await get())
      expect(console.error).toHaveBeenCalled()
    })

    it("serves the saved answer when a widget is not parseable", async () => {
      store.get.mockResolvedValue(savedValue())
      current = respond("<html>Sign in</html>", 200)
      await expectStale(await get())
    })

    it("answers 502 as before when a shelf fails and nothing is saved", async () => {
      read = respond("boom", 500)
      const res = await get()
      expect(res.status).toBe(502)
      expect(res.headers.get("Cache-Control")).not.toBe("no-store")
      expect(await res.json()).toEqual({
        message: "Failed to fetch Goodreads data",
      })
    })

    it("answers 500 as before when fetch rejects and nothing is saved", async () => {
      fetchMock.mockRejectedValue(new Error("network down"))
      expect((await get()).status).toBe(500)
    })

    it("answers 502 as before when reading the saved value rejects", async () => {
      store.get.mockRejectedValue(new Error("blobs down"))
      read = respond("boom", 500)
      const res = await get()
      expect(res.status).toBe(502)
      expect(await res.json()).toEqual({
        message: "Failed to fetch Goodreads data",
      })
    })

    it("answers as before when there is no Blobs context on failure", async () => {
      getStore.mockImplementationOnce(() => {
        throw new Error("no Blobs environment")
      })
      read = respond("boom", 500)
      expect((await get()).status).toBe(502)
    })

    it("ignores a saved value 31 days old", async () => {
      store.get.mockResolvedValue(savedValue(31 * DAY))
      read = respond("boom", 500)
      expect((await get()).status).toBe(502)
    })

    it.each([
      ["null", null],
      ["{}", {}],
      [
        "missing recentlyRead",
        { currentlyReading: null, fetchedAt: Date.now() },
      ],
    ])("ignores a malformed saved value (%s)", async (_name, value) => {
      store.get.mockResolvedValue(value)
      read = respond("boom", 500)
      expect((await get()).status).toBe(502)
    })

    it("does not touch the store for POST", async () => {
      const res = await handler(
        new Request("https://x.test/.netlify/functions/goodreads", {
          method: "POST",
        }),
      )
      expect(res.status).toBe(405)
      expect(store.get).not.toHaveBeenCalled()
      expect(store.setJSON).not.toHaveBeenCalled()
    })
  })
})
