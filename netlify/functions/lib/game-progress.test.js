import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const store = {
  get: vi.fn(),
  setJSON: vi.fn(),
}

// The daily-backup store (name "progress-backups"); see progress-backups.js.
const backupStore = {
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
  store.setJSON.mockReset()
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
