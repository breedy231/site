import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  TRACKER_KEY_HEADER,
  TRACKER_KEY_STORAGE,
  readTrackerKey,
  saveTrackerKey,
} from "./trackerKey.js"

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
  vi.stubGlobal("window", { localStorage: storage })
}

beforeEach(() => {
  stubStorage()
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("constants", () => {
  // Other pages (the static pages-per-day mini-app, the server) depend on
  // these exact strings.
  it("keeps the storage key and header name", () => {
    expect(TRACKER_KEY_STORAGE).toBe("tracker-key")
    expect(TRACKER_KEY_HEADER).toBe("X-Tracker-Key")
  })
})

describe("readTrackerKey", () => {
  it('returns "" when nothing is stored', () => {
    expect(readTrackerKey()).toBe("")
  })

  it('returns "" when getItem throws', () => {
    storage.getItem.mockImplementation(() => {
      throw new Error("denied")
    })
    expect(readTrackerKey()).toBe("")
  })

  it("returns the stored value", () => {
    stubStorage({ "tracker-key": "secret" })
    expect(readTrackerKey()).toBe("secret")
  })
})

describe("saveTrackerKey", () => {
  it("stores the trimmed value and returns it", () => {
    expect(saveTrackerKey("  abc  ")).toBe("abc")
    expect(storage.setItem).toHaveBeenCalledWith("tracker-key", "abc")
    expect(storage.map.get("tracker-key")).toBe("abc")
  })

  it.each([
    ["whitespace only", "   "],
    ["an empty string", ""],
    ["null", null],
    ["undefined", undefined],
  ])('removes the key and returns "" for %s', (_label, value) => {
    stubStorage({ "tracker-key": "old" })
    expect(saveTrackerKey(value)).toBe("")
    expect(storage.removeItem).toHaveBeenCalledWith("tracker-key")
    expect(storage.setItem).not.toHaveBeenCalled()
    expect(storage.map.has("tracker-key")).toBe(false)
  })

  it("still returns the trimmed value when setItem throws", () => {
    storage.setItem.mockImplementation(() => {
      throw new Error("quota")
    })
    expect(saveTrackerKey("  abc ")).toBe("abc")
  })

  it('still returns "" when removeItem throws', () => {
    storage.removeItem.mockImplementation(() => {
      throw new Error("denied")
    })
    expect(saveTrackerKey("  ")).toBe("")
  })
})
