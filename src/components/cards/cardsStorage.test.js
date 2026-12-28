import { afterEach, describe, expect, it, vi } from "vitest"
import {
  DEFAULT_STATE,
  STORAGE_KEY,
  addWin,
  cleanCards,
  createStore,
} from "./cardsStorage.js"

// Fake storage. `failSet(key)` / `failGet` make single calls throw.
function makeStorage(initial) {
  const map = new Map(initial ? Object.entries(initial) : [])
  const storage = {
    map,
    failSet: () => false,
    failGet: false,
    getItem(key) {
      if (storage.failGet) throw new Error("blocked")
      return map.has(key) ? map.get(key) : null
    },
    setItem(key, value) {
      if (storage.failSet(key)) throw new Error("quota")
      map.set(key, String(value))
    },
    removeItem(key) {
      map.delete(key)
    },
  }
  return storage
}

const copies = storage =>
  [...storage.map.keys()].filter(k => k.startsWith(`${STORAGE_KEY}-damaged-`))

const good = {
  players: { a: "Ann", b: "Bo" },
  leaderboard: { rummy: { a: 2, b: 1, played: 3 } },
}

const open = storage => createStore(() => storage, STORAGE_KEY, cleanCards)
const win = (id, who) => s => ({
  ...s,
  leaderboard: addWin(s.leaderboard, id, who),
})
const rename = (key, name) => s => ({
  ...s,
  players: { ...s.players, [key]: name },
})

afterEach(() => vi.useRealTimers())

describe("cleanCards", () => {
  it("gives the defaults, not damaged, for nothing stored", () => {
    for (const text of [null, undefined, ""]) {
      expect(cleanCards(text)).toEqual({ state: DEFAULT_STATE, damaged: false })
    }
  })

  it("round-trips a good record", () => {
    expect(cleanCards(JSON.stringify(good))).toEqual({
      state: good,
      damaged: false,
    })
  })

  it("does not return the shared defaults object", () => {
    const { state } = cleanCards(null)
    state.players.a = "x"
    state.leaderboard.z = {}
    expect(DEFAULT_STATE.players.a).toBe("Brendan")
    expect(DEFAULT_STATE.leaderboard).toEqual({})
  })

  it("treats missing parts as fine", () => {
    expect(cleanCards("{}")).toEqual({ state: DEFAULT_STATE, damaged: false })
    expect(cleanCards('{"players":{"a":"Ann"}}')).toEqual({
      state: { players: { a: "Ann", b: "Scott" }, leaderboard: {} },
      damaged: false,
    })
    expect(
      cleanCards('{"leaderboard":{"x":{"a":1}}}').state.leaderboard,
    ).toEqual({ x: { a: 1, b: 0, played: 0 } })
  })

  it("uses the default for an empty name without calling it damage", () => {
    expect(cleanCards('{"players":{"a":"","b":"Bo"}}')).toEqual({
      state: { players: { a: "Brendan", b: "Bo" }, leaderboard: {} },
      damaged: false,
    })
  })

  it.each([
    ["not JSON", "{oops"],
    ["null", "null"],
    ["a list", "[]"],
    ["a number", "5"],
    ["a string", '"hi"'],
    ["players a list", '{"players":[]}'],
    ["players null", '{"players":null}'],
    ["leaderboard a list", '{"leaderboard":[1]}'],
    ["leaderboard a string", '{"leaderboard":"x"}'],
    ["name a number", '{"players":{"a":5}}'],
    ["name null", '{"players":{"b":null}}'],
    ["row null", '{"leaderboard":{"x":null}}'],
    ["row a list", '{"leaderboard":{"x":[]}}'],
    ["count negative", '{"leaderboard":{"x":{"a":-1}}}'],
    ["count fraction", '{"leaderboard":{"x":{"b":1.5}}}'],
    ["count string", '{"leaderboard":{"x":{"played":"3"}}}'],
    ["count null", '{"leaderboard":{"x":{"a":null}}}'],
  ])("marks %s as damaged and still gives a usable state", (_, text) => {
    const { state, damaged } = cleanCards(text)
    expect(damaged).toBe(true)
    expect(typeof state.players.a).toBe("string")
    expect(typeof state.players.b).toBe("string")
    for (const row of Object.values(state.leaderboard)) {
      for (const f of ["a", "b", "played"]) {
        expect(Number.isInteger(row[f]) && row[f] >= 0).toBe(true)
      }
    }
  })

  it("keeps what is good around the damage", () => {
    const text = JSON.stringify({
      players: { a: "Ann", b: 7 },
      leaderboard: {
        rummy: { a: "3", b: -2, played: 4 },
        mystery: { a: 1, b: 1, played: 2 },
        broken: null,
      },
    })
    const { state, damaged } = cleanCards(text)
    expect(damaged).toBe(true)
    expect(state).toEqual({
      players: { a: "Ann", b: "Scott" },
      leaderboard: {
        rummy: { a: 3, b: 0, played: 4 },
        mystery: { a: 1, b: 1, played: 2 },
      },
    })
  })

  it("is safe with an id like __proto__", () => {
    const { state } = cleanCards(
      '{"leaderboard":{"__proto__":{"a":1,"b":0,"played":1}}}',
    )
    expect(Object.getPrototypeOf(state.leaderboard)).toBe(Object.prototype)
    expect(Object.keys(state.leaderboard)).toEqual(["__proto__"])
  })
})

describe("addWin", () => {
  it("adds a row for a new game without changing the input", () => {
    const input = { rummy: { a: 1, b: 0, played: 1 } }
    const snapshot = structuredClone(input)
    const out = addWin(input, "war", "b")
    expect(out).toEqual({
      rummy: { a: 1, b: 0, played: 1 },
      war: { a: 0, b: 1, played: 1 },
    })
    expect(input).toEqual(snapshot)
  })

  it("adds to an existing row without changing the input", () => {
    const input = { rummy: { a: 1, b: 0, played: 1 } }
    const snapshot = structuredClone(input)
    const out = addWin(input, "rummy", "a")
    expect(out.rummy).toEqual({ a: 2, b: 0, played: 2 })
    expect(out.rummy).not.toBe(input.rummy)
    expect(input).toEqual(snapshot)
  })

  it("treats a missing count as 0 and does not read inherited rows", () => {
    expect(addWin({ x: { a: 2 } }, "x", "b").x).toEqual({
      a: 2,
      b: 1,
      played: 1,
    })
    expect(addWin({}, "constructor", "a").constructor).toEqual({
      a: 1,
      b: 0,
      played: 1,
    })
  })
})

describe("createStore", () => {
  it("starts with the defaults when nothing is stored, writing nothing", () => {
    const storage = makeStorage()
    const store = open(storage)
    expect(store.getState()).toEqual(DEFAULT_STATE)
    expect(storage.map.size).toBe(0)
  })

  it("reads a good record and a change round-trips with no copy", () => {
    const storage = makeStorage({ [STORAGE_KEY]: JSON.stringify(good) })
    const store = open(storage)
    expect(store.getState()).toEqual(good)
    const result = store.change(win("rummy", "b"))
    expect(result.saved).toBe(true)
    expect(JSON.parse(storage.map.get(STORAGE_KEY))).toEqual({
      ...good,
      leaderboard: { rummy: { a: 2, b: 2, played: 4 } },
    })
    expect(copies(storage)).toEqual([])
  })

  it("writes nothing when created on damaged text; first change makes one exact copy, second none", () => {
    vi.useFakeTimers()
    vi.setSystemTime(1000)
    const damaged = '{"leaderboard":[1,2'
    const storage = makeStorage({ [STORAGE_KEY]: damaged })
    const store = open(storage)
    expect(storage.map.size).toBe(1)
    expect(storage.map.get(STORAGE_KEY)).toBe(damaged)
    expect(store.getState()).toEqual(DEFAULT_STATE)

    expect(store.change(win("rummy", "a")).saved).toBe(true)
    expect(copies(storage)).toEqual([`${STORAGE_KEY}-damaged-1000`])
    expect(storage.map.get(`${STORAGE_KEY}-damaged-1000`)).toBe(damaged)

    expect(store.change(win("rummy", "a")).saved).toBe(true)
    expect(copies(storage)).toHaveLength(1)
    expect(
      JSON.parse(storage.map.get(STORAGE_KEY)).leaderboard.rummy.played,
    ).toBe(2)
  })

  it("raises the copy number until the key is free", () => {
    vi.useFakeTimers()
    vi.setSystemTime(5)
    const storage = makeStorage({
      [STORAGE_KEY]: "nope",
      [`${STORAGE_KEY}-damaged-5`]: "older",
      [`${STORAGE_KEY}-damaged-6`]: "older too",
    })
    open(storage).change(rename("a", "Ann"))
    expect(storage.map.get(`${STORAGE_KEY}-damaged-5`)).toBe("older")
    expect(storage.map.get(`${STORAGE_KEY}-damaged-6`)).toBe("older too")
    expect(storage.map.get(`${STORAGE_KEY}-damaged-7`)).toBe("nope")
  })

  it("two stores on one storage: a win in each gives both wins", () => {
    const storage = makeStorage()
    const one = open(storage)
    const two = open(storage)
    one.change(win("rummy", "a"))
    const result = two.change(win("war", "b"))
    const saved = JSON.parse(storage.map.get(STORAGE_KEY))
    expect(saved.leaderboard).toEqual({
      rummy: { a: 1, b: 0, played: 1 },
      war: { a: 0, b: 1, played: 1 },
    })
    expect(result.state).toEqual(saved)
  })

  it("a name change in the older store keeps the other store's wins", () => {
    const storage = makeStorage()
    const old = open(storage)
    open(storage).change(win("rummy", "a"))
    old.change(rename("a", "Ann"))
    const saved = JSON.parse(storage.map.get(STORAGE_KEY))
    expect(saved.players).toEqual({ a: "Ann", b: "Scott" })
    expect(saved.leaderboard.rummy.played).toBe(1)
  })

  it("a failing copy leaves the main key unchanged", () => {
    const damaged = "{bad"
    const storage = makeStorage({ [STORAGE_KEY]: damaged })
    storage.failSet = key => key !== STORAGE_KEY
    const store = open(storage)
    const result = store.change(win("rummy", "a"))
    expect(result.saved).toBe(false)
    expect(result.state.leaderboard.rummy.played).toBe(1)
    expect(store.getState()).toEqual(result.state)
    expect(storage.map.get(STORAGE_KEY)).toBe(damaged)
    expect(copies(storage)).toEqual([])
  })

  it("a failing main write leaves it unchanged and no copy; the next change saves both", () => {
    const damaged = "{bad"
    const storage = makeStorage({ [STORAGE_KEY]: damaged })
    storage.failSet = key => key === STORAGE_KEY
    const store = open(storage)
    const first = store.change(win("rummy", "a"))
    expect(first.saved).toBe(false)
    expect(first.state.leaderboard.rummy.played).toBe(1)
    expect(storage.map.get(STORAGE_KEY)).toBe(damaged)
    expect(copies(storage)).toEqual([])

    storage.failSet = () => false
    const second = store.change(win("rummy", "b"))
    expect(second.saved).toBe(true)
    expect(JSON.parse(storage.map.get(STORAGE_KEY)).leaderboard.rummy).toEqual({
      a: 1,
      b: 1,
      played: 2,
    })
    expect(copies(storage)).toHaveLength(1)
    expect(storage.map.get(copies(storage)[0])).toBe(damaged)
  })

  it("a failing write on good text keeps the changes for the next change", () => {
    const storage = makeStorage({ [STORAGE_KEY]: JSON.stringify(good) })
    storage.failSet = () => true
    const store = open(storage)
    expect(store.change(win("rummy", "a")).saved).toBe(false)
    storage.failSet = () => false
    expect(store.change(rename("b", "Bo2")).saved).toBe(true)
    const saved = JSON.parse(storage.map.get(STORAGE_KEY))
    expect(saved.leaderboard.rummy).toEqual({ a: 3, b: 1, played: 4 })
    expect(saved.players.b).toBe("Bo2")
  })

  it("does not throw when getStorage throws, and writes nothing", () => {
    const store = createStore(
      () => {
        throw new Error("blocked")
      },
      STORAGE_KEY,
      cleanCards,
    )
    expect(store.getState()).toEqual(DEFAULT_STATE)
    const first = store.change(win("rummy", "a"))
    expect(first.saved).toBe(false)
    expect(first.state.leaderboard.rummy.played).toBe(1)
    const second = store.change(win("rummy", "a"))
    expect(second.state.leaderboard.rummy.played).toBe(2)
  })

  it("does not throw when getItem throws, and writes nothing", () => {
    const storage = makeStorage({ [STORAGE_KEY]: JSON.stringify(good) })
    storage.failGet = true
    const setItem = vi.spyOn(storage, "setItem")
    const store = open(storage)
    expect(store.getState()).toEqual(DEFAULT_STATE)
    const result = store.change(win("rummy", "a"))
    expect(result.saved).toBe(false)
    expect(setItem).not.toHaveBeenCalled()
    expect(storage.map.get(STORAGE_KEY)).toBe(JSON.stringify(good))
  })

  it("survives a change function that throws", () => {
    const store = open(makeStorage())
    const result = store.change(() => {
      throw new Error("bug")
    })
    expect(result.state).toEqual(DEFAULT_STATE)
    expect(store.change(win("x", "a")).saved).toBe(true)
  })
})
