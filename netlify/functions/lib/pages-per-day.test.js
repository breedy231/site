import { readFileSync } from "node:fs"
import { afterEach, describe, expect, it, vi } from "vitest"

// The mini-app is plain HTML served as-is, so the date helpers are pulled
// out of the page between `// ppd:begin` and `// ppd:end` markers.
const html = readFileSync(
  new URL("../../../public/pages-per-day/index.html", import.meta.url),
  "utf8",
)

function load() {
  const start = html.indexOf("// ppd:begin")
  const end = html.indexOf("// ppd:end")
  expect(start).toBeGreaterThan(-1)
  expect(end).toBeGreaterThan(start)
  const code = html.slice(start, end)
  return new Function(
    `${code}; return { ymdLocal, daysLeftUntil, planDays, pagesDone, samePickedBook }`,
  )()
}

const originalTZ = process.env.TZ
afterEach(() => {
  if (originalTZ === undefined) delete process.env.TZ
  else process.env.TZ = originalTZ
})

describe("ymdLocal", () => {
  it("uses the local date east of UTC", () => {
    process.env.TZ = "Asia/Tokyo"
    const { ymdLocal } = load()
    // 00:30 and 08:00 in Tokyo are still the 11th in UTC (toISOString's date).
    expect(ymdLocal(new Date(2026, 11, 12, 0, 30))).toBe("2026-12-12")
    expect(ymdLocal(new Date(2026, 11, 12, 8, 0))).toBe("2026-12-12")
    expect(ymdLocal(new Date(2026, 11, 12, 10, 0))).toBe("2026-12-12")
  })

  it("uses the local date late in the evening west of UTC", () => {
    process.env.TZ = "America/Chicago"
    const { ymdLocal } = load()
    expect(ymdLocal(new Date(2026, 11, 12, 23, 30))).toBe("2026-12-12")
  })

  it("zero pads month and day", () => {
    process.env.TZ = "America/Chicago"
    const { ymdLocal } = load()
    expect(ymdLocal(new Date(2026, 0, 5, 8, 0))).toBe("2026-01-05")
  })
})

describe("daysLeftUntil", () => {
  it("counts 7 days across the fall clock change", () => {
    process.env.TZ = "America/Chicago"
    const { daysLeftUntil } = load()
    expect(daysLeftUntil(new Date(2026, 9, 30, 10, 0), "2026-11-06")).toBe(7)
  })

  it("counts 7 days across the spring clock change", () => {
    process.env.TZ = "America/Chicago"
    const { daysLeftUntil } = load()
    expect(daysLeftUntil(new Date(2026, 2, 4, 10, 0), "2026-03-11")).toBe(7)
  })

  it("counts tomorrow as 1, today as 0, yesterday as -1", () => {
    process.env.TZ = "America/Chicago"
    const { daysLeftUntil } = load()
    const now = new Date(2026, 11, 12, 23, 30)
    expect(daysLeftUntil(now, "2026-12-13")).toBe(1)
    expect(daysLeftUntil(now, "2026-12-12")).toBe(0)
    expect(daysLeftUntil(now, "2026-12-11")).toBe(-1)
  })

  it("ignores the time of day", () => {
    process.env.TZ = "America/Chicago"
    const { daysLeftUntil } = load()
    expect(daysLeftUntil(new Date(2026, 11, 12, 0, 0), "2026-12-14")).toBe(2)
    expect(daysLeftUntil(new Date(2026, 11, 12, 23, 59), "2026-12-14")).toBe(2)
  })

  it("works across a year end", () => {
    process.env.TZ = "Asia/Tokyo"
    const { daysLeftUntil } = load()
    expect(daysLeftUntil(new Date(2026, 11, 30, 9, 0), "2027-01-02")).toBe(3)
  })
})

describe("planDays", () => {
  const { planDays } = load()

  it("counts the deadline day itself as one day", () => {
    expect(planDays(0)).toBe(1)
  })

  it("keeps every other number as it is", () => {
    expect(planDays(1)).toBe(1)
    expect(planDays(7)).toBe(7)
    expect(planDays(-1)).toBe(-1)
  })
})

describe("pagesDone", () => {
  const { pagesDone } = load()

  it("is 0 for blank or text", () => {
    expect(pagesDone("pages", "", 300)).toBe(0)
    expect(pagesDone("pages", "abc", 300)).toBe(0)
    expect(pagesDone("pct", "", 300)).toBe(0)
    expect(pagesDone("pct", "abc", 300)).toBe(0)
  })

  it("takes whole pages as typed", () => {
    expect(pagesDone("pages", "120", 300)).toBe(120)
    expect(pagesDone("pages", "120.9", 300)).toBe(120)
  })

  it("treats negative as 0 in both modes", () => {
    expect(pagesDone("pages", "-5", 300)).toBe(0)
    expect(pagesDone("pct", "-5", 300)).toBe(0)
  })

  it("stops at the total", () => {
    expect(pagesDone("pages", "999", 300)).toBe(300)
  })

  it("takes a decimal percent", () => {
    expect(pagesDone("pct", "12.5", 200)).toBe(25)
    expect(pagesDone("pct", "33.3", 300)).toBe(100)
  })

  it("stops percent at 100", () => {
    expect(pagesDone("pct", "150", 300)).toBe(300)
  })
})

describe("calculator left open overnight", () => {
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(
    m => m[1],
  )
  const calcScript = scripts.filter(s => s.includes("// ppd:begin"))

  function boot(
    saved,
    { fetch = vi.fn(), setTimeout = vi.fn(), clearTimeout = vi.fn() } = {},
  ) {
    const store = { "ppd-book": JSON.stringify(saved) }
    const setItem = vi.fn((k, v) => {
      store[k] = String(v)
    })
    const localStorage = {
      getItem: k => (k in store ? store[k] : null),
      setItem,
    }
    const els = {}
    const element = () => {
      const listeners = {}
      return {
        value: "",
        min: "",
        classList: { toggle() {} },
        setAttribute() {},
        addEventListener: (type, fn) => {
          listeners[type] = fn
        },
        listeners,
        disabled: false,
        textContent: "",
        querySelectorAll: () => [],
        set innerHTML(v) {
          this.html = v
        },
        get innerHTML() {
          return this.html ?? ""
        },
      }
    }
    const docListeners = {}
    const winListeners = {}
    const document = {
      visibilityState: "visible",
      getElementById: id => (els[id] ??= element()),
      createElement: () => {
        const div = { textContent: "" }
        Object.defineProperty(div, "innerHTML", {
          get: () => div.textContent,
        })
        return div
      },
      addEventListener: (type, fn) => {
        docListeners[type] = fn
      },
      dispatchEvent: vi.fn(),
    }
    const window = {
      addEventListener: (type, fn) => {
        winListeners[type] = fn
      },
    }
    new Function(
      "document",
      "localStorage",
      "window",
      "fetch",
      "setTimeout",
      "clearTimeout",
      "CustomEvent",
      calcScript[0],
    )(document, localStorage, window, fetch, setTimeout, clearTimeout, class {})
    return {
      document,
      setItem,
      docListeners,
      winListeners,
      result: () => els["result-slot"].innerHTML,
      min: () => els["deadline"].min,
      els,
    }
  }

  afterEach(() => {
    vi.useRealTimers()
  })

  const book = {
    title: "T",
    totalPages: "300",
    pagesRead: "0",
    mode: "pages",
    deadline: "2026-12-31",
  }

  it("finds exactly one calculator script", () => {
    expect(calcScript).toHaveLength(1)
  })

  it("updates days left and the earliest deadline when the tab is shown again", () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 11, 29, 22, 0))
    const page = boot(book)
    expect(page.result()).toContain("150<span>pg/day")
    expect(page.min()).toBe("2026-12-29")

    vi.setSystemTime(new Date(2026, 11, 30, 7, 0))
    page.docListeners.visibilitychange()
    expect(page.result()).toContain("300<span>pg/day")
    expect(page.min()).toBe("2026-12-30")
    expect(page.setItem).not.toHaveBeenCalled()
    expect(page.document.dispatchEvent).not.toHaveBeenCalled()
  })

  it("does nothing when the tab is hidden", () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 11, 29, 22, 0))
    const page = boot(book)
    const before = page.result()
    vi.setSystemTime(new Date(2026, 11, 30, 7, 0))
    page.document.visibilityState = "hidden"
    page.docListeners.visibilitychange()
    expect(page.result()).toBe(before)
    expect(page.min()).toBe("2026-12-29")
  })

  it("updates on pageshow too, without saving", () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 11, 29, 22, 0))
    const page = boot(book)
    vi.setSystemTime(new Date(2027, 0, 1, 7, 0))
    page.winListeners.pageshow()
    expect(page.result()).toContain("That deadline has already passed.")
    expect(page.min()).toBe("2027-01-01")
    expect(page.setItem).not.toHaveBeenCalled()
    expect(page.document.dispatchEvent).not.toHaveBeenCalled()
  })

  it("treats a deadline of today as one day left", () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 11, 31, 7, 0))
    const page = boot({ ...book, pagesRead: "150" })
    expect(page.result()).toContain("150<span>pg/day")
    expect(page.result()).toContain('<div class="m-val">1</div>')
    expect(page.result()).not.toContain("already passed")
  })

  it("still says the deadline passed for yesterday", () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2027, 0, 1, 7, 0))
    const page = boot({ ...book, pagesRead: "150" })
    expect(page.result()).toContain("That deadline has already passed.")
  })

  it("no longer registers a service worker", () => {
    expect(html).not.toContain("serviceWorker")
  })

  it("shows the full book left for a negative pages-read", () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 11, 29, 22, 0))
    const page = boot({ ...book, pagesRead: "-5" })
    expect(page.result()).toContain('<div class="m-val">300</div>')
    expect(page.result()).not.toContain("305")
  })
})

describe("book lookup answers", () => {
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(
    m => m[1],
  )
  const calcScript = scripts.find(s => s.includes("// ppd:begin"))

  const FAILED =
    "Couldn't search. Check your connection, or enter pages by hand."

  // A fetch the test answers by hand, one call at a time.
  function fakeFetch() {
    const calls = []
    const fetch = vi.fn(
      (url, init) =>
        new Promise((resolve, reject) => {
          const signal = init?.signal
          calls.push({ resolve, reject, init })
          // a real fetch rejects when its signal aborts
          signal?.addEventListener("abort", () => reject(signal.reason))
        }),
    )
    return { fetch, calls }
  }
  const ok = docs => ({ ok: true, json: async () => ({ docs }) })

  function boot(saved) {
    const store = saved ? { "ppd-book": JSON.stringify(saved) } : {}
    const setItem = vi.fn((k, v) => {
      store[k] = String(v)
    })
    let items = []
    const els = {}
    const element = () => {
      const listeners = {}
      return {
        value: "",
        min: "",
        disabled: false,
        textContent: "",
        html: "",
        classList: { toggle() {} },
        setAttribute() {},
        addEventListener: (type, fn) => {
          listeners[type] = fn
        },
        listeners,
        focus() {},
        // fake clickable .dd-item elements, one per data-idx in the markup
        querySelectorAll() {
          return [...this.html.matchAll(/data-idx="(\d+)"/g)].map(m => ({
            dataset: { idx: m[1] },
            addEventListener: (type, fn) => items.push({ idx: +m[1], fn }),
          }))
        },
        set innerHTML(v) {
          this.html = v
        },
        get innerHTML() {
          return this.html
        },
      }
    }
    const docListeners = {}
    const document = {
      visibilityState: "visible",
      getElementById: id => (els[id] ??= element()),
      createElement: () => {
        const div = { textContent: "" }
        Object.defineProperty(div, "innerHTML", { get: () => div.textContent })
        return div
      },
      addEventListener: (type, fn) => {
        docListeners[type] = fn
      },
      dispatchEvent: vi.fn(),
    }
    const localStorage = {
      getItem: k => (k in store ? store[k] : null),
      setItem,
    }
    const window = { addEventListener() {} }
    const { fetch, calls } = fakeFetch()
    const timers = []
    const setTimeout = vi.fn((fn, ms) => timers.push({ fn, ms, live: true }))
    const clearTimeout = vi.fn(handle => {
      if (handle) timers[handle - 1].live = false
    })
    new Function(
      "document",
      "localStorage",
      "window",
      "fetch",
      "setTimeout",
      "clearTimeout",
      "CustomEvent",
      calcScript,
    )(document, localStorage, window, fetch, setTimeout, clearTimeout, class {})
    const title = els["book-title"]
    const button = els["lookup-btn"]
    const dropdown = els["dropdown"]
    const page = {
      title,
      button,
      dropdown,
      calls,
      timers,
      search: q => {
        title.value = q
        return button.listeners.click()
      },
      outsideTap: () =>
        docListeners.mousedown({ target: { closest: () => null } }),
      fireTimer: i => {
        if (timers[i].live) timers[i].fn()
      },
      // for the progress tests
      els,
      setItem,
      written: () => JSON.parse(store["ppd-book"]),
      async lookup(q, docs) {
        items = []
        const done = page.search(q)
        page.calls[page.calls.length - 1].resolve(ok(docs))
        await done
      },
      pick(i) {
        items.find(x => x.idx === i).fn()
      },
      type(id, v) {
        els[id].value = v
        els[id].listeners.input()
      },
    }
    return page
  }

  it("shows the results of a search", async () => {
    const page = boot()
    const done = page.search("dune")
    expect(page.button.disabled).toBe(true)
    expect(page.dropdown.innerHTML).toContain("Searching")
    page.calls[0].resolve(ok([{ title: "Dune" }]))
    await done
    expect(page.dropdown.innerHTML).toContain("Dune")
    expect(page.button.disabled).toBe(false)
    expect(page.button.textContent).toBe("Look up")
  })

  it("the old No results timer does not clear a newer result", async () => {
    const page = boot()
    let done = page.search("zzzz")
    page.calls[0].resolve(ok([]))
    await done
    expect(page.dropdown.innerHTML).toContain("No results")
    expect(page.timers).toHaveLength(1)
    expect(page.timers[0].ms).toBe(2000)

    done = page.search("dune")
    page.calls[1].resolve(ok([{ title: "Dune" }]))
    await done
    page.fireTimer(0) // a real timer would have been cleared when search 2 began
    expect(page.dropdown.innerHTML).toContain("Dune")
  })

  it("an empty docs list still says No results, then clears after 2 s", async () => {
    const page = boot()
    const done = page.search("zzzz")
    page.calls[0].resolve(ok([]))
    await done
    expect(page.dropdown.innerHTML).toContain("No results")
    expect(page.button.disabled).toBe(false)
    page.fireTimer(0)
    expect(page.dropdown.innerHTML).toBe("")
  })

  it("drops a late answer after an outside tap", async () => {
    const page = boot()
    const done = page.search("dune")
    page.outsideTap()
    expect(page.dropdown.innerHTML).toBe("")
    page.calls[0].resolve(ok([{ title: "Dune" }]))
    await done
    expect(page.dropdown.innerHTML).toBe("")
    expect(page.button.disabled).toBe(false)
    expect(page.button.textContent).toBe("Look up")
  })

  it("a search made after an outside tap shows again", async () => {
    const page = boot()
    const first = page.search("dune")
    page.outsideTap()
    const second = page.search("dune")
    page.calls[0].resolve(ok([{ title: "Old" }]))
    page.calls[1].resolve(ok([{ title: "New" }]))
    await Promise.all([first, second])
    expect(page.dropdown.innerHTML).toContain("New")
    expect(page.dropdown.innerHTML).not.toContain("Old")
  })

  it("drops a late answer after the title was edited", async () => {
    const page = boot()
    const done = page.search("dune")
    page.title.value = "dun"
    page.calls[0].resolve(ok([{ title: "Dune" }]))
    await done
    expect(page.dropdown.innerHTML).toBe("")
    expect(page.button.disabled).toBe(false)
    expect(page.button.textContent).toBe("Look up")
  })

  it("an older answer neither shows nor frees the button while a newer search runs", async () => {
    const page = boot()
    const first = page.search("dune")
    const second = page.search("dune messiah")
    page.calls[0].resolve(ok([{ title: "Old" }]))
    await first
    expect(page.dropdown.innerHTML).toContain("Searching")
    expect(page.button.disabled).toBe(true)
    expect(page.button.textContent).not.toBe("Look up")
    page.calls[1].resolve(ok([{ title: "New" }]))
    await second
    expect(page.dropdown.innerHTML).toContain("New")
    expect(page.button.disabled).toBe(false)
    expect(page.button.textContent).toBe("Look up")
  })

  it("says so when the request fails", async () => {
    const page = boot()
    const done = page.search("dune")
    page.calls[0].reject(new TypeError("Failed to fetch"))
    await done
    expect(page.dropdown.innerHTML).toContain(FAILED)
    expect(page.dropdown.innerHTML).not.toContain("No results")
    expect(page.button.disabled).toBe(false)
    expect(page.timers).toHaveLength(1)
    expect(page.timers[0].ms).toBe(2000)
    page.fireTimer(0)
    expect(page.dropdown.innerHTML).toBe("")
  })

  it("says so for a 500", async () => {
    const page = boot()
    const done = page.search("dune")
    page.calls[0].resolve({ ok: false, status: 500, json: async () => ({}) })
    await done
    expect(page.dropdown.innerHTML).toContain(FAILED)
    expect(page.button.disabled).toBe(false)
  })

  it("says so when the body is not JSON", async () => {
    const page = boot()
    const done = page.search("dune")
    page.calls[0].resolve({
      ok: true,
      json: async () => {
        throw new SyntaxError("Unexpected token <")
      },
    })
    await done
    expect(page.dropdown.innerHTML).toContain(FAILED)
  })

  it("a failure timer from an old search does not clear a newer result", async () => {
    const page = boot()
    let done = page.search("dune")
    page.calls[0].reject(new TypeError("Failed to fetch"))
    await done
    done = page.search("dune")
    page.calls[1].resolve(ok([{ title: "Dune" }]))
    await done
    page.fireTimer(0)
    expect(page.dropdown.innerHTML).toContain("Dune")
  })

  describe("time limit", () => {
    afterEach(() => {
      vi.unstubAllGlobals()
    })

    // Stands in for AbortSignal.timeout: hands out a signal the test aborts.
    function stubTimeout() {
      const controller = new AbortController()
      const timeout = vi.fn(() => controller.signal)
      vi.stubGlobal("AbortSignal", { timeout })
      return {
        timeout,
        expire: () =>
          controller.abort(new DOMException("timed out", "TimeoutError")),
      }
    }

    it("gives the request a 10 s signal", async () => {
      const { timeout } = stubTimeout()
      const page = boot()
      const done = page.search("dune")
      expect(timeout).toHaveBeenCalledWith(10000)
      expect(page.calls[0].init.signal).toBeDefined()
      page.calls[0].resolve(ok([{ title: "Dune" }]))
      await done
      expect(page.dropdown.innerHTML).toContain("Dune")
    })

    it("a request that never answers fails after the limit and frees the button", async () => {
      const { expire } = stubTimeout()
      const page = boot()
      const done = page.search("dune")
      expect(page.button.disabled).toBe(true)
      expect(page.dropdown.innerHTML).toContain("Searching")
      expire()
      await done
      expect(page.dropdown.innerHTML).toContain(FAILED)
      expect(page.button.disabled).toBe(false)
      expect(page.button.textContent).toBe("Look up")
      // a new search can start
      const again = page.search("dune")
      expect(page.calls).toHaveLength(2)
      page.calls[1].resolve(ok([{ title: "Dune" }]))
      await again
      expect(page.dropdown.innerHTML).toContain("Dune")
    })

    it("a body that stalls is cut off by the same limit", async () => {
      const { expire } = stubTimeout()
      const page = boot()
      const done = page.search("dune")
      const { signal } = page.calls[0].init
      page.calls[0].resolve({
        ok: true,
        json: () =>
          new Promise((_, reject) => {
            signal.addEventListener("abort", () => reject(signal.reason))
          }),
      })
      // let searchBooks reach json() before the limit expires
      await new Promise(resolve => setImmediate(resolve))
      expire()
      await done
      expect(page.dropdown.innerHTML).toContain(FAILED)
      expect(page.button.disabled).toBe(false)
      expect(page.button.textContent).toBe("Look up")
    })

    it("sends no signal when AbortSignal.timeout is missing", async () => {
      vi.stubGlobal("AbortSignal", {})
      const page = boot()
      const done = page.search("dune")
      expect(page.calls[0].init?.signal).toBeUndefined()
      page.calls[0].resolve(ok([{ title: "Dune" }]))
      await done
      expect(page.dropdown.innerHTML).toContain("Dune")
    })

    it("sends no signal when AbortSignal does not exist", async () => {
      vi.stubGlobal("AbortSignal", undefined)
      const page = boot()
      const done = page.search("dune")
      expect(page.calls[0].init?.signal).toBeUndefined()
      page.calls[0].resolve(ok([{ title: "Dune" }]))
      await done
      expect(page.dropdown.innerHTML).toContain("Dune")
    })
  })

  describe("picking a book and the progress", () => {
    const base = {
      title: "Dune",
      author: "Frank Herbert",
      totalPages: "600",
      pagesRead: "120",
      percentRead: "20",
      mode: "pages",
      deadline: "2027-02-01",
    }
    const picked = {
      ...base,
      progressFor: "Dune",
      progressPicked: true,
    }
    const emma = {
      title: "Emma",
      author_name: ["Jane Austen"],
      number_of_pages_median: 400,
    }
    const emmaNoPages = { title: "Emma", author_name: ["Jane Austen"] }

    it("a different book with pages clears progress, keeps deadline and mode", async () => {
      const page = boot({ ...picked, mode: "pct" })
      await page.lookup("emma", [emma])
      page.pick(0)
      const w = page.written()
      expect(w).toMatchObject({
        title: "Emma",
        totalPages: 400,
        pagesRead: "",
        percentRead: "",
        deadline: "2027-02-01",
        mode: "pct",
        progressFor: "Emma",
        progressPicked: true,
      })
      expect(page.els["pages-read"].value).toBe("")
    })

    it("a different book without a page count empties total pages too", async () => {
      const page = boot(picked)
      await page.lookup("emma", [emmaNoPages])
      page.pick(0)
      expect(page.written()).toMatchObject({
        title: "Emma",
        totalPages: "",
        pagesRead: "",
      })
    })

    it("the same title in another case keeps progress", async () => {
      const page = boot(picked)
      await page.lookup("dune", [
        { title: "DUNE", number_of_pages_median: 500 },
      ])
      page.pick(0)
      expect(page.written()).toMatchObject({
        title: "DUNE",
        totalPages: 500,
        pagesRead: "120",
        percentRead: "20",
      })
    })

    it("the same book with no page count keeps the old total", async () => {
      const page = boot(picked)
      await page.lookup("dune", [{ title: "Dune" }])
      page.pick(0)
      expect(page.written()).toMatchObject({
        totalPages: "600",
        pagesRead: "120",
      })
    })

    it("a search alone writes nothing", async () => {
      const page = boot(picked)
      await page.lookup("emma", [emma])
      expect(page.setItem).not.toHaveBeenCalled()
    })

    it("typing a title clears nothing", () => {
      const page = boot(picked)
      page.type("book-title", "Emma")
      expect(page.written()).toMatchObject({
        pagesRead: "120",
        totalPages: "600",
      })
    })

    it("numbers typed after a new title are kept, also after booting again", async () => {
      const page = boot(picked)
      await page.lookup("emma", [emma])
      page.pick(0)
      page.type("pages-read", "30")
      expect(page.written()).toMatchObject({
        pagesRead: "30",
        progressFor: "Emma",
        progressPicked: true,
      })
      const again = boot(page.written())
      await again.lookup("emma", [emma])
      again.pick(0)
      expect(again.written()).toMatchObject({ pagesRead: "30" })
    })

    it("progress typed under a hand-typed title is not wiped by picking it", async () => {
      const page = boot(picked)
      page.type("book-title", "Emma")
      page.type("total-pages", "300")
      page.type("pages-read", "50")
      expect(page.written()).toMatchObject({
        progressFor: "Emma",
        progressPicked: false,
      })
      await page.lookup("Emma", [emma])
      page.pick(0)
      expect(page.written()).toMatchObject({ pagesRead: "50", totalPages: 400 })
    })

    it("progress typed under a hand-typed title is cleared by a search for another book", async () => {
      const page = boot(picked)
      page.type("book-title", "Emma")
      page.type("pages-read", "50")
      await page.lookup("Persuasion", [
        { title: "Persuasion", number_of_pages_median: 250 },
      ])
      page.pick(0)
      expect(page.written()).toMatchObject({ pagesRead: "", totalPages: 250 })
    })

    it("a saved empty progressFor stays empty, so any pick keeps the numbers", async () => {
      const page = boot({ ...base, progressFor: "", progressPicked: false })
      await page.lookup("emma", [emma])
      page.pick(0)
      expect(page.written()).toMatchObject({
        pagesRead: "120",
        totalPages: 400,
      })
    })

    it("a series name and its colon title count as one book", async () => {
      const page = boot(picked)
      await page.lookup("dune", [{ title: "Dune: Messiah" }])
      page.pick(0)
      expect(page.written()).toMatchObject({ pagesRead: "120" })
    })

    it("typing only a total under a new title adopts the old pages read (spec 87)", async () => {
      const page = boot(picked)
      page.type("book-title", "Emma")
      page.type("total-pages", "300")
      await page.lookup("Emma", [emma])
      page.pick(0)
      expect(page.written()).toMatchObject({ pagesRead: "120" })
    })

    describe("old records with no progressFor", () => {
      it("opening the page writes nothing", () => {
        const page = boot(base)
        expect(page.setItem).not.toHaveBeenCalled()
      })

      it("re-picking the same title keeps progress", async () => {
        const page = boot(base)
        await page.lookup("Dune", [
          { title: "Dune", number_of_pages_median: 412 },
        ])
        page.pick(0)
        expect(page.written()).toMatchObject({
          pagesRead: "120",
          totalPages: 412,
        })
      })

      it("picking Dune (Dune, #1) for saved Dune keeps progress", async () => {
        const page = boot(base)
        await page.lookup("dune", [{ title: "Dune (Dune, #1)" }])
        page.pick(0)
        expect(page.written()).toMatchObject({
          pagesRead: "120",
          totalPages: "600",
        })
      })

      it("picking a subtitled edition keeps progress", async () => {
        const page = boot({ ...base, title: "The Hobbit" })
        await page.lookup("The Hobbit", [
          { title: "The Hobbit: There and Back Again" },
        ])
        page.pick(0)
        expect(page.written()).toMatchObject({ pagesRead: "120" })
      })

      it("saved hobbit looked up as hobbit keeps progress on a differently named edition", async () => {
        const page = boot({ ...base, title: "hobbit" })
        await page.lookup("hobbit", [
          { title: "The Hobbit, or There and Back Again" },
        ])
        page.pick(0)
        expect(page.written()).toMatchObject({
          pagesRead: "120",
          progressFor: "The Hobbit, or There and Back Again",
          progressPicked: true,
        })
      })

      it("the same holds after a deadline change and a reload", async () => {
        const first = boot({ ...base, title: "hobbit" })
        first.type("deadline", "2027-03-01")
        expect(first.written()).toMatchObject({
          progressFor: "hobbit",
          progressPicked: false,
          deadline: "2027-03-01",
        })
        const page = boot(first.written())
        await page.lookup("hobbit", [
          { title: "The Hobbit, or There and Back Again" },
        ])
        page.pick(0)
        expect(page.written()).toMatchObject({
          pagesRead: "120",
          deadline: "2027-03-01",
        })
      })

      it("typing a new title and picking it clears", async () => {
        const page = boot(base)
        page.type("book-title", "Emma")
        await page.lookup("Emma", [emma])
        page.pick(0)
        expect(page.written()).toMatchObject({
          title: "Emma",
          pagesRead: "",
          percentRead: "",
          totalPages: 400,
          deadline: "2027-02-01",
        })
      })
    })
  })
})

describe("samePickedBook", () => {
  const { samePickedBook } = load()
  // (progressFor, progressPicked, query, picked)
  const same = (...a) => samePickedBook(...a)

  it("is true when there is no progress title yet", () => {
    expect(same("", false, "dune", "Dune")).toBe(true)
    expect(same("  ", true, "x", "Emma")).toBe(true)
  })

  it("matches the picked title after case, spaces and articles", () => {
    expect(same("Dune", true, "dune", "dune")).toBe(true)
    expect(same("  The   Hobbit ", true, "q", "hobbit")).toBe(true)
    expect(same("A Study in Scarlet", true, "q", "study in scarlet")).toBe(true)
    expect(same("An Echo", true, "q", "Echo")).toBe(true)
  })

  it("drops a trailing bracketed part", () => {
    expect(same("Dune", true, "q", "Dune (Dune, #1)")).toBe(true)
    expect(same("Emma (Penguin Classics)", true, "q", "Emma")).toBe(true)
  })

  it("matches a title and its prefix before the first colon", () => {
    expect(
      same("The Hobbit", true, "q", "The Hobbit: There and Back Again"),
    ).toBe(true)
    expect(
      same("The Hobbit: There and Back Again", true, "q", "The Hobbit"),
    ).toBe(true)
  })

  it("does not match two different subtitles", () => {
    expect(same("Dune: Part One", true, "q", "Dune: Part Two")).toBe(false)
  })

  it("accepts a trailing square bracket and ignores an empty title", () => {
    expect(same("Emma [Illustrated]", true, "q", "Emma")).toBe(true)
    expect(same("Emma", true, "q", "(Penguin)")).toBe(false)
    expect(same("Emma", true, "q", ": x")).toBe(false)
  })

  it("does not match a different book", () => {
    expect(same("Dune", true, "emma", "Emma")).toBe(false)
    expect(same("Dune", true, "dune", "Dune Messiah")).toBe(false)
  })

  it("matches the query only when the title was not picked", () => {
    expect(same("hobbit", false, "hobbit", "Hobbit, or There and Back")).toBe(
      true,
    )
    expect(same("hobbit", true, "hobbit", "Hobbit, or There and Back")).toBe(
      false,
    )
    expect(same("Dune", false, "Emma", "Emma Woodhouse")).toBe(false)
  })
})
