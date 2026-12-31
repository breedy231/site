import { afterEach, describe, expect, it, vi } from "vitest"
import {
  DEFAULT_STATE,
  STORAGE_KEY,
  SCORE_KEY,
  addWin,
  bumpScore,
  cleanCards,
  cleanScores,
  clearScore,
  createStore,
  declareWinner,
  mayClearScore,
  undoWin,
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

describe("undoWin", () => {
  it("add then undo gives the start state for a new row", () => {
    const start = { rummy: { a: 1, b: 0, played: 1 } }
    const out = undoWin(addWin(start, "war", "b"), "war", "b")
    expect(out).toEqual(start)
    expect(Object.hasOwn(out, "war")).toBe(false)
  })

  it("add then undo gives the start state for an existing row", () => {
    const start = { rummy: { a: 2, b: 1, played: 3 } }
    for (const who of ["a", "b"]) {
      expect(undoWin(addWin(start, "rummy", who), "rummy", who)).toEqual(start)
    }
  })

  it("takes 1 from that player and from played, not the other player", () => {
    const input = { rummy: { a: 2, b: 1, played: 3 } }
    const snapshot = structuredClone(input)
    const out = undoWin(input, "rummy", "a")
    expect(out.rummy).toEqual({ a: 1, b: 1, played: 2 })
    expect(out.rummy).not.toBe(input.rummy)
    expect(input).toEqual(snapshot)
  })

  it("keeps a row that still has a win, even when played reaches 0", () => {
    const start = { x: { a: 3, b: 2, played: 0 } }
    const added = addWin(start, "x", "a")
    expect(added.x).toEqual({ a: 4, b: 2, played: 1 })
    expect(undoWin(added, "x", "a")).toEqual(start)
    // played never goes below 0
    expect(undoWin(start, "x", "a").x).toEqual({ a: 2, b: 2, played: 0 })
  })

  it("removes the row only when a, b and played are all 0", () => {
    expect(undoWin({ x: { a: 1, b: 0, played: 1 } }, "x", "a")).toEqual({})
    expect(undoWin({ x: { a: 1, b: 0, played: 0 } }, "x", "a")).toEqual({})
    expect(undoWin({ x: { a: 1, b: 0, played: 2 } }, "x", "a").x).toEqual({
      a: 0,
      b: 0,
      played: 1,
    })
  })

  it("returns the input itself for a missing row or a 0 count", () => {
    const input = { x: { a: 0, b: 2, played: 2 } }
    const snapshot = structuredClone(input)
    expect(undoWin(input, "missing", "a")).toBe(input)
    expect(undoWin(input, "x", "a")).toBe(input)
    expect(undoWin({}, "constructor", "a")).toEqual({})
    expect(undoWin(input, "x", "c")).toBe(input)
    expect(input).toEqual(snapshot)
  })

  it("leaves the other rows untouched", () => {
    const input = {
      rummy: { a: 2, b: 1, played: 3 },
      war: { a: 1, b: 1, played: 2 },
    }
    const out = undoWin(input, "war", "b")
    expect(out.rummy).toBe(input.rummy)
    expect(out.war).toEqual({ a: 1, b: 0, played: 1 })
  })

  it("through the store: a win added by a second store survives the undo", () => {
    const storage = makeStorage()
    const one = open(storage)
    const two = open(storage)
    one.change(win("rummy", "a"))
    two.change(win("rummy", "b"))
    const result = one.change(s => ({
      ...s,
      leaderboard: undoWin(s.leaderboard, "rummy", "a"),
    }))
    expect(result.saved).toBe(true)
    expect(result.state.leaderboard).toEqual({
      rummy: { a: 0, b: 1, played: 1 },
    })
    expect(JSON.parse(storage.getItem(STORAGE_KEY)).leaderboard).toEqual({
      rummy: { a: 0, b: 1, played: 1 },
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

// --- running score (spec 66) -------------------------------------------------

const openScores = storage => createStore(() => storage, SCORE_KEY, cleanScores)
const bump = (id, who, delta) => s => bumpScore(s, id, who, delta)
const scoreCopies = storage =>
  [...storage.map.keys()].filter(k => k.startsWith(`${SCORE_KEY}-damaged-`))

describe("score functions", () => {
  it("uses its own key", () => {
    expect(SCORE_KEY).toBe("cards-score-v1")
    expect(SCORE_KEY).not.toBe(STORAGE_KEY)
  })

  it("keeps two games apart; a missing entry counts as 0, 0, null", () => {
    let s = {}
    s = bumpScore(s, "rummy", "a", 5)
    s = bumpScore(s, "rummy", "b", -2)
    s = bumpScore(s, "hearts", "a", 1)
    expect(s).toEqual({
      rummy: { a: 5, b: -2, declared: null },
      hearts: { a: 1, b: 0, declared: null },
    })
  })

  it("declares a winner and keeps the numbers", () => {
    const s = declareWinner(bumpScore({}, "rummy", "a", 3), "rummy", "b")
    expect(s).toEqual({ rummy: { a: 3, b: 0, declared: "b" } })
  })

  it("declaring on a game with no entry makes one", () => {
    expect(declareWinner({}, "rummy", "a")).toEqual({
      rummy: { a: 0, b: 0, declared: "a" },
    })
  })

  it("clear removes only that game", () => {
    const s = bumpScore(bumpScore({}, "rummy", "a", 2), "hearts", "b", 4)
    expect(clearScore(s, "rummy")).toEqual({
      hearts: { a: 0, b: 4, declared: null },
    })
    expect(clearScore({}, "rummy")).toEqual({})
  })

  it("removes an entry that is back at 0, 0, null", () => {
    let s = bumpScore({}, "rummy", "a", 1)
    s = bumpScore(s, "rummy", "a", -1)
    expect(s).toEqual({})
    expect(Object.keys(s)).toHaveLength(0)
  })

  it("keeps an entry at 0, 0 when a winner is declared", () => {
    expect(declareWinner({}, "rummy", "a")).toHaveProperty("rummy")
  })

  it("ignores a bad player or delta", () => {
    const s = bumpScore({}, "rummy", "a", 1)
    expect(bumpScore(s, "rummy", "c", 1)).toEqual(s)
    expect(bumpScore(s, "rummy", "a", 1.5)).toEqual(s)
    expect(bumpScore(s, "rummy", "a", NaN)).toEqual(s)
    expect(declareWinner(s, "rummy", "c")).toEqual(s)
  })

  it("handles ids like __proto__ and toString", () => {
    let s = bumpScore({}, "__proto__", "a", 1)
    s = bumpScore(s, "toString", "b", 2)
    expect(Object.keys(s).sort()).toEqual(["__proto__", "toString"])
    expect(Object.getPrototypeOf(s)).toBe(Object.prototype)
    expect(Object.keys(clearScore(s, "__proto__"))).toEqual(["toString"])
  })

  it("never changes its input", () => {
    const s = Object.freeze({
      rummy: Object.freeze({ a: 1, b: 0, declared: null }),
    })
    const copy = JSON.stringify(s)
    bumpScore(s, "rummy", "a", 1)
    bumpScore(s, "hearts", "b", 1)
    bumpScore(s, "rummy", "a", -1)
    declareWinner(s, "rummy", "a")
    clearScore(s, "rummy")
    expect(JSON.stringify(s)).toBe(copy)
  })
})

describe("cleanScores", () => {
  it("gives nothing, not damaged, for nothing stored", () => {
    for (const text of [null, undefined, ""]) {
      expect(cleanScores(text)).toEqual({ state: {}, damaged: false })
    }
  })

  it("round-trips good entries, negative numbers too", () => {
    const good = {
      rummy: { a: 3, b: -2, declared: "a" },
      hearts: { a: 0, b: 7, declared: null },
    }
    expect(cleanScores(JSON.stringify(good))).toEqual({
      state: good,
      damaged: false,
    })
  })

  it("drops an entry stored at 0, 0, null without calling it damage", () => {
    const text = JSON.stringify({ rummy: { a: 0, b: 0, declared: null } })
    expect(cleanScores(text)).toEqual({ state: {}, damaged: false })
  })

  it("is damaged for invalid JSON and not-an-object text", () => {
    for (const text of ["{nope", "[]", "5", "null", '"x"']) {
      expect(cleanScores(text)).toEqual({ state: {}, damaged: true })
    }
  })

  it("drops bad entries, keeps good ones, and calls it damage", () => {
    const bad = [
      null,
      5,
      "x",
      [],
      { a: "3", b: 0, declared: null },
      { a: 1.5, b: 0, declared: null },
      { a: 1, b: null, declared: null },
      { a: 1, b: 0, declared: "c" },
      { a: 1, b: 0 },
      { a: 1, declared: null },
      { a: 1e300, b: 0, declared: null },
    ]
    for (const entry of bad) {
      const text = JSON.stringify({
        keep: { a: 2, b: 1, declared: "b" },
        bad: entry,
      })
      expect(cleanScores(text)).toEqual({
        state: { keep: { a: 2, b: 1, declared: "b" } },
        damaged: true,
      })
    }
  })

  it("is safe with a __proto__ id", () => {
    const text = '{"__proto__":{"a":1,"b":0,"declared":null}}'
    const { state, damaged } = cleanScores(text)
    expect(damaged).toBe(false)
    expect(Object.keys(state)).toEqual(["__proto__"])
    expect(Object.getPrototypeOf(state)).toBe(Object.prototype)
  })
})

describe("score store", () => {
  it("writes only its own key", () => {
    const storage = makeStorage({ [STORAGE_KEY]: JSON.stringify(good) })
    const store = openScores(storage)
    store.change(bump("rummy", "a", 1))
    store.change(s => declareWinner(s, "rummy", "a"))
    store.change(s => clearScore(s, "rummy"))
    expect(storage.map.get(STORAGE_KEY)).toBe(JSON.stringify(good))
    expect([...storage.map.keys()].sort()).toEqual([SCORE_KEY, STORAGE_KEY])
  })

  it("keeps two games apart and clears one", () => {
    const storage = makeStorage()
    const store = openScores(storage)
    store.change(bump("rummy", "a", 5))
    store.change(bump("hearts", "b", 3))
    store.change(s => clearScore(s, "rummy"))
    expect(JSON.parse(storage.map.get(SCORE_KEY))).toEqual({
      hearts: { a: 0, b: 3, declared: null },
    })
  })

  it("stores nothing but {} after a score goes back to 0, 0, null", () => {
    const storage = makeStorage()
    const store = openScores(storage)
    store.change(bump("rummy", "a", 1))
    store.change(bump("rummy", "a", -1))
    expect(storage.map.get(SCORE_KEY)).toBe("{}")
  })

  it("two stores add to the same game", () => {
    const storage = makeStorage()
    const one = openScores(storage)
    const two = openScores(storage)
    one.change(bump("rummy", "a", 5))
    const result = two.change(bump("rummy", "a", 1))
    expect(result.state.rummy.a).toBe(6)
    expect(one.change(bump("rummy", "b", 2)).state.rummy).toEqual({
      a: 6,
      b: 2,
      declared: null,
    })
  })

  it("two stores keep different games", () => {
    const storage = makeStorage()
    const one = openScores(storage)
    const two = openScores(storage)
    one.change(bump("rummy", "a", 5))
    two.change(bump("hearts", "b", 2))
    expect(JSON.parse(storage.map.get(SCORE_KEY))).toEqual({
      rummy: { a: 5, b: 0, declared: null },
      hearts: { a: 0, b: 2, declared: null },
    })
  })

  it("a stale clear in one store keeps the other game", () => {
    const storage = makeStorage()
    const one = openScores(storage)
    const two = openScores(storage)
    one.change(bump("rummy", "a", 5))
    two.change(bump("hearts", "b", 2))
    one.change(s => clearScore(s, "rummy"))
    expect(Object.keys(JSON.parse(storage.map.get(SCORE_KEY)))).toEqual([
      "hearts",
    ])
  })

  it("keeps adding up in getState() when writes fail", () => {
    const storage = makeStorage()
    storage.failSet = () => true
    const store = openScores(storage)
    expect(store.change(bump("rummy", "a", 1)).saved).toBe(false)
    expect(store.change(bump("rummy", "a", 5)).saved).toBe(false)
    expect(store.getState().rummy.a).toBe(6)
    expect(storage.map.has(SCORE_KEY)).toBe(false)
    storage.failSet = () => false
    const result = store.change(bump("rummy", "a", 1))
    expect(result.saved).toBe(true)
    expect(JSON.parse(storage.map.get(SCORE_KEY)).rummy.a).toBe(7)
  })

  it("keeps adding up when reading fails", () => {
    const storage = makeStorage()
    storage.failGet = true
    const store = openScores(storage)
    store.change(bump("rummy", "a", 1))
    store.change(bump("rummy", "a", 1))
    expect(store.getState().rummy.a).toBe(2)
    expect(storage.map.size).toBe(0)
  })

  it("keeps a copy of damaged text once, and good entries stay", () => {
    vi.useFakeTimers()
    vi.setSystemTime(1000)
    const text = JSON.stringify({
      rummy: { a: 2, b: 0, declared: null },
      bad: "x",
    })
    const storage = makeStorage({ [SCORE_KEY]: text })
    const store = openScores(storage)
    expect(storage.map.get(SCORE_KEY)).toBe(text)
    store.change(bump("rummy", "a", 1))
    expect(scoreCopies(storage)).toEqual([`${SCORE_KEY}-damaged-1000`])
    expect(storage.map.get(`${SCORE_KEY}-damaged-1000`)).toBe(text)
    store.change(bump("rummy", "a", 1))
    expect(scoreCopies(storage)).toHaveLength(1)
    expect(JSON.parse(storage.map.get(SCORE_KEY))).toEqual({
      rummy: { a: 4, b: 0, declared: null },
    })
  })

  it("never writes cards-tracker-v1 through any path", () => {
    const storage = makeStorage({
      [STORAGE_KEY]: JSON.stringify(good),
      [SCORE_KEY]: "{broken",
    })
    const setItem = vi.spyOn(storage, "setItem")
    const store = openScores(storage)
    store.change(bump("rummy", "a", 1))
    storage.failSet = () => true
    store.change(bump("rummy", "a", 1))
    for (const [key] of setItem.mock.calls) {
      expect(key).not.toBe(STORAGE_KEY)
    }
    expect(storage.map.get(STORAGE_KEY)).toBe(JSON.stringify(good))
  })

  it("leaderboard and score stores on one storage do not disturb each other", () => {
    const storage = makeStorage()
    const board = open(storage)
    const scores = openScores(storage)
    scores.change(bump("rummy", "a", 4))
    board.change(win("rummy", "a"))
    scores.change(s => clearScore(s, "rummy"))
    expect(JSON.parse(storage.map.get(STORAGE_KEY)).leaderboard.rummy.a).toBe(1)
    expect(JSON.parse(storage.map.get(SCORE_KEY))).toEqual({})
  })
})

describe("peek", () => {
  it("sees an entry another store instance wrote", () => {
    const storage = makeStorage()
    const one = openScores(storage)
    const two = openScores(storage)
    two.change(bump("rummy", "a", 4))
    expect(one.getState()).toEqual({})
    expect(one.peek()).toEqual({ rummy: { a: 4, b: 0, declared: null } })
  })

  it("puts unsaved changes on top of the stored text", () => {
    const storage = makeStorage({
      [SCORE_KEY]: JSON.stringify({ hearts: { a: 0, b: 3, declared: null } }),
    })
    const store = openScores(storage)
    storage.failSet = () => true
    store.change(bump("rummy", "a", 2))
    expect(store.peek()).toEqual({
      hearts: { a: 0, b: 3, declared: null },
      rummy: { a: 2, b: 0, declared: null },
    })
  })

  it("writes nothing", () => {
    const storage = makeStorage()
    const store = openScores(storage)
    store.change(bump("rummy", "a", 1))
    const setItem = vi.spyOn(storage, "setItem")
    const removeItem = vi.spyOn(storage, "removeItem")
    store.peek()
    expect(setItem).not.toHaveBeenCalled()
    expect(removeItem).not.toHaveBeenCalled()
  })

  it("writes nothing, not even a damaged copy, for damaged text", () => {
    const text = JSON.stringify({
      rummy: { a: 2, b: 0, declared: null },
      bad: "x",
    })
    const storage = makeStorage({ [SCORE_KEY]: text })
    const store = openScores(storage)
    const setItem = vi.spyOn(storage, "setItem")
    expect(store.peek()).toEqual({ rummy: { a: 2, b: 0, declared: null } })
    expect(setItem).not.toHaveBeenCalled()
    expect(scoreCopies(storage)).toEqual([])
    expect(storage.map.get(SCORE_KEY)).toBe(text)
  })

  it("returns the held state when getItem throws", () => {
    const storage = makeStorage()
    const store = openScores(storage)
    store.change(bump("rummy", "a", 1))
    storage.failGet = true
    expect(store.peek()).toBe(store.getState())
    expect(store.peek().rummy.a).toBe(1)
  })
})

describe("mayClearScore", () => {
  it("is true without asking when there is no entry", () => {
    const confirmFn = vi.fn(() => false)
    expect(mayClearScore({}, "rummy", confirmFn)).toBe(true)
    expect(
      mayClearScore(
        { hearts: { a: 1, b: 0, declared: null } },
        "rummy",
        confirmFn,
      ),
    ).toBe(true)
    expect(confirmFn).not.toHaveBeenCalled()
  })

  it("asks when the entry has points", () => {
    const confirmFn = vi.fn(() => true)
    const scores = { rummy: { a: 3, b: 0, declared: null } }
    expect(mayClearScore(scores, "rummy", confirmFn)).toBe(true)
    expect(confirmFn).toHaveBeenCalledTimes(1)
    expect(confirmFn).toHaveBeenCalledWith("Clear this score?")
  })

  it("asks for a declared winner at 0 to 0", () => {
    const confirmFn = vi.fn(() => true)
    const scores = declareWinner({}, "rummy", "a")
    expect(mayClearScore(scores, "rummy", confirmFn)).toBe(true)
    expect(confirmFn).toHaveBeenCalledTimes(1)
  })

  it("is false when the answer is no", () => {
    const scores = { rummy: { a: 3, b: 0, declared: null } }
    expect(mayClearScore(scores, "rummy", () => false)).toBe(false)
  })

  it("is safe with a __proto__ id", () => {
    const confirmFn = vi.fn(() => false)
    expect(mayClearScore({}, "__proto__", confirmFn)).toBe(true)
    expect(confirmFn).not.toHaveBeenCalled()
  })
})
