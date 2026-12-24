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
