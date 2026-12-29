import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  MAX_TITLE_LENGTH,
  createCustomDeck,
  deleteCustomDeck,
  importCustomDeck,
  loadCustomDecks,
  tryDeleteCustomDeck,
  uniqueDeckTitle,
} from "./customDecks.js"

const KEY = "headsupCustomDecks"

function makeStorage(initial) {
  const map = new Map(initial ? Object.entries(initial) : [])
  return {
    map,
    getItem: key => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => {
      map.set(key, String(value))
    },
    removeItem: key => {
      map.delete(key)
    },
  }
}

function deck(id, title, words = ["a", "b", "c", "d", "e"]) {
  return { id, title, emoji: "✏️", words, custom: true }
}

let storage

// Storage that reads what was there but refuses every write (full or blocked).
function stubReadOnlyStorage(initial) {
  const map = new Map(initial ? Object.entries(initial) : [])
  vi.stubGlobal("localStorage", {
    getItem: key => (map.has(key) ? map.get(key) : null),
    setItem() {
      throw new Error("quota")
    },
    removeItem() {},
  })
}

function stubStorage(initial) {
  storage = makeStorage(initial)
  vi.stubGlobal("localStorage", storage)
}

beforeEach(() => {
  stubStorage()
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe("loadCustomDecks", () => {
  it("returns [] when nothing is stored", () => {
    expect(loadCustomDecks()).toEqual([])
  })

  it.each([
    ["invalid JSON", "{not json"],
    ["an object", "{}"],
    ["a string", '"x"'],
  ])("returns [] for %s", (_label, raw) => {
    stubStorage({ [KEY]: raw })
    expect(loadCustomDecks()).toEqual([])
  })

  it("returns [] when localStorage.getItem throws", () => {
    vi.stubGlobal("localStorage", {
      getItem() {
        throw new Error("denied")
      },
      setItem() {},
    })
    expect(loadCustomDecks()).toEqual([])
  })

  it("returns [] when localStorage itself is unavailable", () => {
    vi.unstubAllGlobals()
    expect(loadCustomDecks()).toEqual([])
  })

  it("keeps only valid decks, in order, with fields untouched", () => {
    const first = deck("custom-1", "First")
    const second = { ...deck("custom-2", "Second"), extra: "kept" }
    const stored = [
      null,
      5,
      "deck",
      [],
      { id: "custom-x", title: "No words" },
      { id: "custom-y", title: "Bad words", words: [1] },
      { id: "custom-z", title: "", words: ["a"] },
      { id: "", title: "No id", words: ["a"] },
      { id: 7, title: "Numeric id", words: ["a"] },
      { id: "custom-t", title: 9, words: ["a"] },
      first,
      { id: "custom-w", title: "Words object", words: { length: 1 } },
      second,
    ]
    stubStorage({ [KEY]: JSON.stringify(stored) })
    expect(loadCustomDecks()).toEqual([first, second])
  })

  it("does not rewrite storage on read", () => {
    const raw = JSON.stringify([null, deck("custom-1", "First")])
    stubStorage({ [KEY]: raw })
    loadCustomDecks()
    expect(storage.map.get(KEY)).toBe(raw)
  })
})

describe("createCustomDeck", () => {
  it("saves a deck that loadCustomDecks returns", () => {
    vi.useFakeTimers()
    vi.setSystemTime(1000)
    const created = createCustomDeck("Pub Quiz", ["a", "b", "c", "d", "e"])
    expect(created).toEqual({
      id: "custom-1000",
      title: "Pub Quiz",
      emoji: "✏️",
      words: ["a", "b", "c", "d", "e"],
      custom: true,
    })
    expect(loadCustomDecks()).toEqual([created])
  })

  it("does not throw when setItem throws", () => {
    vi.stubGlobal("localStorage", {
      getItem: () => null,
      setItem() {
        throw new Error("quota")
      },
    })
    expect(() => createCustomDeck("Pub Quiz", ["a"])).not.toThrow()
  })

  it("returns null when the deck could not be stored", () => {
    stubReadOnlyStorage()
    expect(createCustomDeck("Pub Quiz", ["a", "b"])).toBeNull()
    expect(loadCustomDecks()).toEqual([])
  })

  describe("ids in the same millisecond", () => {
    const words = ["a", "b", "c", "d", "e"]

    it("gives two decks different custom-<number> ids", () => {
      vi.spyOn(Date, "now").mockReturnValue(5000)
      const first = createCustomDeck("One", words)
      const second = createCustomDeck("Two", words)
      expect(first.id).toBe("custom-5000")
      expect(second.id).not.toBe(first.id)
      expect(first.id).toMatch(/^custom-\d+$/)
      expect(second.id).toMatch(/^custom-\d+$/)
      expect(loadCustomDecks()).toEqual([first, second])
    })

    it("keeps skipping ids that are already taken", () => {
      vi.spyOn(Date, "now").mockReturnValue(5000)
      const ids = ["One", "Two", "Three"].map(
        title => createCustomDeck(title, words).id,
      )
      expect(new Set(ids).size).toBe(3)
    })

    it("deleting the first deck leaves the second", () => {
      vi.spyOn(Date, "now").mockReturnValue(5000)
      const first = createCustomDeck("One", words)
      const second = createCustomDeck("Two", words)
      deleteCustomDeck(first.id)
      expect(loadCustomDecks()).toEqual([second])
    })

    it("leaves the id unchanged when the timestamp is free", () => {
      vi.spyOn(Date, "now").mockReturnValue(5000)
      createCustomDeck("One", words)
      Date.now.mockReturnValue(9000)
      expect(createCustomDeck("Two", words).id).toBe("custom-9000")
    })

    it("importing two different decks in one millisecond keeps both", () => {
      vi.spyOn(Date, "now").mockReturnValue(5000)
      const a = importCustomDeck("One", words)
      const b = importCustomDeck("Two", ["v", "w", "x", "y", "z"])
      expect(a.deck.id).not.toBe(b.deck.id)
      expect(loadCustomDecks()).toEqual([a.deck, b.deck])
    })
  })
})

describe("deleteCustomDeck", () => {
  it("removes by id and returns the rest", () => {
    const a = deck("custom-1", "A")
    const b = deck("custom-2", "B")
    stubStorage({ [KEY]: JSON.stringify([a, b]) })
    expect(deleteCustomDeck("custom-1")).toEqual([b])
    expect(loadCustomDecks()).toEqual([b])
  })

  it("returns the decks really stored when the delete could not be saved", () => {
    const a = deck("custom-1", "A")
    const b = deck("custom-2", "B")
    stubReadOnlyStorage({ [KEY]: JSON.stringify([a, b]) })
    expect(deleteCustomDeck("custom-1")).toEqual([a, b])
  })
})

describe("tryDeleteCustomDeck", () => {
  it("removes by id, returns the rest and says it deleted", () => {
    const a = deck("custom-1", "A")
    const b = deck("custom-2", "B")
    stubStorage({ [KEY]: JSON.stringify([a, b]) })
    expect(tryDeleteCustomDeck("custom-1")).toEqual({
      decks: [b],
      deleted: true,
    })
    expect(loadCustomDecks()).toEqual([b])
  })

  it("says deleted: false and returns both decks when setItem throws", () => {
    const a = deck("custom-1", "A")
    const b = deck("custom-2", "B")
    stubReadOnlyStorage({ [KEY]: JSON.stringify([a, b]) })
    expect(tryDeleteCustomDeck("custom-1")).toEqual({
      decks: [a, b],
      deleted: false,
    })
  })

  it("says deleted: true for an unknown id and changes no deck", () => {
    const a = deck("custom-1", "A")
    const b = deck("custom-2", "B")
    stubStorage({ [KEY]: JSON.stringify([a, b]) })
    expect(tryDeleteCustomDeck("custom-9")).toEqual({
      decks: [a, b],
      deleted: true,
    })
    expect(loadCustomDecks()).toEqual([a, b])
  })

  it("says deleted: true for an unknown id when nothing is stored", () => {
    expect(tryDeleteCustomDeck("custom-9")).toEqual({
      decks: [],
      deleted: true,
    })
  })
})

describe("uniqueDeckTitle", () => {
  it("leaves a free title unchanged", () => {
    expect(uniqueDeckTitle("Pub Quiz", [deck("1", "Other")])).toBe("Pub Quiz")
  })

  it("adds (2), then (3)", () => {
    const decks = [deck("1", "Pub Quiz")]
    expect(uniqueDeckTitle("Pub Quiz", decks)).toBe("Pub Quiz (2)")
    decks.push(deck("2", "Pub Quiz (2)"))
    expect(uniqueDeckTitle("Pub Quiz", decks)).toBe("Pub Quiz (3)")
  })

  it("compares case-insensitively", () => {
    expect(uniqueDeckTitle("pub quiz", [deck("1", "PUB QUIZ")])).toBe(
      "pub quiz (2)",
    )
  })

  it("keeps a 40-character title within MAX_TITLE_LENGTH after the suffix", () => {
    const title = "x".repeat(MAX_TITLE_LENGTH)
    const result = uniqueDeckTitle(title, [deck("1", title)])
    expect(result.length).toBeLessThanOrEqual(MAX_TITLE_LENGTH)
    expect(result.endsWith(" (2)")).toBe(true)
  })
})

describe("importCustomDeck", () => {
  const words = ["a", "b", "c", "d", "e"]

  it("saves a new deck with alreadySaved false", () => {
    const result = importCustomDeck("Pub Quiz", words)
    expect(result.alreadySaved).toBe(false)
    expect(result.deck.title).toBe("Pub Quiz")
    expect(loadCustomDecks()).toEqual([result.deck])
  })

  it("does not save a second copy of an identical deck", () => {
    const first = importCustomDeck("Pub Quiz", words)
    const second = importCustomDeck("Pub Quiz", words)
    expect(second.alreadySaved).toBe(true)
    expect(second.deck).toEqual(first.deck)
    expect(loadCustomDecks()).toHaveLength(1)
  })

  it("gives the (2) title when the title matches but the words differ", () => {
    importCustomDeck("Pub Quiz", words)
    const result = importCustomDeck("Pub Quiz", ["a", "b", "c", "d", "z"])
    expect(result.alreadySaved).toBe(false)
    expect(result.deck.title).toBe("Pub Quiz (2)")
    expect(loadCustomDecks()).toHaveLength(2)
  })

  it("gives deck null when the new deck could not be stored", () => {
    stubReadOnlyStorage()
    expect(importCustomDeck("Pub Quiz", words)).toEqual({
      deck: null,
      alreadySaved: false,
    })
  })

  it("still reports an already saved deck when storage refuses writes", () => {
    const saved = deck("custom-1", "Pub Quiz", words)
    stubReadOnlyStorage({ [KEY]: JSON.stringify([saved]) })
    expect(importCustomDeck("Pub Quiz", words)).toEqual({
      deck: saved,
      alreadySaved: true,
    })
  })

  it("does not throw when a corrupt entry is stored", () => {
    stubStorage({ [KEY]: JSON.stringify([null, { id: "x" }]) })
    expect(() => importCustomDeck("Pub Quiz", words)).not.toThrow()
    expect(loadCustomDecks()).toHaveLength(1)
  })
})

describe("keeping a copy of damaged saved text", () => {
  const COPY = KEY + "-damaged-"
  const words = ["a", "b", "c", "d", "e"]
  const copies = () => [...storage.map.keys()].filter(k => k.startsWith(COPY))

  // Storage whose setItem refuses the keys `refuses` says no to.
  function stubPickyStorage(initial, refuses) {
    stubStorage(initial)
    const setItem = storage.setItem
    storage.setItem = (key, value) => {
      if (refuses(key)) throw new Error("quota")
      setItem(key, value)
    }
  }

  beforeEach(() => {
    vi.spyOn(Date, "now").mockReturnValue(5000)
  })

  it.each([
    ["invalid JSON", "{not json"],
    ["an object", "{}"],
    ["a string", '"x"'],
    ["null", "null"],
  ])("create keeps the old text exactly when it is %s", (_label, raw) => {
    stubStorage({ [KEY]: raw })
    const created = createCustomDeck("Pub Quiz", words)
    expect(created).not.toBeNull()
    expect(loadCustomDecks()).toEqual([created])
    expect(copies()).toEqual([COPY + "5000"])
    expect(storage.map.get(COPY + "5000")).toBe(raw)
  })

  it("create keeps the old text when one entry is bad", () => {
    const good = deck("custom-1", "Good")
    const raw = JSON.stringify([good, { id: "custom-x", title: "No words" }])
    stubStorage({ [KEY]: raw })
    const created = createCustomDeck("Pub Quiz", words)
    expect(loadCustomDecks()).toEqual([good, created])
    expect(copies()).toHaveLength(1)
    expect(storage.map.get(copies()[0])).toBe(raw)
  })

  it("delete keeps the old text when one entry is bad", () => {
    const a = deck("custom-1", "A")
    const b = deck("custom-2", "B")
    const raw = JSON.stringify([a, null, b])
    stubStorage({ [KEY]: raw })
    expect(deleteCustomDeck("custom-1")).toEqual([b])
    expect(copies()).toHaveLength(1)
    expect(storage.map.get(copies()[0])).toBe(raw)
  })

  it("makes no copy for a clean list, an empty list or nothing stored", () => {
    createCustomDeck("One", words)
    expect(copies()).toEqual([])
    stubStorage({ [KEY]: "[]" })
    createCustomDeck("Two", words)
    expect(copies()).toEqual([])
    stubStorage({ [KEY]: "" })
    createCustomDeck("Three", words)
    expect(copies()).toEqual([])
    stubStorage({ [KEY]: JSON.stringify([deck("custom-1", "A")]) })
    deleteCustomDeck("custom-1")
    expect(copies()).toEqual([])
  })

  it("never writes over an older copy", () => {
    stubStorage({
      [KEY]: "{not json",
      [COPY + "5000"]: "older",
      [COPY + "5001"]: "older still",
    })
    expect(createCustomDeck("Pub Quiz", words)).not.toBeNull()
    expect(storage.map.get(COPY + "5000")).toBe("older")
    expect(storage.map.get(COPY + "5001")).toBe("older still")
    expect(storage.map.get(COPY + "5002")).toBe("{not json")
  })

  it("does not write, and returns null, when the copy cannot be stored", () => {
    stubPickyStorage({ [KEY]: "{not json" }, key => key.startsWith(COPY))
    expect(createCustomDeck("Pub Quiz", words)).toBeNull()
    expect(storage.map.get(KEY)).toBe("{not json")
    expect(copies()).toEqual([])
  })

  it("does not write when the stored text cannot be read", () => {
    const setItem = vi.fn()
    vi.stubGlobal("localStorage", {
      getItem() {
        throw new Error("denied")
      },
      setItem,
      removeItem() {},
    })
    expect(createCustomDeck("Pub Quiz", words)).toBeNull()
    expect(setItem).not.toHaveBeenCalled()
  })

  it("removes the new copy when the decks cannot be written", () => {
    stubPickyStorage({ [KEY]: "{not json" }, key => key === KEY)
    expect(createCustomDeck("Pub Quiz", words)).toBeNull()
    expect(storage.map.get(KEY)).toBe("{not json")
    expect(copies()).toEqual([])
  })

  it("adds no copy per retry on a full phone", () => {
    stubPickyStorage({ [KEY]: "{not json" }, key => key === KEY)
    for (let i = 0; i < 3; i++) createCustomDeck("Pub Quiz", words)
    expect(copies()).toEqual([])
  })

  it("still returns false if removing the copy throws", () => {
    stubPickyStorage({ [KEY]: "{not json" }, key => key === KEY)
    storage.removeItem = () => {
      throw new Error("denied")
    }
    let result
    expect(() => {
      result = createCustomDeck("Pub Quiz", words)
    }).not.toThrow()
    expect(result).toBeNull()
    expect(storage.map.get(KEY)).toBe("{not json")
    expect(copies()).toHaveLength(1)
  })
})
