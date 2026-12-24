import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const store = {
  get: vi.fn(),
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

vi.mock("./auth-cookie.js", () => ({
  isAuthed: vi.fn(() => true),
}))

const { getStore } = await import("@netlify/blobs")
const { isAuthed } = await import("./auth-cookie.js")
const handler = (await import("../progress.js")).default

function req(url, { method = "GET", body } = {}) {
  return new Request(url, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  })
}

beforeEach(() => {
  store.get.mockReset()
  store.setJSON.mockReset()
  backupStore.get.mockReset()
  backupStore.setJSON.mockReset().mockResolvedValue({ modified: true })
  backupStore.list.mockReset().mockResolvedValue({ blobs: [], directories: [] })
  backupStore.delete.mockReset().mockResolvedValue(undefined)
  isAuthed.mockReset().mockReturnValue(true)
})

describe("progress.js auth", () => {
  it("rejects unauthenticated requests", async () => {
    isAuthed.mockReturnValue(false)
    const res = await handler(req("https://x/api/progress"))
    expect(res.status).toBe(401)
  })
})

describe("progress.js plan selection", () => {
  it("defaults to the honeymoon key/start with no plan param", async () => {
    store.get.mockResolvedValue(null)
    const res = await handler(req("https://x/api/progress"))
    const body = await res.json()
    expect(getStore).toHaveBeenCalledWith({
      name: "lang-plan",
      consistency: "strong",
    })
    expect(store.get).toHaveBeenCalledWith("progress", { type: "json" })
    expect(body).toEqual({ checked: {}, start: "2026-06-08" })
  })

  it("uses the spanish key/start for plan=spanish", async () => {
    store.get.mockResolvedValue(null)
    const res = await handler(req("https://x/api/progress?plan=spanish"))
    const body = await res.json()
    expect(store.get).toHaveBeenCalledWith("spanish", { type: "json" })
    expect(body).toEqual({ checked: {}, start: "2026-11-02" })
  })

  it("rejects an unknown plan", async () => {
    const res = await handler(req("https://x/api/progress?plan=klingon"))
    expect(res.status).toBe(400)
  })

  it("returns stored data as-is when present", async () => {
    store.get.mockResolvedValue({
      checked: { "w1a-d0": 1 },
      start: "2026-11-09",
    })
    const res = await handler(req("https://x/api/progress?plan=spanish"))
    const body = await res.json()
    expect(body).toEqual({ checked: { "w1a-d0": 1 }, start: "2026-11-09" })
  })
})

describe("progress.js POST sanitize", () => {
  it("writes to the plan-specific key and strips unknown fields", async () => {
    const res = await handler(
      req("https://x/api/progress?plan=spanish", {
        method: "POST",
        body: {
          checked: { w1a0: 1, bogus: 0 },
          start: "2026-11-09",
          evil: "x",
        },
      }),
    )
    expect(res.status).toBe(204)
    expect(store.setJSON).toHaveBeenCalledWith("spanish", {
      checked: { w1a0: 1 },
      start: "2026-11-09",
    })
  })

  it("falls back to the plan default start when start is missing", async () => {
    await handler(
      req("https://x/api/progress", {
        method: "POST",
        body: { checked: {} },
      }),
    )
    expect(store.setJSON).toHaveBeenCalledWith("progress", {
      checked: {},
      start: "2026-06-08",
    })
  })

  it("400s on malformed JSON body", async () => {
    const malformed = new Request("https://x/api/progress", {
      method: "POST",
      body: "{not json",
    })
    const res = await handler(malformed)
    expect(res.status).toBe(400)
  })

  // Raw text on purpose: the req helper drops a falsy body such as null.
  it.each(["null", "[]", "5", '"x"', "true"])(
    "400s on valid JSON that is not an object (%s) and does not write",
    async raw => {
      const res = await handler(
        new Request("https://x/api/progress?plan=spanish", {
          method: "POST",
          body: raw,
        }),
      )
      expect(res.status).toBe(400)
      expect(await res.json()).toEqual({ error: "Bad request" })
      expect(store.setJSON).not.toHaveBeenCalled()
    },
  )

  it("still saves the plan default for an empty object", async () => {
    const res = await handler(
      req("https://x/api/progress?plan=spanish", {
        method: "POST",
        body: {},
      }),
    )
    expect(res.status).toBe(204)
    expect(store.setJSON).toHaveBeenCalledWith("spanish", {
      checked: {},
      start: "2026-11-02",
    })
  })
})

describe("progress.js POST start date validation", () => {
  const post = body =>
    handler(
      req("https://x/api/progress?plan=spanish", { method: "POST", body }),
    )

  it.each(["garbage", "2026-02-31", "2026-13-01", "2026-1-5", 5])(
    "saves the plan default start for a bad start (%j)",
    async start => {
      const res = await post({ checked: { a: 1 }, start })
      expect(res.status).toBe(204)
      expect(store.setJSON).toHaveBeenCalledWith("spanish", {
        checked: { a: 1 },
        start: "2026-11-02",
      })
    },
  )

  it.each(["2026-11-09", "2028-02-29"])(
    "keeps a real calendar date (%s)",
    async start => {
      await post({ checked: {}, start })
      expect(store.setJSON).toHaveBeenCalledWith("spanish", {
        checked: {},
        start,
      })
    },
  )

  it("refuses a leap day in a non-leap year", async () => {
    await post({ checked: {}, start: "2027-02-29" })
    expect(store.setJSON).toHaveBeenCalledWith("spanish", {
      checked: {},
      start: "2026-11-02",
    })
  })
})

describe("progress.js POST checked validation", () => {
  const post = body =>
    handler(
      req("https://x/api/progress?plan=spanish", { method: "POST", body }),
    )

  it("saves {} when checked is an array", async () => {
    const res = await post({ checked: ["a", "b"], start: "2026-11-09" })
    expect(res.status).toBe(204)
    expect(store.setJSON).toHaveBeenCalledWith("spanish", {
      checked: {},
      start: "2026-11-09",
    })
  })

  it.each([null, "abc", 5, true])(
    "saves {} when checked is not an object (%j)",
    async checked => {
      await post({ checked })
      expect(store.setJSON).toHaveBeenCalledWith("spanish", {
        checked: {},
        start: "2026-11-02",
      })
    },
  )

  it("keeps an object's keys whatever their name and drops falsy values", async () => {
    await post({
      checked: {
        "w1a-d0": 1,
        "weird key!": true,
        0: "yes",
        off: 0,
        no: false,
        none: null,
        empty: "",
      },
    })
    expect(store.setJSON).toHaveBeenCalledWith("spanish", {
      checked: { "w1a-d0": 1, "weird key!": 1, 0: 1 },
      start: "2026-11-02",
    })
  })
})

describe("progress.js method handling", () => {
  it("405s on unsupported methods", async () => {
    const res = await handler(
      req("https://x/api/progress", { method: "DELETE" }),
    )
    expect(res.status).toBe(405)
  })
})

describe("progress.js store failures", () => {
  let errorSpy
  beforeEach(() => {
    errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
  })
  afterEach(() => {
    errorSpy.mockRestore()
  })

  it("answers a JSON 500 when store.get rejects on GET", async () => {
    store.get.mockRejectedValue(new Error("blobs secret detail"))
    const res = await handler(req("https://x/api/progress"))
    expect(res.status).toBe(500)
    expect(res.headers.get("Content-Type")).toBe("application/json")
    const text = await res.text()
    expect(JSON.parse(text)).toEqual({ error: "Failed to load progress" })
    expect(text).not.toContain("blobs secret detail")
    expect(errorSpy).toHaveBeenCalledWith(
      "Error in progress function:",
      expect.any(Error),
    )
  })

  it("answers a JSON 500 when getStore throws on GET", async () => {
    getStore.mockImplementationOnce(() => {
      throw new Error("no blobs context")
    })
    const res = await handler(req("https://x/api/progress"))
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: "Failed to load progress" })
  })

  it("answers a JSON 500 when store.setJSON rejects on POST", async () => {
    store.setJSON.mockRejectedValue(new Error("blobs secret detail"))
    const res = await handler(
      req("https://x/api/progress", { method: "POST", body: { checked: {} } }),
    )
    expect(res.status).toBe(500)
    expect(res.headers.get("Content-Type")).toBe("application/json")
    const text = await res.text()
    expect(JSON.parse(text)).toEqual({ error: "Failed to save progress" })
    expect(text).not.toContain("blobs secret detail")
    expect(errorSpy).toHaveBeenCalledWith(
      "Error in progress function:",
      expect.any(Error),
    )
  })

  it("answers a JSON 500 when getStore throws on POST", async () => {
    getStore.mockImplementationOnce(() => {
      throw new Error("no blobs context")
    })
    const res = await handler(
      req("https://x/api/progress", { method: "POST", body: { checked: {} } }),
    )
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: "Failed to save progress" })
  })

  it("still answers 401 first when the store would fail", async () => {
    isAuthed.mockReturnValue(false)
    store.get.mockRejectedValue(new Error("boom"))
    const res = await handler(req("https://x/api/progress"))
    expect(res.status).toBe(401)
  })
})

describe("progress.js POST body size", () => {
  it("answers 413 over 64 KB and does not write", async () => {
    const res = await handler(
      new Request("https://x/api/progress", {
        method: "POST",
        body: JSON.stringify({ checked: {}, pad: "x".repeat(65 * 1024) }),
      }),
    )
    expect(res.status).toBe(413)
    expect(await res.json()).toEqual({ error: "Payload too large" })
    expect(store.setJSON).not.toHaveBeenCalled()
  })

  it("measures the limit in bytes, not characters", async () => {
    // 40,000 two-byte characters: 40 K characters, 80 KB.
    const res = await handler(
      new Request("https://x/api/progress", {
        method: "POST",
        body: JSON.stringify({ pad: "é".repeat(40000) }),
      }),
    )
    expect(res.status).toBe(413)
    expect(store.setJSON).not.toHaveBeenCalled()
  })

  it("still accepts a normal body with 204", async () => {
    const res = await handler(
      req("https://x/api/progress", {
        method: "POST",
        body: { checked: { a: 1 }, start: "2026-11-09" },
      }),
    )
    expect(res.status).toBe(204)
    expect(store.setJSON).toHaveBeenCalledTimes(1)
  })
})

describe("progress.js daily backup", () => {
  let errorSpy
  const OLD = { checked: { "w1a-d0": 1 }, start: "2026-11-02" }
  const post = (url, body) => handler(req(url, { method: "POST", body }))
  beforeEach(() => {
    errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
  })
  afterEach(() => {
    errorSpy.mockRestore()
  })

  it("hands the old record to the backup store and the new one to the main store", async () => {
    store.get.mockResolvedValue(OLD)
    const res = await post("https://x/api/progress?plan=spanish", {
      checked: { b: 1 },
    })
    expect(res.status).toBe(204)
    expect(store.get).toHaveBeenCalledWith("spanish", { type: "json" })
    expect(getStore).toHaveBeenCalledWith({
      name: "progress-backups",
      consistency: "strong",
    })
    expect(backupStore.setJSON).toHaveBeenCalledTimes(1)
    const [key, record, options] = backupStore.setJSON.mock.calls[0]
    expect(key).toMatch(/^lang\/spanish\/\d{4}-\d{2}-\d{2}$/)
    expect(record).toEqual(OLD)
    expect(options).toEqual({ onlyIfNew: true })
    expect(store.setJSON).toHaveBeenCalledWith("spanish", {
      checked: { b: 1 },
      start: "2026-11-02",
    })
  })

  it("uses the blob key progress for the default plan", async () => {
    store.get.mockResolvedValue(OLD)
    await post("https://x/api/progress", { checked: {} })
    expect(backupStore.setJSON.mock.calls[0][0]).toMatch(
      /^lang\/progress\/\d{4}-\d{2}-\d{2}$/,
    )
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
    await post("https://x/api/progress", { checked: {} })
    expect(order).toEqual(["backup", "save"])
  })

  it("backs up nothing when no record is stored yet", async () => {
    store.get.mockResolvedValue(null)
    const res = await post("https://x/api/progress", { checked: {} })
    expect(res.status).toBe(204)
    expect(backupStore.setJSON).not.toHaveBeenCalled()
    expect(store.setJSON).toHaveBeenCalledTimes(1)
  })

  it("still answers 204 when the backup store rejects", async () => {
    store.get.mockResolvedValue(OLD)
    backupStore.setJSON.mockRejectedValue(new Error("backup down"))
    const res = await post("https://x/api/progress", { checked: {} })
    expect(res.status).toBe(204)
    expect(store.setJSON).toHaveBeenCalledTimes(1)
  })

  it("still answers 204 and saves when the pre-save read rejects", async () => {
    store.get.mockRejectedValue(new Error("read failed"))
    const res = await post("https://x/api/progress", { checked: {} })
    expect(res.status).toBe(204)
    expect(backupStore.setJSON).not.toHaveBeenCalled()
    expect(store.setJSON).toHaveBeenCalledTimes(1)
    expect(errorSpy).toHaveBeenCalled()
  })

  it.each([
    [
      "400 for bad JSON",
      () =>
        handler(
          new Request("https://x/api/progress", {
            method: "POST",
            body: "not json",
          }),
        ),
      400,
    ],
    [
      "400 for an array body",
      () =>
        handler(
          new Request("https://x/api/progress", {
            method: "POST",
            body: "[1]",
          }),
        ),
      400,
    ],
    [
      "400 for an unknown plan",
      () => post("https://x/api/progress?plan=klingon", { checked: {} }),
      400,
    ],
    [
      "401 when not signed in",
      () => {
        isAuthed.mockReturnValue(false)
        return post("https://x/api/progress", { checked: {} })
      },
      401,
    ],
    [
      "413 for a big body",
      () =>
        handler(
          new Request("https://x/api/progress", {
            method: "POST",
            body: JSON.stringify({ pad: "x".repeat(65 * 1024) }),
          }),
        ),
      413,
    ],
  ])("makes no backup and no read on %s", async (_label, run, status) => {
    store.get.mockResolvedValue(OLD)
    const res = await run()
    expect(res.status).toBe(status)
    expect(store.get).not.toHaveBeenCalled()
    expect(backupStore.setJSON).not.toHaveBeenCalled()
    expect(store.setJSON).not.toHaveBeenCalled()
  })

  it("makes no backup on a GET", async () => {
    store.get.mockResolvedValue(OLD)
    await handler(req("https://x/api/progress"))
    expect(backupStore.setJSON).not.toHaveBeenCalled()
  })
})

describe("progress.js list and restore backups", () => {
  const A = { checked: { a: 1 }, start: "2026-11-02" }
  const B = {
    checked: { b: 1, c: 0 },
    start: "2026-11-09",
    extra: "junk",
  }
  const NOW = new Date("2026-12-24T15:30:00.123Z")
  const NAME = "2026-12-01"
  const BEFORE = `2026-12-24-before-restore-${NOW.getTime()}`
  const base = "https://x/api/progress?plan=spanish"

  const get = qs => handler(req(`${base}&${qs}`))
  const list = () => get("backups=1")
  const read = name => get(`backup=${encodeURIComponent(name)}`)
  const restore = (name, opts) =>
    handler(
      new Request(`${base}&restore=${encodeURIComponent(name)}`, {
        method: "POST",
        ...opts,
      }),
    )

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
    getStore.mockClear()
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
          { key: "lang/spanish/2026-12-01", etag: "e" },
          { key: "lang/spanish/2026-12-03", etag: "e" },
          { key: "lang/spanish/2026-12-03-before-restore-1700000000000" },
          { key: "lang/spanish/2026-12-02", etag: "e" },
          { key: "lang/spanish/readme", etag: "e" },
        ],
        directories: [],
      })
      const res = await list()
      expect(res.status).toBe(200)
      expect(await res.json()).toEqual({
        backups: [
          "2026-12-03-before-restore-1700000000000",
          "2026-12-03",
          "2026-12-02",
          "2026-12-01",
        ],
      })
      expect(backupStore.list).toHaveBeenCalledWith({
        prefix: "lang/spanish/",
      })
    })

    it("answers an empty list when there are no copies", async () => {
      const res = await list()
      expect(res.status).toBe(200)
      expect(await res.json()).toEqual({ backups: [] })
    })

    it("uses the blob key for the default plan", async () => {
      await handler(req("https://x/api/progress?backups=1"))
      expect(backupStore.list).toHaveBeenCalledWith({
        prefix: "lang/progress/",
      })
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
      expect(backupStore.get).toHaveBeenCalledWith(`lang/spanish/${NAME}`, {
        type: "json",
      })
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
    })
  })

  describe("bad names", () => {
    const BAD = [
      "../x",
      "2026-1-5",
      "",
      "2026-12-01-before-restore-",
      "2026-12-01-before-restore-abc",
      "2026-12-01\n",
      "lang/spanish/2026-12-01",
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
    it.each([
      ["list", () => list()],
      ["read", () => read(NAME)],
      ["restore", () => restore(NAME)],
    ])("%s needs the cookie", async (_label, run) => {
      isAuthed.mockReturnValue(false)
      const res = await run()
      expect(res.status).toBe(401)
      expectNoStoreCalls()
    })

    it("an unknown plan is still 400", async () => {
      const res = await handler(
        req("https://x/api/progress?plan=nope&backups=1"),
      )
      expect(res.status).toBe(400)
      expectNoStoreCalls()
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
      expect(backupStore.get).toHaveBeenCalledWith(`lang/spanish/${NAME}`, {
        type: "json",
      })
      expect(store.get).toHaveBeenCalledWith("spanish", { type: "json" })
      expect(backupStore.setJSON).toHaveBeenCalledWith(
        `lang/spanish/${BEFORE}`,
        A,
        { onlyIfNew: true },
      )
      expect(store.setJSON).toHaveBeenCalledWith("spanish", {
        checked: { b: 1 },
        start: "2026-11-09",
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

    it.each([
      ["a string", "oops"],
      ["an array", [1]],
    ])(
      "refuses a copy that is %s, so it cannot blank the record",
      async (_label, copy) => {
        backupStore.get.mockResolvedValue(copy)
        store.get.mockResolvedValue(A)
        const res = await restore(NAME)
        expect(res.status).toBe(500)
        expect(await res.json()).toEqual({ error: "Failed to restore" })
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
        .mockResolvedValueOnce({ modified: true })
      const res = await restore(NAME)
      expect(res.status).toBe(200)
      expect(backupStore.setJSON.mock.calls.map(c => c[0])).toEqual([
        `lang/spanish/2026-12-24-before-restore-${NOW.getTime()}`,
        `lang/spanish/2026-12-24-before-restore-${NOW.getTime() + 1}`,
      ])
    })

    it("does not read the request body", async () => {
      backupStore.get.mockResolvedValue(B)
      store.get.mockResolvedValue(A)
      const request = new Request(`${base}&restore=${NAME}`, {
        method: "POST",
        body: "not json at all",
      })
      const res = await handler(request)
      expect(res.status).toBe(200)
      expect(request.bodyUsed).toBe(false)
    })

    it("restoring twice, then the before-restore copy, brings the first record back", async () => {
      const main = new Map([["spanish", A]])
      const backups = new Map([[`lang/spanish/${NAME}`, B]])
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

      expect((await restore(NAME)).status).toBe(200)
      expect((await restore(NAME)).status).toBe(200)
      expect(main.get("spanish").checked).toEqual({ b: 1 })

      const res = await restore(`2026-12-24-before-restore-${NOW.getTime()}`)
      expect(res.status).toBe(200)
      expect(main.get("spanish")).toEqual({
        checked: { a: 1 },
        start: "2026-11-02",
      })
    })
  })

  it("a plain GET and a plain POST are unchanged by the new parameters", async () => {
    store.get.mockResolvedValue(A)
    const res = await handler(req(base))
    expect(await res.json()).toEqual(A)
    const post = await handler(
      req(base, { method: "POST", body: { checked: { z: 1 } } }),
    )
    expect(post.status).toBe(204)
  })
})
