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

  const docListeners = {}
  const timers = new Map()
  let nextTimer = 1
  const setTimeoutFake = fn => {
    const id = nextTimer++
    timers.set(id, fn)
    return id
  }
  const clearTimeoutFake = id => {
    timers.delete(id)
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
    addEventListener(type, fn) {
      docListeners[type] = fn
    },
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
    setTimeoutFake,
    clearTimeoutFake,
  )

  return {
    calls,
    html: () => innerHTML,
    setBook: title => {
      store["ppd-book"] = JSON.stringify({ title })
    },
    clickBuild: () => listeners["st-build:click"](),
    // The calculator tells the page the book changed; the page waits 600 ms.
    fireBookEvent: () => docListeners["ppd:book"](),
    pendingTimers: () => timers.size,
    runTimers: () => {
      const fns = [...timers.values()]
      timers.clear()
      fns.forEach(fn => fn())
    },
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

describe("reading soundtrack: an old status answer must not erase a new playlist", () => {
  const picked = { picks: [{ artist: "X", album: "Y" }] }

  it("keeps the playlist when the first status answer comes after a build", async () => {
    const page = boot("Book A")
    page.clickBuild()
    await flush()
    page.calls[1].resolve(jsonResponse(picked))
    await flush()
    page.calls[2].resolve(jsonResponse(playlist("A")))
    await flush()
    expect(page.html()).toContain("playlist/A")

    page.calls[0].resolve(
      jsonResponse({ result: null, spotifyConnected: true }),
    )
    await flush()
    expect(page.html()).toContain("playlist/A")
    expect(page.html()).toContain("Rebuild")
  })

  it("a build cancels the pending book timer", async () => {
    const page = boot("Book A")
    page.calls[0].resolve(
      jsonResponse({ result: playlist("A"), spotifyConnected: true }),
    )
    await flush()
    page.setBook("Book B")
    page.fireBookEvent()
    expect(page.pendingTimers()).toBe(1)
    page.clickBuild()
    await flush()
    expect(page.pendingTimers()).toBe(0)
    page.calls[1].resolve(jsonResponse(picked))
    await flush()
    page.calls[2].resolve(jsonResponse(playlist("B")))
    await flush()
    page.runTimers()
    await flush()
    expect(page.html()).toContain("playlist/B")
    expect(page.calls).toHaveLength(3)
  })

  it("rebuilding for book B within 600 ms does not show A's playlist", async () => {
    const page = boot("Book A")
    page.calls[0].resolve(
      jsonResponse({ result: playlist("A"), spotifyConnected: true }),
    )
    await flush()
    expect(page.html()).toContain("playlist/A")

    page.setBook("Book B")
    page.fireBookEvent()
    page.clickBuild()
    await flush()
    expect(page.html()).toContain("Picking albums")
    expect(page.html()).not.toContain("playlist/A")

    page.calls[1].resolve(jsonResponse(picked))
    await flush()
    expect(page.html()).toContain("Building playlist")
    expect(page.html()).not.toContain("playlist/A")

    page.calls[2].resolve(jsonResponse(playlist("B")))
    await flush()
    expect(page.html()).toContain("playlist/B")
  })

  it("after a failed build the cached playlist and the error show", async () => {
    const page = boot("Book A")
    page.clickBuild()
    await flush()
    // The first status answer was dropped (a build started); the build fails.
    page.calls[0].resolve(
      jsonResponse({ result: playlist("A"), spotifyConnected: true }),
    )
    await flush()
    page.calls[1].resolve(jsonResponse({ error: "picks_failed" }, 502))
    await flush()

    expect(page.calls).toHaveLength(3)
    expect(page.calls[2].url).toContain("title=Book+A")
    expect(page.calls[2].opts).toBeUndefined()
    page.calls[2].resolve(
      jsonResponse({ result: playlist("A"), spotifyConnected: true }),
    )
    await flush()
    expect(page.html()).toContain("playlist/A")
    expect(page.html()).toContain("picks_failed")
    expect(page.html()).toContain("Rebuild")
  })

  it("does not ask for status again after a rejected key or Spotify not connected", async () => {
    const page = boot("Book A")
    page.calls[0].resolve(
      jsonResponse({ result: null, spotifyConnected: true }),
    )
    await flush()
    page.clickBuild()
    await flush()
    page.calls[1].resolve(jsonResponse({ error: "spotify_not_connected" }, 400))
    await flush()
    expect(page.calls).toHaveLength(2)
    expect(page.html()).toContain("Connect Spotify first.")

    const page2 = boot("Book A")
    page2.calls[0].resolve(
      jsonResponse({ result: null, spotifyConnected: true }),
    )
    await flush()
    page2.clickBuild()
    await flush()
    page2.calls[1].resolve(jsonResponse({ error: "bad key" }, 401))
    await flush()
    expect(page2.calls).toHaveLength(2)
    expect(page2.html()).toContain("Key rejected")
    expect(page2.html()).not.toContain("st-build")
  })

  it("a build that starts while the refetch is out wins over the refetch answer", async () => {
    const page = boot("Book A")
    page.calls[0].resolve(
      jsonResponse({ result: null, spotifyConnected: true }),
    )
    await flush()
    page.clickBuild()
    await flush()
    page.calls[1].resolve(jsonResponse({ error: "picks_failed" }, 502))
    await flush()
    expect(page.calls).toHaveLength(3) // the refetch, still unanswered

    page.clickBuild()
    await flush()
    page.calls[3].resolve(jsonResponse(picked))
    await flush()
    page.calls[4].resolve(jsonResponse(playlist("A")))
    await flush()
    expect(page.html()).toContain("playlist/A")

    page.calls[2].resolve(
      jsonResponse({ result: null, spotifyConnected: true }),
    )
    await flush()
    expect(page.html()).toContain("playlist/A")
  })
})
