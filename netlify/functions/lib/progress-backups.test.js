import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

// Map-backed fake of the parts of a Blobs store the backups use. Answers have
// the shapes the package's local server gives:
//   setJSON -> { etag, modified: true } | { modified: false } (onlyIfNew hit)
//   list    -> { blobs: [{ key, etag }], directories: [] }
function makeFakeStore() {
  const data = new Map()
  const store = {
    data,
    setJSON: vi.fn(async (key, value, options = {}) => {
      if (options.onlyIfNew && data.has(key)) return { modified: false }
      data.set(key, JSON.parse(JSON.stringify(value)))
      return { etag: `etag-${data.size}`, modified: true }
    }),
    list: vi.fn(async ({ prefix = "" } = {}) => ({
      blobs: [...data.keys()]
        .filter(key => key.startsWith(prefix))
        .map(key => ({ key, etag: "etag" })),
      directories: [],
    })),
    delete: vi.fn(async key => {
      data.delete(key)
    }),
  }
  return store
}

let backupStore
vi.mock("@netlify/blobs", () => ({
  getStore: vi.fn(() => backupStore),
}))

const { getStore } = await import("@netlify/blobs")
const { backupPrefix, backupBeforeSave, readStoredForBackup } =
  await import("./progress-backups.js")

const day = n => new Date(Date.UTC(2026, 0, n, 12, 0, 0))
const dateKey = n => `2026-01-${String(n).padStart(2, "0")}`

let errorSpy
beforeEach(() => {
  backupStore = makeFakeStore()
  getStore.mockClear()
  errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
})
afterEach(() => {
  errorSpy.mockRestore()
})

describe("backupPrefix", () => {
  it("is <kind>/<key>/", () => {
    expect(backupPrefix("game", "elden-ring")).toBe("game/elden-ring/")
    expect(backupPrefix("lang", "spanish")).toBe("lang/spanish/")
  })
})

describe("backupBeforeSave", () => {
  it("opens its own strongly consistent store", async () => {
    await backupBeforeSave({
      kind: "game",
      key: "elden-ring",
      record: { done: {} },
      now: day(5),
    })
    expect(getStore).toHaveBeenCalledWith({
      name: "progress-backups",
      consistency: "strong",
    })
  })

  it("copies the old record on the first save of a UTC day", async () => {
    const record = { done: { a: true }, updatedAt: "x" }
    await backupBeforeSave({
      kind: "game",
      key: "elden-ring",
      record,
      now: day(5),
    })
    expect(backupStore.setJSON).toHaveBeenCalledWith(
      "game/elden-ring/2026-01-05",
      record,
      { onlyIfNew: true },
    )
    expect(backupStore.data.get("game/elden-ring/2026-01-05")).toEqual(record)
  })

  it("uses the UTC date, not the local one", async () => {
    await backupBeforeSave({
      kind: "lang",
      key: "spanish",
      record: { checked: {} },
      now: new Date("2026-03-09T23:59:59.999Z"),
    })
    expect([...backupStore.data.keys()]).toEqual(["lang/spanish/2026-03-09"])
    await backupBeforeSave({
      kind: "lang",
      key: "spanish",
      record: { checked: { a: 1 } },
      now: new Date("2026-03-10T00:00:00.000Z"),
    })
    expect([...backupStore.data.keys()]).toEqual([
      "lang/spanish/2026-03-09",
      "lang/spanish/2026-03-10",
    ])
  })

  it("leaves the day's copy alone on a second save the same day", async () => {
    const first = { done: { a: true } }
    const second = { done: {} }
    await backupBeforeSave({
      kind: "game",
      key: "g",
      record: first,
      now: day(5),
    })
    await backupBeforeSave({
      kind: "game",
      key: "g",
      record: second,
      now: day(5),
    })
    expect(backupStore.data.get("game/g/2026-01-05")).toEqual(first)
    expect(backupStore.data.size).toBe(1)
  })

  it("adds a new key the next day", async () => {
    await backupBeforeSave({
      kind: "game",
      key: "g",
      record: { n: 1 },
      now: day(5),
    })
    await backupBeforeSave({
      kind: "game",
      key: "g",
      record: { n: 2 },
      now: day(6),
    })
    expect(backupStore.data.get("game/g/2026-01-05")).toEqual({ n: 1 })
    expect(backupStore.data.get("game/g/2026-01-06")).toEqual({ n: 2 })
  })

  it("keeps the newest 30 after 31 days", async () => {
    for (let n = 1; n <= 31; n++) {
      await backupBeforeSave({
        kind: "game",
        key: "g",
        record: { n },
        now: day(n),
      })
    }
    const keys = [...backupStore.data.keys()].sort()
    expect(keys).toHaveLength(30)
    expect(keys[0]).toBe(`game/g/${dateKey(2)}`)
    expect(keys[29]).toBe(`game/g/${dateKey(31)}`)
  })

  it("does not prune when the day's copy already existed", async () => {
    for (let n = 1; n <= 30; n++) {
      backupStore.data.set(`game/g/${dateKey(n)}`, { n })
    }
    backupStore.data.set("game/g/2025-12-01", { old: true })
    await backupBeforeSave({
      kind: "game",
      key: "g",
      record: { x: 1 },
      now: day(5),
    })
    expect(backupStore.list).not.toHaveBeenCalled()
    expect(backupStore.delete).not.toHaveBeenCalled()
    expect(backupStore.data.size).toBe(31)
  })

  it("never touches another game whose slug starts the same way", async () => {
    for (let n = 1; n <= 31; n++) {
      backupStore.data.set(`game/elden-ring-2/${dateKey(n)}`, { n })
    }
    for (let n = 1; n <= 31; n++) {
      await backupBeforeSave({
        kind: "game",
        key: "elden-ring",
        record: { n },
        now: day(n),
      })
    }
    const keys = [...backupStore.data.keys()]
    expect(keys.filter(k => k.startsWith("game/elden-ring-2/"))).toHaveLength(
      31,
    )
    expect(keys.filter(k => k.startsWith("game/elden-ring/"))).toHaveLength(30)
  })

  it("prunes before-restore copies with the dated ones, oldest first", async () => {
    backupStore.data.set("game/g/2026-01-01-before-restore-1000", { old: 1 })
    backupStore.data.set("game/g/2026-01-01", { old: 2 })
    backupStore.data.set("game/g/2026-01-31-before-restore-9", { keep: true })
    for (let n = 2; n <= 30; n++) {
      backupStore.data.set(`game/g/${dateKey(n)}`, { n })
    }
    // 32 names now; this save adds a 33rd, so the oldest three go.
    await backupBeforeSave({
      kind: "game",
      key: "g",
      record: { x: 1 },
      now: day(31),
    })
    const keys = [...backupStore.data.keys()].sort()
    expect(keys).toHaveLength(30)
    expect(keys).not.toContain("game/g/2026-01-01")
    expect(keys).not.toContain("game/g/2026-01-01-before-restore-1000")
    expect(keys).not.toContain("game/g/2026-01-02")
    expect(keys).toContain("game/g/2026-01-31-before-restore-9")
  })

  it("does not delete a key under the prefix that is not a date", async () => {
    backupStore.data.set("game/g/README", { keep: true })
    backupStore.data.set("game/g/2026-01-01.bak", { keep: true })
    backupStore.data.set("game/g/nested/2026-01-01", { keep: true })
    for (let n = 1; n <= 31; n++) {
      await backupBeforeSave({
        kind: "game",
        key: "g",
        record: { n },
        now: day(n),
      })
    }
    expect(backupStore.data.has("game/g/README")).toBe(true)
    expect(backupStore.data.has("game/g/2026-01-01.bak")).toBe(true)
    expect(backupStore.data.has("game/g/nested/2026-01-01")).toBe(true)
    const dated = [...backupStore.data.keys()].filter(k =>
      /^game\/g\/\d{4}-\d{2}-\d{2}$/.test(k),
    )
    expect(dated).toHaveLength(30)
  })

  it.each([null, undefined])(
    "writes nothing when nothing is stored (%s)",
    async record => {
      await backupBeforeSave({ kind: "game", key: "g", record, now: day(5) })
      expect(getStore).not.toHaveBeenCalled()
      expect(backupStore.setJSON).not.toHaveBeenCalled()
    },
  )

  describe("failures", () => {
    it("does not throw when getStore throws, and logs without the record", async () => {
      getStore.mockImplementationOnce(() => {
        throw new Error("no blobs context")
      })
      await expect(
        backupBeforeSave({
          kind: "game",
          key: "g",
          record: { notes: { a: "private words" } },
          now: day(5),
        }),
      ).resolves.toBeUndefined()
      expect(errorSpy).toHaveBeenCalledWith(
        "Progress backup failed:",
        expect.any(Error),
      )
      expect(JSON.stringify(errorSpy.mock.calls)).not.toContain("private words")
    })

    it("does not throw when setJSON rejects", async () => {
      backupStore.setJSON.mockRejectedValue(new Error("boom"))
      await expect(
        backupBeforeSave({
          kind: "game",
          key: "g",
          record: { a: 1 },
          now: day(5),
        }),
      ).resolves.toBeUndefined()
      expect(errorSpy).toHaveBeenCalledWith(
        "Progress backup failed:",
        expect.any(Error),
      )
      expect(backupStore.list).not.toHaveBeenCalled()
    })

    it("does not throw when list rejects", async () => {
      backupStore.list.mockRejectedValue(new Error("boom"))
      await expect(
        backupBeforeSave({
          kind: "game",
          key: "g",
          record: { a: 1 },
          now: day(5),
        }),
      ).resolves.toBeUndefined()
      expect(errorSpy).toHaveBeenCalledWith(
        "Progress backup failed:",
        expect.any(Error),
      )
      expect(backupStore.data.get("game/g/2026-01-05")).toEqual({ a: 1 })
    })

    it("does not throw when delete rejects, and still tries the rest", async () => {
      for (let n = 1; n <= 30; n++) {
        backupStore.data.set(`game/g/${dateKey(n)}`, { n })
      }
      backupStore.data.set("game/g/2025-11-01", { n: 0 })
      backupStore.data.set("game/g/2025-12-01", { n: 0 })
      backupStore.delete.mockImplementation(async key => {
        if (key === "game/g/2025-11-01") throw new Error("boom")
        backupStore.data.delete(key)
      })
      await expect(
        backupBeforeSave({
          kind: "game",
          key: "g",
          record: { a: 1 },
          now: new Date("2026-02-01T00:00:00Z"),
        }),
      ).resolves.toBeUndefined()
      expect(errorSpy).toHaveBeenCalledWith(
        "Progress backup failed:",
        expect.any(Error),
      )
      expect(backupStore.data.has("game/g/2025-12-01")).toBe(false)
    })

    it("does not throw on an invalid date", async () => {
      await expect(
        backupBeforeSave({
          kind: "game",
          key: "g",
          record: { a: 1 },
          now: new Date("nope"),
        }),
      ).resolves.toBeUndefined()
      expect(errorSpy).toHaveBeenCalled()
      expect(backupStore.setJSON).not.toHaveBeenCalled()
    })
  })
})

describe("a hung Blobs call", () => {
  let errorSpy
  beforeEach(() => {
    vi.useFakeTimers()
    errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
  })
  afterEach(() => {
    vi.useRealTimers()
    errorSpy.mockRestore()
  })

  it("backupBeforeSave gives up after 2 seconds without throwing", async () => {
    backupStore = makeFakeStore()
    backupStore.setJSON.mockImplementation(() => new Promise(() => {}))
    let done = false
    const run = backupBeforeSave({
      kind: "game",
      key: "g",
      record: { a: 1 },
      now: day(5),
    }).then(() => {
      done = true
    })
    await vi.advanceTimersByTimeAsync(1900)
    expect(done).toBe(false)
    await vi.advanceTimersByTimeAsync(200)
    await run
    expect(done).toBe(true)
    expect(errorSpy).toHaveBeenCalledWith(
      "Progress backup failed:",
      expect.any(Error),
    )
  })

  it("readStoredForBackup gives up after 2 seconds and answers undefined", async () => {
    const store = { get: vi.fn(() => new Promise(() => {})) }
    const run = readStoredForBackup(store, "g")
    await vi.advanceTimersByTimeAsync(2100)
    await expect(run).resolves.toBeUndefined()
    expect(errorSpy).toHaveBeenCalledWith(
      "Progress pre-save read failed:",
      expect.any(Error),
    )
  })

  it("backupBeforeSave leaves no timer behind after a normal run", async () => {
    backupStore = makeFakeStore()
    await backupBeforeSave({
      kind: "game",
      key: "g",
      record: { a: 1 },
      now: day(5),
    })
    expect(backupStore.data.size).toBe(1)
    expect(vi.getTimerCount()).toBe(0)
  })

  it("readStoredForBackup returns the record and leaves no timer behind", async () => {
    const store = { get: vi.fn(async () => ({ a: 1 })) }
    await expect(readStoredForBackup(store, "g")).resolves.toEqual({ a: 1 })
    expect(vi.getTimerCount()).toBe(0)
  })
})
