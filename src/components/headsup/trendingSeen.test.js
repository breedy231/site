import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  clearSeenWords,
  loadSeenWords,
  recordSeenWords,
} from "./trendingSeen.js"

const KEY = "headsupTrendingSeen"
const NOW = new Date("2026-12-20T12:00:00Z").getTime()
const DAY = 24 * 60 * 60 * 1000

function makeStorage(initial) {
  const map = new Map(initial ? Object.entries(initial) : [])
  return {
    map,
    getItem: vi.fn(key => (map.has(key) ? map.get(key) : null)),
    setItem: vi.fn((key, value) => {
      map.set(key, String(value))
    }),
    removeItem: vi.fn(key => {
      map.delete(key)
    }),
  }
}

let storage

function stubStorage(initial) {
  storage = makeStorage(initial)
  vi.stubGlobal("localStorage", storage)
}

function stored() {
  return JSON.parse(storage.map.get(KEY))
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date("2026-12-20T12:00:00Z"))
  stubStorage()
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe("loadSeenWords", () => {
  it("returns {} when nothing is stored", () => {
    expect(loadSeenWords()).toEqual({})
  })

  it("reads from the headsupTrendingSeen key", () => {
    loadSeenWords()
    expect(storage.getItem).toHaveBeenCalledWith(KEY)
  })

  it.each([
    ["invalid JSON", "{not json"],
    ["JSON null", "null"],
    ["a JSON string", '"x"'],
    ["a JSON number", "5"],
  ])("returns {} for %s", (_label, raw) => {
    stubStorage({ [KEY]: raw })
    expect(loadSeenWords()).toEqual({})
  })

  it("returns {} when getItem throws", () => {
    storage.getItem.mockImplementation(() => {
      throw new Error("denied")
    })
    expect(loadSeenWords()).toEqual({})
  })

  it("keeps entries 29 days old and drops entries 31 days old", () => {
    stubStorage({
      [KEY]: JSON.stringify({ young: NOW - 29 * DAY, old: NOW - 31 * DAY }),
    })
    expect(loadSeenWords()).toEqual({ young: NOW - 29 * DAY })
  })

  it("drops entries exactly 30 days old", () => {
    stubStorage({ [KEY]: JSON.stringify({ edge: NOW - 30 * DAY }) })
    expect(loadSeenWords()).toEqual({})
  })

  it("drops a fresh-looking timestamp that is a numeric string", () => {
    stubStorage({ [KEY]: JSON.stringify({ d: String(NOW - DAY) }) })
    expect(loadSeenWords()).toEqual({})
  })

  it("drops non-number timestamps", () => {
    stubStorage({
      [KEY]: JSON.stringify({ a: "yesterday", b: null, c: NOW - DAY }),
    })
    expect(loadSeenWords()).toEqual({ c: NOW - DAY })
  })
})

describe("recordSeenWords", () => {
  it("writes each word with the current time", () => {
    recordSeenWords(["alpha", "beta"])
    expect(stored()).toEqual({ alpha: NOW, beta: NOW })
  })

  it("keeps still-fresh earlier words and drops stale ones", () => {
    stubStorage({
      [KEY]: JSON.stringify({ earlier: NOW - 5 * DAY, stale: NOW - 40 * DAY }),
    })
    recordSeenWords(["alpha"])
    expect(stored()).toEqual({ earlier: NOW - 5 * DAY, alpha: NOW })
  })

  it("refreshes the timestamp of a word seen before", () => {
    stubStorage({ [KEY]: JSON.stringify({ alpha: NOW - 5 * DAY }) })
    recordSeenWords(["alpha"])
    expect(stored()).toEqual({ alpha: NOW })
  })

  it("skips falsy and empty-string words", () => {
    recordSeenWords(["", null, undefined, 0, "ok"])
    expect(stored()).toEqual({ ok: NOW })
  })

  it.each([
    ["an empty array", []],
    ["undefined", undefined],
  ])("writes nothing for %s", (_label, words) => {
    recordSeenWords(words)
    expect(storage.setItem).not.toHaveBeenCalled()
  })

  it("does not throw when setItem throws", () => {
    storage.setItem.mockImplementation(() => {
      throw new Error("quota")
    })
    expect(() => recordSeenWords(["alpha"])).not.toThrow()
  })
})

describe("clearSeenWords", () => {
  it("removes the key", () => {
    stubStorage({ [KEY]: JSON.stringify({ alpha: NOW }) })
    clearSeenWords()
    expect(storage.removeItem).toHaveBeenCalledWith(KEY)
    expect(storage.map.has(KEY)).toBe(false)
  })

  it("does not throw when removeItem throws", () => {
    storage.removeItem.mockImplementation(() => {
      throw new Error("denied")
    })
    expect(() => clearSeenWords()).not.toThrow()
  })
})
