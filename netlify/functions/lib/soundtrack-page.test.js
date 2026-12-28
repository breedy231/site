import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

// The reading soundtrack section is an inline <script> in a plain HTML page.
// Pull it out and run it against fakes for the browser pieces it touches.
const html = readFileSync(
  new URL("../../../public/pages-per-day/index.html", import.meta.url),
  "utf8",
)

function soundtrackScript() {
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(
    m => m[1],
  )
  const found = scripts.filter(s => s.includes("soundtrack-slot"))
  expect(found).toHaveLength(1)
  return found[0]
}

const flush = () => new Promise(resolve => setImmediate(resolve))

function deferred() {
  let resolve
  const promise = new Promise(r => (resolve = r))
  return { promise, resolve }
}

const jsonResponse = (data, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => data,
})

const playlist = name => ({
  playlistUrl: `https://open.spotify.test/playlist/${name}`,
  trackCount: 12,
  durationMin: 45,
  summary: `Summary for ${name}`,
  albums: [],
})

// Boots the page script with a saved book and a tracker key. Every fetch is
// held until the test answers it, so the order of answers is under test control.
function boot(startTitle) {
  const store = {
    "tracker-key": "k",
    "ppd-book": JSON.stringify({ title: startTitle }),
  }
  const localStorage = {
    getItem: k => (k in store ? store[k] : null),
    setItem: (k, v) => {
      store[k] = String(v)
    },
    removeItem: k => {
      delete store[k]
    },
  }

  let listeners = {}
  let innerHTML = ""
  const slot = {
    get innerHTML() {
      return innerHTML
    },
    set innerHTML(v) {
      innerHTML = v
      listeners = {}
    },
  }
  const document = {
    getElementById(id) {
      if (id === "soundtrack-slot") return slot
      if (!innerHTML.includes(`id="${id}"`)) return null
      return {
        value: "",
        addEventListener: (type, fn) => {
          listeners[`${id}:${type}`] = fn
        },
      }
    },
    createElement() {
      const el = {
        textContent: "",
        get innerHTML() {
          return el.textContent
        },
      }
      return el
    },
    addEventListener() {},
  }

  const calls = []
  const fetch = (url, opts) => {
    const d = deferred()
    calls.push({ url: String(url), opts, ...d })
    return d.promise
  }

  new Function(
    "document",
    "localStorage",
    "location",
    "fetch",
    "setTimeout",
    "clearTimeout",
    soundtrackScript(),
  )(
    document,
    localStorage,
    { search: "" },
    fetch,
    () => 0,
    () => {},
  )

  return {
    calls,
    html: () => innerHTML,
    setBook: title => {
      store["ppd-book"] = JSON.stringify({ title })
    },
    clickBuild: () => listeners["st-build:click"](),
  }
}

describe("reading soundtrack: playlist belongs to the book in the title field", () => {
  it("shows a normal answer for the current book", async () => {
    const page = boot("Book A")
    expect(page.calls).toHaveLength(1)
    expect(page.calls[0].url).toContain("title=Book+A")
    page.calls[0].resolve(
      jsonResponse({ result: playlist("A"), spotifyConnected: true }),
    )
    await flush()
    expect(page.html()).toContain("playlist/A")
    expect(page.html()).toContain("Rebuild")
  })

  it("drops a late answer for book A after switching to book B", async () => {
    const page = boot("Book A")
    page.setBook("Book B")
    page.calls[0].resolve(
      jsonResponse({ result: playlist("A"), spotifyConnected: true }),
    )
    await flush()
    expect(page.html()).not.toContain("playlist/A")
    expect(page.html()).not.toContain("Rebuild")
  })

  it("does not show A's playlist when a build ends after a switch to B", async () => {
    const page = boot("Book A")
    page.calls[0].resolve(
      jsonResponse({ result: null, spotifyConnected: true }),
    )
    await flush()

    page.clickBuild()
    await flush()
    expect(page.calls[1].url).toContain("step=picks")
    page.calls[1].resolve(
      jsonResponse({ picks: [{ artist: "X", album: "Y" }] }),
    )
    await flush()
    expect(page.calls[2].url).toContain("step=build")

    page.setBook("Book B")
    page.calls[2].resolve(jsonResponse(playlist("A")))
    await flush()

    expect(page.html()).not.toContain("playlist/A")
    expect(page.html()).not.toContain("X — Y")
    expect(page.html()).toContain(">Build<")
    expect(page.html()).not.toContain("Building playlist")

    // It went back to ask for the cached answer for the current book.
    expect(page.calls).toHaveLength(4)
    expect(page.calls[3].url).toContain("title=Book+B")
    page.calls[3].resolve(
      jsonResponse({ result: playlist("B"), spotifyConnected: true }),
    )
    await flush()
    expect(page.html()).toContain("playlist/B")
  })

  it("keeps a build's playlist when the book did not change", async () => {
    const page = boot("Book A")
    page.calls[0].resolve(
      jsonResponse({ result: null, spotifyConnected: true }),
    )
    await flush()
    page.clickBuild()
    await flush()
    page.calls[1].resolve(
      jsonResponse({ picks: [{ artist: "X", album: "Y" }] }),
    )
    await flush()
    page.calls[2].resolve(jsonResponse(playlist("A")))
    await flush()
    expect(page.html()).toContain("playlist/A")
    expect(page.calls).toHaveLength(3)
  })
})
