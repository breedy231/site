import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  MIN_DAYS_LOADED,
  cleanTitle,
  countLoadedDays,
  dateParts,
  hasEnoughDays,
  isBlocked,
  isGameFriendly,
  rankWords,
} from "./trending.js"

const handler = (await import("../trending.js")).default

describe("isGameFriendly", () => {
  it.each([
    "",
    undefined,
    "Main_Page",
    "Special:Search",
    "Wikipedia:About",
    "Deaths_in_2026",
    "2026",
    "2026_in_film",
    "List_of_popes",
    "Mercury_(disambiguation)",
    "December_6",
  ])("rejects %j", title => {
    expect(isGameFriendly(title)).toBe(false)
  })

  it.each(["Taylor_Swift", "1917_(2019_film)"])("accepts %s", title => {
    expect(isGameFriendly(title)).toBe(true)
  })
})

describe("cleanTitle", () => {
  it("drops a trailing parenthetical", () => {
    expect(cleanTitle("Dune_(2021_film)")).toBe("Dune")
  })
  it("turns underscores into spaces", () => {
    expect(cleanTitle("Taylor_Swift")).toBe("Taylor Swift")
  })
  it("only removes a trailing parenthetical", () => {
    expect(cleanTitle("Foo_(bar)_baz")).toBe("Foo (bar) baz")
  })
})

describe("isBlocked", () => {
  it.each(["Sex Education", "Pornhub", "Anal"])("blocks %s", title => {
    expect(isBlocked(title)).toBe(true)
  })
  it.each(["Analysis", "Essex", "Middlesex"])("allows %s", title => {
    expect(isBlocked(title)).toBe(false)
  })
})

describe("dateParts", () => {
  it("subtracts days in UTC and zero-pads", () => {
    expect(dateParts(2, new Date("2026-01-01T00:30:00Z"))).toEqual({
      year: 2025,
      month: "12",
      day: "30",
    })
  })
  it("zero-pads month and day", () => {
    expect(dateParts(0, new Date("2026-03-05T12:00:00Z"))).toEqual({
      year: 2026,
      month: "03",
      day: "05",
    })
  })
  it("does not mutate the date passed in", () => {
    const now = new Date("2026-03-05T12:00:00Z")
    dateParts(3, now)
    expect(now.toISOString()).toBe("2026-03-05T12:00:00.000Z")
  })
})

describe("rankWords", () => {
  it("sums views across days and sorts by total", () => {
    const days = [
      [
        { article: "A", views: 10 },
        { article: "B", views: 5 },
      ],
      [
        { article: "A", views: 1 },
        { article: "B", views: 20 },
      ],
    ]
    expect(rankWords(days)).toEqual(["B", "A"])
  })

  it("merges titles that clean to the same text", () => {
    const days = [
      [
        { article: "Dune_(2021_film)", views: 10 },
        { article: "Dune_(novel)", views: 10 },
        { article: "Other", views: 15 },
      ],
    ]
    expect(rankWords(days)).toEqual(["Dune", "Other"])
  })

  it("drops titles over 40 characters after cleaning", () => {
    const long = "A".repeat(41)
    const ok = "A".repeat(40)
    expect(
      rankWords([
        [
          { article: long, views: 9 },
          { article: ok, views: 1 },
        ],
      ]),
    ).toEqual([ok])
  })

  it("measures length after cleaning, not before", () => {
    const raw = `${"A".repeat(35)}_(a_long_parenthetical_remark)`
    expect(rankWords([[{ article: raw, views: 1 }]])).toEqual(["A".repeat(35)])
  })

  it("drops blocked and non-friendly titles", () => {
    expect(
      rankWords([
        [
          { article: "Pornhub", views: 99 },
          { article: "Main_Page", views: 99 },
          { article: "Special:Search", views: 99 },
          { article: "Fine", views: 1 },
        ],
      ]),
    ).toEqual(["Fine"])
  })

  it("caps at 80", () => {
    const articles = Array.from({ length: 100 }, (_, i) => ({
      article: `Title_${i}`,
      views: i,
    }))
    const out = rankWords([articles])
    expect(out).toHaveLength(80)
    expect(out[0]).toBe("Title 99")
    expect(out[79]).toBe("Title 20")
  })

  it("counts missing views as 0", () => {
    expect(
      rankWords([[{ article: "NoViews" }, { article: "Some", views: 1 }]]),
    ).toEqual(["Some", "NoViews"])
  })

  it("returns [] for no data", () => {
    expect(rankWords([[], []])).toEqual([])
  })
})

describe("rankWords with failed days", () => {
  it("skips null (failed) days", () => {
    expect(rankWords([null, [{ article: "A", views: 2 }], null, []])).toEqual([
      "A",
    ])
  })

  it("returns [] when every day failed", () => {
    expect(rankWords([null, null])).toEqual([])
  })
})

describe("countLoadedDays", () => {
  it("counts arrays, including empty ones, and not null or other values", () => {
    expect(countLoadedDays([[], [{}], null, undefined, {}, "x", 3])).toBe(2)
  })

  it("is 0 for no days", () => {
    expect(countLoadedDays([])).toBe(0)
  })
})

describe("hasEnoughDays", () => {
  it("uses a minimum of 12 by default", () => {
    expect(MIN_DAYS_LOADED).toBe(12)
    expect(hasEnoughDays(11)).toBe(false)
    expect(hasEnoughDays(12)).toBe(true)
    expect(hasEnoughDays(14)).toBe(true)
    expect(hasEnoughDays(0)).toBe(false)
  })

  it("takes an explicit minimum", () => {
    expect(hasEnoughDays(3, 4)).toBe(false)
    expect(hasEnoughDays(4, 4)).toBe(true)
  })
})

describe("handler", () => {
  const NOW = new Date("2026-12-06T10:00:00Z")
  let fetchMock

  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
    fetchMock = vi.fn()
    vi.stubGlobal("fetch", fetchMock)
    vi.spyOn(console, "error").mockImplementation(() => {})
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  const get = () =>
    handler(new Request("https://x.test/.netlify/functions/trending"))
  const ok = articles => ({
    ok: true,
    json: async () => ({ items: [{ articles }] }),
  })

  it("rejects non-GET with 405", async () => {
    const res = await handler(
      new Request("https://x.test/.netlify/functions/trending", {
        method: "POST",
      }),
    )
    expect(res.status).toBe(405)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("requests days 2 to 15 before now, each with a User-Agent", async () => {
    fetchMock.mockResolvedValue(ok([{ article: "A", views: 1 }]))
    await get()
    expect(fetchMock).toHaveBeenCalledTimes(14)
    const urls = fetchMock.mock.calls.map(c => c[0])
    const expected = []
    for (let n = 2; n <= 15; n++) {
      const d = new Date(NOW)
      d.setUTCDate(d.getUTCDate() - n)
      const [y, m, day] = d.toISOString().slice(0, 10).split("-")
      expected.push(
        `https://wikimedia.org/api/rest_v1/metrics/pageviews/top/en.wikipedia/all-access/${y}/${m}/${day}`,
      )
    }
    expect(urls).toEqual(expected)
    for (const [, init] of fetchMock.mock.calls) {
      expect(init.headers["User-Agent"]).toBeTruthy()
    }
  })

  it("survives a failing day and a throwing day", async () => {
    let i = 0
    fetchMock.mockImplementation(async () => {
      i++
      if (i === 1) return { ok: false, status: 500 }
      if (i === 2) throw new Error("network down")
      return ok([{ article: "Good_Word", views: 3 }])
    })
    const res = await get()
    expect(res.status).toBe(200)
    expect(res.headers.get("Cache-Control")).toContain("s-maxage=21600")
    const body = await res.json()
    expect(body.words).toEqual(["Good Word"])
    expect(typeof body.updated).toBe("string")
  })

  // The 14 requests are issued synchronously in order: fail the first n.
  const failFirst = n => {
    let i = 0
    fetchMock.mockImplementation(async () => {
      i++
      if (i <= n) return { ok: false, status: 500 }
      return ok([{ article: "Good_Word", views: 3 }])
    })
  }

  it.each([
    [0, 14],
    [2, 12],
  ])("answers 200 and caches with %i failed days (%i loaded)", async n => {
    failFirst(n)
    const res = await get()
    expect(res.status).toBe(200)
    expect(res.headers.get("Cache-Control")).toContain("s-maxage=21600")
    expect((await res.json()).words).toEqual(["Good Word"])
  })

  it.each([
    [3, 11],
    [13, 1],
  ])("answers 503 no-store with %i failed days (%i loaded)", async n => {
    failFirst(n)
    const res = await get()
    expect(res.status).toBe(503)
    expect(res.headers.get("Cache-Control")).toBe("no-store")
    expect(await res.json()).toEqual({ message: "Trending data incomplete" })
  })

  it("counts a thrown request as a failed day", async () => {
    let i = 0
    fetchMock.mockImplementation(async () => {
      i++
      if (i <= 3) throw new Error("network down")
      return ok([{ article: "Good_Word", views: 3 }])
    })
    expect((await get()).status).toBe(503)
  })

  // A 200 answer with a real (empty) article list is a loaded day.
  it("counts a day with `articles: []` as loaded", async () => {
    for (let i = 0; i < 2; i++) fetchMock.mockResolvedValueOnce(ok([]))
    fetchMock.mockResolvedValue(ok([{ article: "Good_Word", views: 3 }]))
    const res = await get()
    expect(res.status).toBe(200)
    expect((await res.json()).words).toEqual(["Good Word"])
  })

  it("counts 12 days of good-or-empty articles as enough (200)", async () => {
    for (let i = 0; i < 6; i++) fetchMock.mockResolvedValueOnce(ok([]))
    for (let i = 0; i < 6; i++) {
      fetchMock.mockResolvedValueOnce(ok([{ article: "Good_Word", views: 3 }]))
    }
    for (let i = 0; i < 2; i++) {
      fetchMock.mockResolvedValueOnce({ ok: false, status: 500 })
    }
    const res = await get()
    expect(res.status).toBe(200)
    expect(res.headers.get("Cache-Control")).toContain("s-maxage=21600")
  })

  // A 200 answer without an article list (an error payload, `{ items: [] }`)
  // is a failed day, not an empty loaded one.
  const bad = body => ({ ok: true, json: async () => body })

  it("answers 502 no-store when all 14 days answer {}", async () => {
    fetchMock.mockResolvedValue(bad({}))
    const res = await get()
    expect(res.status).toBe(502)
    expect(res.headers.get("Cache-Control")).toBe("no-store")
    expect(await res.json()).toEqual({ message: "No trending data available" })
  })

  it("answers 503 when 3 days answer { items: [] } (11 loaded)", async () => {
    for (let i = 0; i < 3; i++) {
      fetchMock.mockResolvedValueOnce(bad({ items: [] }))
    }
    fetchMock.mockResolvedValue(ok([{ article: "Good_Word", views: 3 }]))
    const res = await get()
    expect(res.status).toBe(503)
    expect(res.headers.get("Cache-Control")).toBe("no-store")
    expect(await res.json()).toEqual({ message: "Trending data incomplete" })
  })

  it("answers 200 when 2 days answer {} (12 loaded)", async () => {
    for (let i = 0; i < 2; i++) fetchMock.mockResolvedValueOnce(bad({}))
    fetchMock.mockResolvedValue(ok([{ article: "Good_Word", views: 3 }]))
    const res = await get()
    expect(res.status).toBe(200)
    expect((await res.json()).words).toEqual(["Good Word"])
  })

  it.each([
    ["null body", null],
    ["articles is a string", { items: [{ articles: "oops" }] }],
    ["articles is an object", { items: [{ articles: {} }] }],
    ["articles is null", { items: [{ articles: null }] }],
  ])("treats %s as a failed day", async (_name, body) => {
    for (let i = 0; i < 3; i++) fetchMock.mockResolvedValueOnce(bad(body))
    fetchMock.mockResolvedValue(ok([{ article: "Good_Word", views: 3 }]))
    expect((await get()).status).toBe(503)
  })

  it("logs one line with the date, and no body, for a missing list", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    fetchMock.mockResolvedValueOnce(bad({ secret: "BODY-CONTENT" }))
    fetchMock.mockResolvedValue(ok([{ article: "Good_Word", views: 3 }]))
    await get()
    expect(errorSpy).toHaveBeenCalledTimes(1)
    expect(errorSpy.mock.calls[0]).toHaveLength(1)
    expect(errorSpy.mock.calls[0][0]).toContain("2026-12-04")
    expect(JSON.stringify(errorSpy.mock.calls)).not.toContain("BODY-CONTENT")
  })

  it("answers 502 (not 503) when all 14 days failed", async () => {
    failFirst(14)
    const res = await get()
    expect(res.status).toBe(502)
    expect(await res.json()).toEqual({ message: "No trending data available" })
  })

  it("answers 502 with no-store when there is no usable data", async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 500 })
    const res = await get()
    expect(res.status).toBe(502)
    expect(res.headers.get("Cache-Control")).toBe("no-store")
    expect(await res.json()).toEqual({ message: "No trending data available" })
  })

  it("answers 502 when every article is filtered out", async () => {
    fetchMock.mockResolvedValue(ok([{ article: "Main_Page", views: 5 }]))
    const res = await get()
    expect(res.status).toBe(502)
  })

  it("marks the 500 path no-store", async () => {
    // A failure outside fetchDay's own try/catch: malformed article entries.
    fetchMock.mockResolvedValue(ok([null]))
    const res = await get()
    expect(res.status).toBe(500)
    expect(res.headers.get("Cache-Control")).toBe("no-store")
  })

  it("answers a fixed 500 message and logs the real error", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    try {
      fetchMock.mockResolvedValue(ok([null]))
      const res = await get()
      const text = await res.text()
      expect(res.status).toBe(500)
      expect(JSON.parse(text)).toEqual({ message: "Internal server error" })
      expect(text).not.toContain("null")
      expect(text).not.toContain("Cannot read")
      expect(text).not.toContain("Cannot destructure")
      expect(errorSpy).toHaveBeenCalledWith(
        "Error building trending deck:",
        expect.any(TypeError),
      )
    } finally {
      errorSpy.mockRestore()
    }
  })
})

describe("handler time limits", () => {
  const NOW = new Date("2026-12-06T10:00:00Z")
  let fetchMock
  let controllers

  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
    fetchMock = vi.fn()
    vi.stubGlobal("fetch", fetchMock)
    vi.spyOn(console, "error").mockImplementation(() => {})
    // AbortSignal.timeout is not driven by fake timers: hand out signals the
    // test aborts itself, the way a real timeout would.
    controllers = []
    vi.spyOn(AbortSignal, "timeout").mockImplementation(ms => {
      const controller = new AbortController()
      controller.ms = ms
      controllers.push(controller)
      return controller.signal
    })
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  const timeOut = n => {
    for (const controller of controllers.slice(0, n)) {
      controller.abort(new DOMException("timed out", "TimeoutError"))
    }
  }
  // A reply that never comes: rejects only when its signal aborts.
  const hang = signal =>
    new Promise((_, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), {
        once: true,
      })
    })
  const good = {
    ok: true,
    json: async () => ({
      items: [{ articles: [{ article: "Good_Word", views: 3 }] }],
    }),
  }
  // The first n calls hang, the rest answer. The 14 calls are issued
  // synchronously in order, so signal i belongs to call i.
  const hangFirst = n => {
    let i = 0
    fetchMock.mockImplementation((url, init) =>
      i++ < n ? hang(init.signal) : Promise.resolve(good),
    )
  }
  const get = () =>
    handler(new Request("https://x.test/.netlify/functions/trending"))

  it("gives every day a 6 s signal", async () => {
    fetchMock.mockResolvedValue(good)
    await get()
    expect(controllers.map(c => c.ms)).toEqual(Array(14).fill(6000))
    expect(fetchMock.mock.calls).toHaveLength(14)
    for (const [, init] of fetchMock.mock.calls) {
      expect(init.signal).toBeInstanceOf(AbortSignal)
    }
  })

  it("answers 200 when one day never answers", async () => {
    hangFirst(1)
    const pending = get()
    timeOut(1)
    const res = await pending
    expect(res.status).toBe(200)
    expect(res.headers.get("Cache-Control")).toContain("s-maxage=21600")
    expect((await res.json()).words).toEqual(["Good Word"])
  })

  it("answers 200 when two days never answer (12 loaded)", async () => {
    hangFirst(2)
    const pending = get()
    timeOut(2)
    expect((await pending).status).toBe(200)
  })

  it("answers the existing 503 when three days never answer", async () => {
    hangFirst(3)
    const pending = get()
    timeOut(3)
    const res = await pending
    expect(res.status).toBe(503)
    expect(res.headers.get("Cache-Control")).toBe("no-store")
    expect(await res.json()).toEqual({ message: "Trending data incomplete" })
  })

  it("covers reading the body, not just the headers", async () => {
    let i = 0
    let reading = false
    fetchMock.mockImplementation((url, init) =>
      Promise.resolve(
        i++ === 0
          ? {
              ok: true,
              json: () => {
                reading = true
                return hang(init.signal)
              },
            }
          : good,
      ),
    )
    const pending = get()
    await vi.waitFor(() => expect(reading).toBe(true))
    timeOut(1)
    const res = await pending
    expect(res.status).toBe(200)
    expect((await res.json()).words).toEqual(["Good Word"])
  })
})
