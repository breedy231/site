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

  function boot(saved) {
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
      "CustomEvent",
      calcScript[0],
    )(document, localStorage, window, vi.fn(), vi.fn(), class {})
    return {
      document,
      setItem,
      docListeners,
      winListeners,
      result: () => els["result-slot"].innerHTML,
      min: () => els["deadline"].min,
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
