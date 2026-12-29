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
    `${code}; return { ymdLocal, daysLeftUntil, pagesDone }`,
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
    vi.setSystemTime(new Date(2026, 11, 31, 7, 0))
    page.winListeners.pageshow()
    expect(page.result()).toContain("That deadline has already passed.")
    expect(page.min()).toBe("2026-12-31")
    expect(page.setItem).not.toHaveBeenCalled()
    expect(page.document.dispatchEvent).not.toHaveBeenCalled()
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
      () =>
        new Promise((resolve, reject) => {
          calls.push({ resolve, reject })
        }),
    )
    return { fetch, calls }
  }
  const ok = docs => ({ ok: true, json: async () => ({ docs }) })

  function boot() {
    const store = {}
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
        querySelectorAll: () => [],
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
      setItem: (k, v) => {
        store[k] = String(v)
      },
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
    return {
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
    }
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
})
