import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const store = {
  get: vi.fn(),
  getWithMetadata: vi.fn(),
  setJSON: vi.fn(),
}

// The daily-backup store (name "progress-backups"); see progress-backups.js.
const backupStore = {
  get: vi.fn(),
  setJSON: vi.fn(),
  list: vi.fn(),
  delete: vi.fn(),
}

vi.mock("@netlify/blobs", () => ({
  getStore: vi.fn(({ name }) =>
    name === "progress-backups" ? backupStore : store,
  ),
}))

const { getStore } = await import("@netlify/blobs")
const handler = (await import("../game-progress.js")).default

const URL_BASE = "https://example.test/api/game-progress"
const KEY = "game-secret"

const savedEnv = {
  GAME_TRACKER_KEY: process.env.GAME_TRACKER_KEY,
  TRACKER_KEY: process.env.TRACKER_KEY,
}

function setKeys({ game, tracker } = {}) {
  if (game === undefined) delete process.env.GAME_TRACKER_KEY
  else process.env.GAME_TRACKER_KEY = game
  if (tracker === undefined) delete process.env.TRACKER_KEY
  else process.env.TRACKER_KEY = tracker
}

const request = (method, { game = "elden-ring", key, body } = {}) => {
  const url = game === null ? URL_BASE : `${URL_BASE}?game=${game}`
  const headers = {}
  if (key !== undefined) headers["x-tracker-key"] = key
  return new Request(url, {
    method,
    headers,
    body,
  })
}

// PUT with a valid key; body is JSON-encoded unless it is already a string.
const put = (body, opts = {}) =>
  handler(
    request("PUT", {
      key: KEY,
      ...opts,
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  )

// Run a valid PUT and return what was handed to setJSON.
async function saved(body) {
  const res = await put(body)
  expect(res.status).toBe(204)
  expect(store.setJSON).toHaveBeenCalledTimes(1)
  return store.setJSON.mock.calls[0][1]
}

beforeEach(() => {
  store.get.mockReset()
  store.getWithMetadata.mockReset()
  store.setJSON.mockReset()
  backupStore.get.mockReset()
  backupStore.setJSON.mockReset().mockResolvedValue({ modified: true })
  backupStore.list.mockReset().mockResolvedValue({ blobs: [], directories: [] })
  backupStore.delete.mockReset().mockResolvedValue(undefined)
  getStore.mockClear()
  setKeys({ game: KEY })
})

afterEach(() => {
  setKeys({ game: savedEnv.GAME_TRACKER_KEY, tracker: savedEnv.TRACKER_KEY })
})

describe("slug check", () => {
  it.each([
    ["no game", null],
    ["uppercase and underscore", "Bad_Slug"],
    ["41 characters", "a".repeat(41)],
  ])("answers 400 for %s on GET", async (_label, game) => {
    const res = await handler(request("GET", { game }))
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: "Bad game slug" })
    expect(store.get).not.toHaveBeenCalled()
  })

  it("accepts a 40-character slug", async () => {
    store.get.mockResolvedValue(null)
    const res = await handler(request("GET", { game: "a".repeat(40) }))
    expect(res.status).toBe(200)
  })

  it("answers OPTIONS 204 for a valid slug", async () => {
    const res = await handler(request("OPTIONS"))
    expect(res.status).toBe(204)
  })

  it("checks the slug before OPTIONS", async () => {
    const res = await handler(request("OPTIONS", { game: "Bad_Slug" }))
    expect(res.status).toBe(400)
  })

  it("checks the slug before the key on writes", async () => {
    const res = await handler(request("PUT", { game: "Bad_Slug", body: "{}" }))
    expect(res.status).toBe(400)
  })
})

describe("GET", () => {
  it("answers {} with no-store when nothing is stored, no key needed", async () => {
    setKeys()
    store.get.mockResolvedValue(null)
    const res = await handler(request("GET"))
    expect(res.status).toBe(200)
    expect(res.headers.get("Cache-Control")).toBe("no-store")
    expect(await res.json()).toEqual({})
    expect(store.get).toHaveBeenCalledWith("elden-ring", { type: "json" })
  })

  it("answers the stored value", async () => {
    const stored = { done: { a: true }, pin: "a" }
    store.get.mockResolvedValue(stored)
    const res = await handler(request("GET"))
    expect(res.status).toBe(200)
    expect(res.headers.get("Cache-Control")).toBe("no-store")
    expect(await res.json()).toEqual(stored)
  })

  it("reads the strongly consistent game-tracker store", async () => {
    store.get.mockResolvedValue(null)
    await handler(request("GET"))
    expect(getStore).toHaveBeenCalledWith({
      name: "game-tracker",
      consistency: "strong",
    })
  })
})

describe("methods", () => {
  it("answers 405 for DELETE", async () => {
    const res = await handler(request("DELETE", { key: KEY }))
    expect(res.status).toBe(405)
    expect(store.setJSON).not.toHaveBeenCalled()
  })
})

describe("write auth", () => {
  it("answers 503 when neither key is configured, store untouched", async () => {
    setKeys()
    const res = await put({}, { key: "anything" })
    expect(res.status).toBe(503)
    expect(await res.json()).toEqual({
      error: "GAME_TRACKER_KEY not configured",
    })
    expect(getStore).not.toHaveBeenCalled()
    expect(store.setJSON).not.toHaveBeenCalled()
  })

  it("answers 401 with no key header", async () => {
    const res = await handler(request("PUT", { body: "{}" }))
    expect(res.status).toBe(401)
    expect(getStore).not.toHaveBeenCalled()
    expect(store.setJSON).not.toHaveBeenCalled()
  })

  it("answers 401 with a wrong key", async () => {
    const res = await put({}, { key: "wrong" })
    expect(res.status).toBe(401)
    expect(getStore).not.toHaveBeenCalled()
    expect(store.setJSON).not.toHaveBeenCalled()
  })

  it("falls back to TRACKER_KEY when GAME_TRACKER_KEY is unset", async () => {
    setKeys({ tracker: "tracker-secret" })
    const res = await put({}, { key: "tracker-secret" })
    expect(res.status).toBe(204)
    expect(store.setJSON).toHaveBeenCalledTimes(1)
  })

  it("lets GAME_TRACKER_KEY win when both are set", async () => {
    setKeys({ game: KEY, tracker: "tracker-secret" })
    const res = await put({}, { key: "tracker-secret" })
    expect(res.status).toBe(401)
    expect(store.setJSON).not.toHaveBeenCalled()
    const ok = await put({}, { key: KEY })
    expect(ok.status).toBe(204)
  })
})

describe("write body", () => {
  it("answers 413 over 64 KiB", async () => {
    const res = await put("x".repeat(64 * 1024 + 1))
    expect(res.status).toBe(413)
    expect(store.setJSON).not.toHaveBeenCalled()
  })

  it("measures the limit in bytes, not characters", async () => {
    // 22000 three-byte characters = 66000 bytes, but only 22000 characters.
    const res = await put("€".repeat(22000))
    expect(res.status).toBe(413)
  })

  it("answers 400 for a body that is not JSON", async () => {
    const res = await put("not json")
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: "Bad request" })
    expect(store.setJSON).not.toHaveBeenCalled()
  })

  describe("when the body stream fails", () => {
    // A client that drops mid-upload makes req.text() reject.
    const failingRequest = (method, opts) => {
      const r = request(method, { body: "{}", ...opts })
      Object.defineProperty(r, "text", {
        value: () => Promise.reject(new Error("stream")),
      })
      return r
    }

    it.each(["PUT", "POST"])(
      "answers a JSON 400 on %s and stores nothing",
      async method => {
        const res = await handler(failingRequest(method, { key: KEY }))
        expect(res.status).toBe(400)
        expect(res.headers.get("Content-Type")).toBe("application/json")
        expect(await res.json()).toEqual({ error: "Bad request" })
        expect(store.setJSON).not.toHaveBeenCalled()
      },
    )

    it("still answers 401 for a wrong key (auth first)", async () => {
      const res = await handler(failingRequest("PUT", { key: "wrong" }))
      expect(res.status).toBe(401)
      expect(store.setJSON).not.toHaveBeenCalled()
    })

    it("still answers 503 when no key is configured (auth first)", async () => {
      setKeys()
      const res = await handler(failingRequest("PUT", { key: KEY }))
      expect(res.status).toBe(503)
    })
  })

  it("accepts POST like PUT and saves under the slug", async () => {
    const res = await handler(
      request("POST", { key: KEY, game: "hollow-knight", body: "{}" }),
    )
    expect(res.status).toBe(204)
    expect(store.setJSON).toHaveBeenCalledTimes(1)
    expect(store.setJSON.mock.calls[0][0]).toBe("hollow-knight")
  })
})

describe("sanitising", () => {
  it("keeps exactly the known top-level fields and drops the rest", async () => {
    const out = await saved({
      done: { a: true },
      admin: true,
      extra: "nope",
    })
    expect(Object.keys(out).sort()).toEqual(
      ["closed", "custom", "done", "notes", "pin", "stats", "updatedAt"].sort(),
    )
    expect(out).toEqual({
      stats: {},
      done: { a: true },
      notes: {},
      pin: null,
      custom: {},
      closed: {},
      updatedAt: expect.any(String),
    })
  })

  it("saves an empty state for an empty object", async () => {
    expect(await saved({})).toEqual({
      stats: {},
      done: {},
      notes: {},
      pin: null,
      custom: {},
      closed: {},
      updatedAt: expect.any(String),
    })
  })

  it("drops bad done ids and falsy values; truthy become true", async () => {
    const out = await saved({
      done: {
        ok: 1,
        str: "yes",
        "a b": true,
        ["x".repeat(65)]: true,
        no: false,
        zero: 0,
        empty: "",
        nul: null,
      },
    })
    expect(out.done).toEqual({ ok: true, str: true })
  })

  it("cuts a 21-character stats value to 16 characters", async () => {
    const out = await saved({
      stats: { hp: "123456789012345678901", lvl: 42, "bad key": "1" },
    })
    expect(out.stats).toEqual({ hp: "1234567890123456", lvl: "42" })
  })

  it("keeps non-empty string notes, cuts at 2000, drops the rest", async () => {
    const out = await saved({
      notes: {
        empty: "",
        number: 5,
        long: "n".repeat(2001),
        ok: "hello",
        "bad id": "x",
      },
    })
    expect(out.notes).toEqual({ long: "n".repeat(2000), ok: "hello" })
  })

  it("stores a note, stat and custom name exactly at their limits whole", async () => {
    const out = await saved({
      stats: { hp: "1".repeat(16) },
      notes: { n: "n".repeat(2000) },
      custom: {
        r1: [{ id: "c1", kind: "item", name: "q".repeat(200) }],
      },
    })
    expect(out.stats.hp).toBe("1".repeat(16))
    expect(out.notes.n).toBe("n".repeat(2000))
    expect(out.custom.r1[0].name).toBe("q".repeat(200))
  })

  it("stores exactly 100 custom entries in a region whole", async () => {
    const entries = Array.from({ length: 100 }, (_, i) => ({
      id: `e${i}`,
      kind: "item",
      name: `Entry ${i}`,
    }))
    const out = await saved({ custom: { r1: entries } })
    expect(out.custom.r1).toHaveLength(100)
    expect(out.custom.r1.at(-1).id).toBe("e99")
  })

  it("keeps a string pin", async () => {
    expect((await saved({ pin: "boss-1" })).pin).toBe("boss-1")
  })

  it("saves a null pin for a non-string pin", async () => {
    expect((await saved({ pin: 5 })).pin).toBe(null)
  })

  it("cleans custom entries", async () => {
    const out = await saved({
      custom: {
        r1: [
          { id: "good", kind: "boss", name: "Margit" },
          { id: "bad-kind", kind: "weapon", name: "x" },
          { id: "no-name", kind: "item", name: "" },
          { id: "long", kind: "quest", name: "q".repeat(201) },
          { id: "bad id", kind: "area", name: "x" },
          { id: 7, kind: "area", name: "x" },
          { id: "extra", kind: "item", name: "Rune", hp: 9 },
          null,
          "str",
        ],
        onlybad: [{ id: "x", kind: "nope", name: "x" }],
        notalist: { id: "x" },
        "bad region": [{ id: "x", kind: "item", name: "x" }],
      },
    })
    expect(out.custom).toEqual({
      r1: [
        { id: "good", kind: "boss", name: "Margit" },
        { id: "long", kind: "quest", name: "q".repeat(200) },
        { id: "extra", kind: "item", name: "Rune" },
      ],
    })
    expect(out.custom).not.toHaveProperty("onlybad")
  })

  it("reads at most 100 custom entries per region", async () => {
    const entries = Array.from({ length: 101 }, (_, i) => ({
      id: `e${i}`,
      kind: "item",
      name: `Entry ${i}`,
    }))
    const out = await saved({ custom: { r1: entries } })
    expect(out.custom.r1).toHaveLength(100)
    expect(out.custom.r1.at(-1).id).toBe("e99")
  })

  it("keeps truthy closed regions as true and drops falsy and bad ids", async () => {
    const out = await saved({
      closed: { a: 1, b: false, c: "yes", "bad id": true },
    })
    expect(out.closed).toEqual({ a: true, c: true })
  })
})

describe("updatedAt stamp", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(new Date("2026-12-13T10:20:30.456Z"))
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it("stamps the server time as an ISO string on PUT", async () => {
    const out = await saved({ done: { a: true } })
    expect(out.updatedAt).toBe("2026-12-13T10:20:30.456Z")
    expect(new Date(out.updatedAt).toISOString()).toBe(out.updatedAt)
  })

  it("stamps on POST too, and on an empty body object", async () => {
    const res = await handler(request("POST", { key: KEY, body: "{}" }))
    expect(res.status).toBe(204)
    expect(store.setJSON.mock.calls[0][1].updatedAt).toBe(
      "2026-12-13T10:20:30.456Z",
    )
  })

  it("moves the stamp forward on each save", async () => {
    await put({})
    vi.setSystemTime(new Date("2026-12-14T00:00:00.000Z"))
    await put({})
    expect(store.setJSON.mock.calls[0][1].updatedAt).toBe(
      "2026-12-13T10:20:30.456Z",
    )
    expect(store.setJSON.mock.calls[1][1].updatedAt).toBe(
      "2026-12-14T00:00:00.000Z",
    )
  })

  it.each([
    ["a past time", "2001-01-01T00:00:00.000Z"],
    ["a future time", "2099-01-01T00:00:00.000Z"],
    ["garbage", "not a date"],
    ["a number", 12345],
  ])("ignores a client-sent updatedAt that is %s", async (_label, sent) => {
    const out = await saved({ done: { a: true }, updatedAt: sent })
    expect(out.updatedAt).toBe("2026-12-13T10:20:30.456Z")
  })

  it.each([
    ["no key", { key: undefined }, 401],
    ["a wrong key", { key: "nope" }, 401],
    ["an oversized body", { body: " ".repeat(64 * 1024 + 1) }, 413],
    ["a body that is not JSON", { body: "{oops" }, 400],
  ])(
    "stores nothing when the write is refused: %s",
    async (_l, opts, status) => {
      const res = await handler(
        request("PUT", { key: KEY, body: "{}", ...opts }),
      )
      expect(res.status).toBe(status)
      expect(store.setJSON).not.toHaveBeenCalled()
    },
  )

  it("stores nothing with 503 when no key is configured", async () => {
    setKeys({})
    const res = await put({})
    expect(res.status).toBe(503)
    expect(store.setJSON).not.toHaveBeenCalled()
  })

  it("returns a stored updatedAt unchanged on GET", async () => {
    const record = {
      stats: {},
      done: { a: true },
      notes: {},
      pin: null,
      custom: {},
      closed: {},
      updatedAt: "2026-12-01T08:00:00.000Z",
    }
    store.get.mockResolvedValue(record)
    const res = await handler(request("GET"))
    expect(await res.json()).toEqual(record)
  })

  it("returns an old record without updatedAt as stored", async () => {
    store.get.mockResolvedValue({ done: { a: true } })
    const res = await handler(request("GET"))
    expect(await res.json()).toEqual({ done: { a: true } })
  })
})

describe("rejects bad shapes", () => {
  it.each([
    ["null", "null"],
    ["an array", "[]"],
    ["a string", '"x"'],
    ["a number", "5"],
    ["a boolean", "true"],
  ])("answers 400 when the body is %s", async (_label, raw) => {
    const res = await put(raw)
    expect(res.status).toBe(400)
    expect(store.setJSON).not.toHaveBeenCalled()
  })

  it("drops a pin that is not an item id", async () => {
    const out = await saved({ pin: "has spaces and ".padEnd(70, "x") })
    expect(out.pin).toBe(null)
  })

  it.each([
    ["an object", {}],
    ["null", null],
    ["an array", []],
    ["a boolean", true],
  ])("drops a stats value that is %s", async (_label, value) => {
    const out = await saved({ stats: { hp: value, ok: "5" } })
    expect(out.stats).toEqual({ ok: "5" })
  })
})

describe("store failures", () => {
  let errorSpy
  beforeEach(() => {
    errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
  })
  afterEach(() => {
    errorSpy.mockRestore()
  })

  it("answers a JSON 500 when store.get rejects on GET", async () => {
    store.get.mockRejectedValue(new Error("blobs secret detail"))
    const res = await handler(request("GET"))
    expect(res.status).toBe(500)
    expect(res.headers.get("Content-Type")).toBe("application/json")
    expect(res.headers.get("Cache-Control")).toBeNull()
    const text = await res.text()
    expect(JSON.parse(text)).toEqual({ error: "Failed to load progress" })
    expect(text).not.toContain("blobs secret detail")
    expect(errorSpy).toHaveBeenCalledWith(
      "Error in game-progress function:",
      expect.any(Error),
    )
  })

  it("answers a JSON 500 when getStore throws on GET", async () => {
    getStore.mockImplementationOnce(() => {
      throw new Error("no blobs context")
    })
    const res = await handler(request("GET"))
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: "Failed to load progress" })
  })

  it.each(["PUT", "POST"])(
    "answers a JSON 500 when store.setJSON rejects on %s",
    async method => {
      store.setJSON.mockRejectedValue(new Error("blobs secret detail"))
      const res = await handler(
        request(method, { key: KEY, body: JSON.stringify({ done: { a: 1 } }) }),
      )
      expect(res.status).toBe(500)
      expect(res.headers.get("Content-Type")).toBe("application/json")
      const text = await res.text()
      expect(JSON.parse(text)).toEqual({ error: "Failed to save progress" })
      expect(text).not.toContain("blobs secret detail")
      expect(errorSpy).toHaveBeenCalledWith(
        "Error in game-progress function:",
        expect.any(Error),
      )
    },
  )

  it("answers a JSON 500 when getStore throws on a write", async () => {
    getStore.mockImplementationOnce(() => {
      throw new Error("no blobs context")
    })
    const res = await put({})
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: "Failed to save progress" })
  })

  it("still answers 401 before touching a failing store", async () => {
    store.setJSON.mockRejectedValue(new Error("boom"))
    const res = await handler(request("PUT", { key: "wrong", body: "{}" }))
    expect(res.status).toBe(401)
    expect(errorSpy).not.toHaveBeenCalled()
  })
})

describe("daily backup", () => {
  let errorSpy
  const OLD = { done: { a: true }, notes: { a: "old" }, updatedAt: "then" }
  beforeEach(() => {
    errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
  })
  afterEach(() => {
    errorSpy.mockRestore()
  })

  it("hands the old record to the backup store and the new one to the main store", async () => {
    store.get.mockResolvedValue(OLD)
    const res = await put({ done: { b: true } })
    expect(res.status).toBe(204)
    expect(store.get).toHaveBeenCalledWith("elden-ring", { type: "json" })
    expect(getStore).toHaveBeenCalledWith({
      name: "progress-backups",
      consistency: "strong",
    })
    expect(backupStore.setJSON).toHaveBeenCalledTimes(1)
    const [key, record, options] = backupStore.setJSON.mock.calls[0]
    expect(key).toMatch(/^game\/elden-ring\/\d{4}-\d{2}-\d{2}$/)
    expect(record).toEqual(OLD)
    expect(options).toEqual({ onlyIfNew: true })
    expect(store.setJSON).toHaveBeenCalledTimes(1)
    expect(store.setJSON.mock.calls[0][0]).toBe("elden-ring")
    expect(store.setJSON.mock.calls[0][1].done).toEqual({ b: true })
  })

  it("makes the backup before the main write", async () => {
    store.get.mockResolvedValue(OLD)
    const order = []
    backupStore.setJSON.mockImplementation(async () => {
      order.push("backup")
      return { modified: false }
    })
    store.setJSON.mockImplementation(async () => {
      order.push("save")
    })
    await put({})
    expect(order).toEqual(["backup", "save"])
  })

  it("backs up nothing when no record is stored yet", async () => {
    store.get.mockResolvedValue(null)
    const res = await put({ done: { b: true } })
    expect(res.status).toBe(204)
    expect(backupStore.setJSON).not.toHaveBeenCalled()
    expect(store.setJSON).toHaveBeenCalledTimes(1)
  })

  it.each(["PUT", "POST"])("backs up on %s", async method => {
    store.get.mockResolvedValue(OLD)
    const res = await handler(
      request(method, { key: KEY, body: JSON.stringify({}) }),
    )
    expect(res.status).toBe(204)
    expect(backupStore.setJSON).toHaveBeenCalledTimes(1)
  })

  it("still answers 204 when the backup store rejects", async () => {
    store.get.mockResolvedValue(OLD)
    backupStore.setJSON.mockRejectedValue(new Error("backup down"))
    const res = await put({ done: { b: true } })
    expect(res.status).toBe(204)
    expect(store.setJSON).toHaveBeenCalledTimes(1)
  })

  it("still answers 204 when opening the backup store throws", async () => {
    store.get.mockResolvedValue(OLD)
    getStore.mockImplementation(({ name }) => {
      if (name === "progress-backups") throw new Error("no blobs context")
      return store
    })
    try {
      const res = await put({ done: { b: true } })
      expect(res.status).toBe(204)
      expect(store.setJSON).toHaveBeenCalledTimes(1)
    } finally {
      getStore.mockImplementation(({ name }) =>
        name === "progress-backups" ? backupStore : store,
      )
    }
  })

  it("still answers 204 and saves when the pre-save read rejects", async () => {
    store.get.mockRejectedValue(new Error("read failed"))
    const res = await put({ done: { b: true } })
    expect(res.status).toBe(204)
    expect(backupStore.setJSON).not.toHaveBeenCalled()
    expect(store.setJSON).toHaveBeenCalledTimes(1)
    expect(errorSpy).toHaveBeenCalled()
  })

  it.each([
    ["400 for bad JSON", () => put("not json"), 400],
    ["400 for an array body", () => put([1]), 400],
    ["401 for a wrong key", () => put({}, { key: "wrong" }), 401],
    ["401 for no key", () => put({}, { key: undefined }), 401],
    ["413 for a big body", () => put({ pad: "x".repeat(65 * 1024) }), 413],
  ])("makes no backup and no read on %s", async (_label, run, status) => {
    store.get.mockResolvedValue(OLD)
    const res = await run()
    expect(res.status).toBe(status)
    expect(store.get).not.toHaveBeenCalled()
    expect(backupStore.setJSON).not.toHaveBeenCalled()
    expect(store.setJSON).not.toHaveBeenCalled()
  })
})

describe("list and restore backups", () => {
  const A = { done: { a: true }, notes: { a: "current" }, updatedAt: "now" }
  const B = {
    done: { b: true, "bad id!": true },
    notes: { b: "old note" },
    pin: "b",
    extra: "junk",
    updatedAt: "2026-01-01T00:00:00.000Z",
  }
  const NOW = new Date("2026-12-24T15:30:00.123Z")
  const NAME = "2026-12-01"
  const BEFORE = `2026-12-24-before-restore-${NOW.getTime()}`
  const baseUrl = `${URL_BASE}?game=elden-ring`

  // `key: undefined` sends no key; leaving `key` out sends the right one.
  const call = (method, qs, opts = {}) => {
    const key = "key" in opts ? opts.key : KEY
    return handler(
      new Request(`${baseUrl}&${qs}`, {
        method,
        headers: key === undefined ? {} : { "x-tracker-key": key },
        body: opts.body,
      }),
    )
  }
  const list = opts => call("GET", "backups=1", opts)
  const read = (name, opts) =>
    call("GET", `backup=${encodeURIComponent(name)}`, opts)
  const restore = (name, opts) =>
    call("POST", `restore=${encodeURIComponent(name)}`, opts)

  const expectNoStoreCalls = () => {
    expect(getStore).not.toHaveBeenCalled()
    for (const fn of [store.get, store.setJSON]) {
      expect(fn).not.toHaveBeenCalled()
    }
    for (const fn of Object.values(backupStore)) {
      expect(fn).not.toHaveBeenCalled()
    }
  }

  let errorSpy
  beforeEach(() => {
    errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(NOW)
  })
  afterEach(() => {
    vi.useRealTimers()
    errorSpy.mockRestore()
  })

  describe("list", () => {
    it("answers the names newest first, with before-restore copies in place", async () => {
      backupStore.list.mockResolvedValue({
        blobs: [
          { key: "game/elden-ring/2026-12-01", etag: "e" },
          { key: "game/elden-ring/2026-12-03", etag: "e" },
          { key: "game/elden-ring/2026-12-03-before-restore-1700000000000" },
          { key: "game/elden-ring/2026-12-02", etag: "e" },
          { key: "game/elden-ring/notes.txt", etag: "e" },
        ],
        directories: [],
      })
      const res = await list()
      expect(res.status).toBe(200)
      expect(res.headers.get("Content-Type")).toBe("application/json")
      expect(await res.json()).toEqual({
        backups: [
          "2026-12-03-before-restore-1700000000000",
          "2026-12-03",
          "2026-12-02",
          "2026-12-01",
        ],
      })
      expect(backupStore.list).toHaveBeenCalledWith({
        prefix: "game/elden-ring/",
      })
      expect(store.get).not.toHaveBeenCalled()
    })

    it("answers an empty list when there are no copies", async () => {
      const res = await list()
      expect(res.status).toBe(200)
      expect(await res.json()).toEqual({ backups: [] })
    })

    it("answers 500 when the backup store fails", async () => {
      backupStore.list.mockRejectedValue(new Error("down"))
      const res = await list()
      expect(res.status).toBe(500)
      expect(await res.json()).toEqual({ error: "Failed to load backups" })
    })
  })

  describe("read one", () => {
    it("answers 200 with that copy", async () => {
      backupStore.get.mockResolvedValue(B)
      const res = await read(NAME)
      expect(res.status).toBe(200)
      expect(await res.json()).toEqual(B)
      expect(backupStore.get).toHaveBeenCalledWith(`game/elden-ring/${NAME}`, {
        type: "json",
      })
    })

    it("reads a before-restore copy", async () => {
      backupStore.get.mockResolvedValue(A)
      const res = await read(BEFORE)
      expect(res.status).toBe(200)
      expect(backupStore.get).toHaveBeenCalledWith(
        `game/elden-ring/${BEFORE}`,
        { type: "json" },
      )
    })

    it("answers 404 when there is no such copy", async () => {
      backupStore.get.mockResolvedValue(null)
      const res = await read(NAME)
      expect(res.status).toBe(404)
      expect(await res.json()).toEqual({ error: "No such backup" })
    })

    it("answers 500 when the backup store fails", async () => {
      backupStore.get.mockRejectedValue(new Error("down"))
      const res = await read(NAME)
      expect(res.status).toBe(500)
      expect(await res.json()).toEqual({ error: "Failed to load backups" })
    })
  })

  describe("bad names", () => {
    const BAD = [
      "../x",
      "2026-1-5",
      "",
      "2026-12-01-before-restore-",
      "2026-12-01-before-restore-abc",
      "2026-12-01/../2026-12-02",
      "2026-12-01\n",
      "game/elden-ring/2026-12-01",
    ]
    it.each(BAD)("read %j answers 400 and reads nothing", async name => {
      const res = await read(name)
      expect(res.status).toBe(400)
      expect(await res.json()).toEqual({ error: "Bad backup name" })
      expectNoStoreCalls()
    })
    it.each(BAD)("restore %j answers 400 and touches nothing", async name => {
      const res = await restore(name)
      expect(res.status).toBe(400)
      expect(await res.json()).toEqual({ error: "Bad backup name" })
      expectNoStoreCalls()
    })
  })

  describe("auth", () => {
    const requests = [
      ["list", opts => list(opts)],
      ["read", opts => read(NAME, opts)],
      ["restore", opts => restore(NAME, opts)],
    ]
    describe.each(requests)("%s", (_label, run) => {
      it("answers 401 with no key", async () => {
        const res = await run({ key: undefined })
        expect(res.status).toBe(401)
        expect(await res.json()).toEqual({ error: "Unauthorized" })
        expectNoStoreCalls()
      })
      it("answers 401 with a wrong key", async () => {
        const res = await run({ key: "wrong" })
        expect(res.status).toBe(401)
        expectNoStoreCalls()
      })
      it("answers 503 when no key is configured", async () => {
        setKeys({})
        const res = await run({ key: KEY })
        expect(res.status).toBe(503)
        expect(await res.json()).toEqual({
          error: "GAME_TRACKER_KEY not configured",
        })
        expectNoStoreCalls()
      })
      it("accepts TRACKER_KEY when GAME_TRACKER_KEY is unset", async () => {
        setKeys({ tracker: "fallback" })
        backupStore.get.mockResolvedValue(B)
        store.get.mockResolvedValue(A)
        const res = await run({ key: "fallback" })
        expect(res.status).toBe(200)
      })
    })

    it("a plain GET ?game= stays public", async () => {
      store.get.mockResolvedValue(A)
      const res = await handler(new Request(baseUrl, { method: "GET" }))
      expect(res.status).toBe(200)
      expect(await res.json()).toEqual(A)
    })

    it("a GET with restore= is still the plain public read", async () => {
      store.get.mockResolvedValue(A)
      const res = await handler(
        new Request(`${baseUrl}&restore=${NAME}`, { method: "GET" }),
      )
      expect(res.status).toBe(200)
      expect(await res.json()).toEqual(A)
      expect(store.setJSON).not.toHaveBeenCalled()
      expect(backupStore.setJSON).not.toHaveBeenCalled()
    })
  })

  describe("restore", () => {
    it("copies the current record away, then saves the sanitized copy", async () => {
      backupStore.get.mockResolvedValue(B)
      store.get.mockResolvedValue(A)
      const order = []
      backupStore.setJSON.mockImplementation(async () => {
        order.push("before-restore")
        return { modified: true }
      })
      store.setJSON.mockImplementation(async () => {
        order.push("record")
      })

      const res = await restore(NAME)
      expect(res.status).toBe(200)
      expect(await res.json()).toEqual({ restored: NAME })
      expect(order).toEqual(["before-restore", "record"])

      expect(backupStore.get).toHaveBeenCalledWith(`game/elden-ring/${NAME}`, {
        type: "json",
      })
      expect(store.get).toHaveBeenCalledWith("elden-ring", { type: "json" })
      expect(backupStore.setJSON).toHaveBeenCalledTimes(1)
      expect(backupStore.setJSON).toHaveBeenCalledWith(
        `game/elden-ring/${BEFORE}`,
        A,
        { onlyIfNew: true },
      )
      expect(store.setJSON).toHaveBeenCalledTimes(1)
      expect(store.setJSON).toHaveBeenCalledWith("elden-ring", {
        stats: {},
        done: { b: true },
        notes: { b: "old note" },
        pin: "b",
        custom: {},
        closed: {},
        updatedAt: NOW.toISOString(),
      })
    })

    it("answers 404 and writes nothing when the copy is missing", async () => {
      backupStore.get.mockResolvedValue(null)
      store.get.mockResolvedValue(A)
      const res = await restore(NAME)
      expect(res.status).toBe(404)
      expect(await res.json()).toEqual({ error: "No such backup" })
      expect(backupStore.setJSON).not.toHaveBeenCalled()
      expect(store.setJSON).not.toHaveBeenCalled()
    })

    it("answers 500 and writes nothing when reading the copy fails", async () => {
      backupStore.get.mockRejectedValue(new Error("down"))
      const res = await restore(NAME)
      expect(res.status).toBe(500)
      expect(await res.json()).toEqual({ error: "Failed to restore" })
      expect(backupStore.setJSON).not.toHaveBeenCalled()
      expect(store.setJSON).not.toHaveBeenCalled()
    })

    it.each([
      ["a string", "oops"],
      ["an array", [1]],
      ["a number", 7],
    ])(
      "refuses a copy that is %s, so it cannot blank the record",
      async (_label, copy) => {
        backupStore.get.mockResolvedValue(copy)
        store.get.mockResolvedValue(A)
        const res = await restore(NAME)
        expect(res.status).toBe(500)
        expect(await res.json()).toEqual({ error: "Failed to restore" })
        expect(backupStore.setJSON).not.toHaveBeenCalled()
        expect(store.setJSON).not.toHaveBeenCalled()
      },
    )

    it("a rejecting before-restore write gives 500 and leaves the record alone", async () => {
      backupStore.get.mockResolvedValue(B)
      store.get.mockResolvedValue(A)
      backupStore.setJSON.mockRejectedValue(new Error("backup down"))
      const res = await restore(NAME)
      expect(res.status).toBe(500)
      expect(await res.json()).toEqual({ error: "Failed to restore" })
      expect(store.setJSON).not.toHaveBeenCalled()
    })

    it("a failed read of the current record gives 500 and writes nothing", async () => {
      backupStore.get.mockResolvedValue(B)
      store.get.mockRejectedValue(new Error("read failed"))
      const res = await restore(NAME)
      expect(res.status).toBe(500)
      expect(await res.json()).toEqual({ error: "Failed to restore" })
      expect(backupStore.setJSON).not.toHaveBeenCalled()
      expect(store.setJSON).not.toHaveBeenCalled()
    })

    it("answers 500 when the final save fails", async () => {
      backupStore.get.mockResolvedValue(B)
      store.get.mockResolvedValue(A)
      store.setJSON.mockRejectedValue(new Error("write failed"))
      const res = await restore(NAME)
      expect(res.status).toBe(500)
      expect(await res.json()).toEqual({ error: "Failed to restore" })
    })

    it("skips the before-restore copy when nothing is stored now", async () => {
      backupStore.get.mockResolvedValue(B)
      store.get.mockResolvedValue(null)
      const res = await restore(NAME)
      expect(res.status).toBe(200)
      expect(backupStore.setJSON).not.toHaveBeenCalled()
      expect(store.setJSON).toHaveBeenCalledTimes(1)
    })

    it("adds 1 ms and tries again when the name is taken", async () => {
      backupStore.get.mockResolvedValue(B)
      store.get.mockResolvedValue(A)
      backupStore.setJSON
        .mockResolvedValueOnce({ modified: false })
        .mockResolvedValueOnce({ modified: false })
        .mockResolvedValueOnce({ modified: true })
      const res = await restore(NAME)
      expect(res.status).toBe(200)
      expect(backupStore.setJSON.mock.calls.map(c => c[0])).toEqual([
        `game/elden-ring/2026-12-24-before-restore-${NOW.getTime()}`,
        `game/elden-ring/2026-12-24-before-restore-${NOW.getTime() + 1}`,
        `game/elden-ring/2026-12-24-before-restore-${NOW.getTime() + 2}`,
      ])
      expect(store.setJSON).toHaveBeenCalledTimes(1)
    })

    it("gives up with 500 if the name stays taken", async () => {
      backupStore.get.mockResolvedValue(B)
      store.get.mockResolvedValue(A)
      backupStore.setJSON.mockResolvedValue({ modified: false })
      const res = await restore(NAME)
      expect(res.status).toBe(500)
      expect(await res.json()).toEqual({ error: "Failed to restore" })
      expect(store.setJSON).not.toHaveBeenCalled()
    })

    it("does not read the request body", async () => {
      backupStore.get.mockResolvedValue(B)
      store.get.mockResolvedValue(A)
      const req = new Request(`${baseUrl}&restore=${NAME}`, {
        method: "POST",
        headers: { "x-tracker-key": KEY },
        body: "not json at all",
      })
      const res = await handler(req)
      expect(res.status).toBe(200)
      expect(req.bodyUsed).toBe(false)
    })

    it("does not also take the daily backup of the record", async () => {
      backupStore.get.mockResolvedValue(B)
      store.get.mockResolvedValue(A)
      await restore(NAME)
      // One write to the backup store: the before-restore copy, nothing else.
      expect(backupStore.setJSON).toHaveBeenCalledTimes(1)
      expect(backupStore.list).not.toHaveBeenCalled()
    })

    it("restoring twice, then the before-restore copy, brings the first record back", async () => {
      const main = new Map([["elden-ring", A]])
      const backups = new Map([[`game/elden-ring/${NAME}`, B]])
      store.get.mockImplementation(async key => main.get(key) ?? null)
      store.setJSON.mockImplementation(async (key, value) => {
        main.set(key, JSON.parse(JSON.stringify(value)))
      })
      backupStore.get.mockImplementation(async key => backups.get(key) ?? null)
      backupStore.setJSON.mockImplementation(async (key, value, options) => {
        if (options?.onlyIfNew && backups.has(key)) return { modified: false }
        backups.set(key, JSON.parse(JSON.stringify(value)))
        return { modified: true }
      })

      // Same millisecond twice: the second must not overwrite the first copy.
      expect((await restore(NAME)).status).toBe(200)
      expect((await restore(NAME)).status).toBe(200)
      expect(main.get("elden-ring").done).toEqual({ b: true })

      const first = `${NOW.getTime()}`
      expect(
        backups.get(`game/elden-ring/2026-12-24-before-restore-${first}`),
      ).toEqual(A)
      expect(
        backups.get(
          `game/elden-ring/2026-12-24-before-restore-${NOW.getTime() + 1}`,
        ).done,
      ).toEqual({ b: true })

      vi.setSystemTime(new Date(NOW.getTime() + 5000))
      const res = await restore(`2026-12-24-before-restore-${first}`)
      expect(res.status).toBe(200)
      const back = main.get("elden-ring")
      expect(back.done).toEqual(A.done)
      expect(back.notes).toEqual(A.notes)
      expect(back.updatedAt).toBe(new Date(NOW.getTime() + 5000).toISOString())
    })
  })
})

describe("X-Base-Updated-At (refuse a save based on an old copy)", () => {
  const STAMP = "2026-12-20T09:00:00.000Z"
  const NOW = new Date("2026-12-24T15:30:00.123Z")
  const STORED = { done: { a: true }, notes: { a: "n" }, updatedAt: STAMP }

  let errorSpy
  beforeEach(() => {
    errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(NOW)
  })
  afterEach(() => {
    vi.useRealTimers()
    errorSpy.mockRestore()
  })

  const withBase = (base, { method = "PUT", key = KEY, body = "{}" } = {}) => {
    const headers = {}
    if (key !== undefined) headers["x-tracker-key"] = key
    if (base !== undefined) headers["x-base-updated-at"] = base
    return handler(
      new Request(`${URL_BASE}?game=elden-ring`, { method, headers, body }),
    )
  }
  const stored = (data, etag = "etag-1") =>
    store.getWithMetadata.mockResolvedValueOnce({ data, etag, metadata: {} })
  const nothingStored = () => store.getWithMetadata.mockResolvedValueOnce(null)

  const expectNoWrites = () => {
    expect(store.setJSON).not.toHaveBeenCalled()
    expect(backupStore.setJSON).not.toHaveBeenCalled()
  }

  it.each(["PUT", "POST"])(
    "a matching header saves on %s and answers 200 with the new stamp",
    async method => {
      stored(STORED)
      const res = await withBase(STAMP, {
        method,
        body: JSON.stringify({ done: { b: true } }),
      })
      expect(res.status).toBe(200)
      expect(res.headers.get("Cache-Control")).toBe("no-store")
      expect(res.headers.get("Content-Type")).toBe("application/json")
      const answer = await res.json()
      expect(answer).toEqual({ updatedAt: NOW.toISOString() })
      expect(store.setJSON).toHaveBeenCalledTimes(1)
      const [key, record, options] = store.setJSON.mock.calls[0]
      expect(key).toBe("elden-ring")
      expect(record.updatedAt).toBe(answer.updatedAt)
      expect(record.done).toEqual({ b: true })
      expect(options).toEqual({ onlyIfMatch: "etag-1" })
      expect(store.getWithMetadata).toHaveBeenCalledWith("elden-ring", {
        type: "json",
      })
    },
  )

  it("backs up the record it read, without a second read, before saving", async () => {
    stored(STORED)
    const order = []
    backupStore.setJSON.mockImplementation(async () => {
      order.push("backup")
      return { modified: true }
    })
    store.setJSON.mockImplementation(async () => {
      order.push("save")
      return { etag: "e2", modified: true }
    })
    const res = await withBase(STAMP)
    expect(res.status).toBe(200)
    expect(order).toEqual(["backup", "save"])
    expect(backupStore.setJSON.mock.calls[0][1]).toEqual(STORED)
    expect(store.get).not.toHaveBeenCalled()
    expect(store.getWithMetadata).toHaveBeenCalledTimes(1)
  })

  it("still saves when the backup store rejects", async () => {
    stored(STORED)
    backupStore.setJSON.mockRejectedValue(new Error("backup down"))
    const res = await withBase(STAMP)
    expect(res.status).toBe(200)
    expect(store.setJSON).toHaveBeenCalledTimes(1)
  })

  it("an old header answers 409 with the current record and writes nowhere", async () => {
    stored(STORED)
    const res = await withBase("2026-12-01T00:00:00.000Z")
    expect(res.status).toBe(409)
    expect(res.headers.get("Cache-Control")).toBe("no-store")
    expect(await res.json()).toEqual({
      error: "Progress changed on another device",
      current: STORED,
    })
    expectNoWrites()
  })

  it.each(["PUT", "POST"])("an old header answers 409 on %s", async method => {
    stored(STORED)
    const res = await withBase("2026-12-01T00:00:00.000Z", { method })
    expect(res.status).toBe(409)
    expectNoWrites()
  })

  it("an empty header counts as a stale version: 409, nothing written", async () => {
    stored(STORED)
    const res = await withBase("")
    expect(res.status).toBe(409)
    expectNoWrites()
  })

  it("`none` with nothing stored saves with onlyIfNew", async () => {
    nothingStored()
    const res = await withBase("none")
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ updatedAt: NOW.toISOString() })
    expect(store.setJSON).toHaveBeenCalledTimes(1)
    expect(store.setJSON.mock.calls[0][2]).toEqual({ onlyIfNew: true })
    expect(backupStore.setJSON).not.toHaveBeenCalled()
  })

  it("a real stamp with nothing stored is 409 with {}", async () => {
    nothingStored()
    const res = await withBase(STAMP)
    expect(res.status).toBe(409)
    expect((await res.json()).current).toEqual({})
    expectNoWrites()
  })

  it("`none` with an unstamped record saves, backing it up", async () => {
    const old = { done: { a: true } }
    stored(old)
    const res = await withBase("none")
    expect(res.status).toBe(200)
    expect(store.setJSON.mock.calls[0][2]).toEqual({ onlyIfMatch: "etag-1" })
    expect(backupStore.setJSON.mock.calls[0][1]).toEqual(old)
  })

  it("`none` with a stamped record is 409", async () => {
    stored(STORED)
    const res = await withBase("none")
    expect(res.status).toBe(409)
    expect((await res.json()).current).toEqual(STORED)
    expectNoWrites()
  })

  it("a stored record without an etag is saved without a condition", async () => {
    store.getWithMetadata.mockResolvedValueOnce({ data: STORED })
    const res = await withBase(STAMP)
    expect(res.status).toBe(200)
    expect(store.setJSON.mock.calls[0][2]).toBeUndefined()
  })

  it("{ modified: false } reads again and answers 409 with the new record", async () => {
    const theirs = { done: { z: true }, updatedAt: "2026-12-24T15:29:59.000Z" }
    stored(STORED)
    store.getWithMetadata.mockResolvedValueOnce({ data: theirs, etag: "e9" })
    store.setJSON.mockResolvedValue({ modified: false })
    const res = await withBase(STAMP)
    expect(res.status).toBe(409)
    expect(res.headers.get("Cache-Control")).toBe("no-store")
    expect(await res.json()).toEqual({
      error: "Progress changed on another device",
      current: theirs,
    })
    expect(store.getWithMetadata).toHaveBeenCalledTimes(2)
    expect(store.setJSON).toHaveBeenCalledTimes(1)
  })

  it("{ modified: false } on a first save answers 409 with {} if the re-read is empty", async () => {
    nothingStored()
    nothingStored()
    store.setJSON.mockResolvedValue({ modified: false })
    const res = await withBase("none")
    expect(res.status).toBe(409)
    expect((await res.json()).current).toEqual({})
  })

  it("a wrong key with the header is 401 and reads nothing", async () => {
    const res = await withBase(STAMP, { key: "wrong" })
    expect(res.status).toBe(401)
    expect(getStore).not.toHaveBeenCalled()
    expect(store.getWithMetadata).not.toHaveBeenCalled()
    expect(store.get).not.toHaveBeenCalled()
    expectNoWrites()
  })

  it("a bad body with the header is 400 and reads nothing", async () => {
    const res = await withBase(STAMP, { body: "not json" })
    expect(res.status).toBe(400)
    expect(store.getWithMetadata).not.toHaveBeenCalled()
    expectNoWrites()
  })

  it("a rejecting read is the 500 answer and writes nothing", async () => {
    store.getWithMetadata.mockRejectedValue(new Error("blobs secret detail"))
    const res = await withBase(STAMP)
    expect(res.status).toBe(500)
    const text = await res.text()
    expect(JSON.parse(text)).toEqual({ error: "Failed to save progress" })
    expect(text).not.toContain("blobs secret detail")
    expectNoWrites()
  })

  it("a rejecting write is the 500 answer", async () => {
    stored(STORED)
    store.setJSON.mockRejectedValue(new Error("write failed"))
    const res = await withBase(STAMP)
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: "Failed to save progress" })
  })

  it("a rejecting re-read after { modified: false } is the 500 answer", async () => {
    stored(STORED)
    store.setJSON.mockResolvedValue({ modified: false })
    store.getWithMetadata.mockRejectedValueOnce(new Error("read failed"))
    const res = await withBase(STAMP)
    expect(res.status).toBe(500)
  })

  it("without the header it is the unconditional 204 and never uses getWithMetadata", async () => {
    store.get.mockResolvedValue(STORED)
    const res = await withBase(undefined)
    expect(res.status).toBe(204)
    expect(store.getWithMetadata).not.toHaveBeenCalled()
    expect(store.setJSON).toHaveBeenCalledTimes(1)
    expect(store.setJSON.mock.calls[0]).toHaveLength(2)
  })
})
