import { describe, expect, it } from "vitest"
import { addEdit, applyEdit, applyEdits } from "./progressEdits"
import { EMPTY_STATE } from "./progressSync"

const deepFreeze = obj => {
  Object.values(obj).forEach(v => {
    if (v && typeof v === "object") deepFreeze(v)
  })
  return Object.freeze(obj)
}

const base = () => ({
  ...EMPTY_STATE,
  done: { margit: true },
  notes: { margit: "hit it" },
  stats: { level: 5 },
  closed: { limgrave: true },
  pin: "godrick",
  custom: { limgrave: [{ id: "c1", kind: "area", name: "Cave" }] },
})

const ITEM = { id: "c2", kind: "area", name: "Ruins" }

const EDITS = [
  { type: "done", id: "rennala", value: true },
  { type: "done", id: "margit", value: false },
  { type: "complete", id: "godrick" },
  { type: "pin", id: "radahn" },
  { type: "pin", id: null },
  { type: "note", id: "margit", value: "rolls" },
  { type: "stat", key: "level", value: 9 },
  { type: "closed", id: "limgrave", value: false },
  { type: "closed", id: "caelid", value: true },
  { type: "addCustom", regionId: "limgrave", item: ITEM },
  { type: "addCustom", regionId: "caelid", item: ITEM },
  { type: "removeCustom", regionId: "limgrave", id: "c1" },
  { type: "removeCustom", regionId: "limgrave", id: "margit" },
]

describe("applyEdit", () => {
  it("done: true sets the key, false removes it", () => {
    const on = applyEdit(base(), { type: "done", id: "rennala", value: true })
    expect(on.done).toEqual({ margit: true, rennala: true })
    const off = applyEdit(on, { type: "done", id: "margit", value: false })
    expect(off.done).toEqual({ rennala: true })
    expect("margit" in off.done).toBe(false)
  })

  it("done: false on a missing key changes nothing", () => {
    const next = applyEdit(base(), { type: "done", id: "x", value: false })
    expect(next).toEqual(base())
  })

  it("complete sets done and clears the pin when it was that item", () => {
    const next = applyEdit(base(), { type: "complete", id: "godrick" })
    expect(next.done).toEqual({ margit: true, godrick: true })
    expect(next.pin).toBeNull()
  })

  it("complete keeps a pin on another item", () => {
    const next = applyEdit(base(), { type: "complete", id: "rennala" })
    expect(next.done.rennala).toBe(true)
    expect(next.pin).toBe("godrick")
  })

  it("pin sets the pin; null clears it", () => {
    expect(applyEdit(base(), { type: "pin", id: "radahn" }).pin).toBe("radahn")
    expect(applyEdit(base(), { type: "pin", id: null }).pin).toBeNull()
  })

  it("note sets the text, also an empty one", () => {
    const n = applyEdit(base(), { type: "note", id: "rennala", value: "hi" })
    expect(n.notes).toEqual({ margit: "hit it", rennala: "hi" })
    const e = applyEdit(base(), { type: "note", id: "margit", value: "" })
    expect(e.notes).toEqual({ margit: "" })
  })

  it("stat sets the value", () => {
    const next = applyEdit(base(), { type: "stat", key: "vigor", value: 20 })
    expect(next.stats).toEqual({ level: 5, vigor: 20 })
  })

  it("closed behaves like done, on closed", () => {
    const off = applyEdit(base(), {
      type: "closed",
      id: "limgrave",
      value: false,
    })
    expect(off.closed).toEqual({})
    const on = applyEdit(base(), { type: "closed", id: "caelid", value: true })
    expect(on.closed).toEqual({ limgrave: true, caelid: true })
    expect(on.done).toEqual({ margit: true })
  })

  it("addCustom appends to a region, new or existing", () => {
    const a = applyEdit(base(), {
      type: "addCustom",
      regionId: "limgrave",
      item: ITEM,
    })
    expect(a.custom.limgrave.map(i => i.id)).toEqual(["c1", "c2"])
    const b = applyEdit(base(), {
      type: "addCustom",
      regionId: "caelid",
      item: ITEM,
    })
    expect(b.custom.caelid).toEqual([ITEM])
    expect(b.custom.limgrave).toHaveLength(1)
  })

  it("addCustom skips an item whose id is already in that region", () => {
    const edit = {
      type: "addCustom",
      regionId: "limgrave",
      item: { id: "c1", kind: "area", name: "Other name" },
    }
    const state = base()
    expect(applyEdit(state, edit)).toBe(state)
  })

  describe("removeCustom", () => {
    // A mixed state: two added items in limgrave, one in caelid, ticks, notes
    // and a pin on added and YAML items alike.
    const mixed = () => ({
      ...EMPTY_STATE,
      done: { margit: true, c1: true, c2: true },
      notes: { margit: "hit it", c1: "typo", c2: "keep" },
      stats: { level: 5 },
      closed: { limgrave: true },
      pin: "c1",
      custom: {
        limgrave: [
          { id: "c1", kind: "area", name: "Cvae" },
          { id: "c2", kind: "area", name: "Ruins" },
        ],
        caelid: [{ id: "c3", kind: "area", name: "Swamp" }],
      },
    })
    const remove = (regionId, id) => ({ type: "removeCustom", regionId, id })

    it("removes the item, its tick, its note and its pin", () => {
      const next = applyEdit(mixed(), remove("limgrave", "c1"))
      expect(next.custom.limgrave).toEqual([
        { id: "c2", kind: "area", name: "Ruins" },
      ])
      expect("c1" in next.done).toBe(false)
      expect("c1" in next.notes).toBe(false)
      expect(next.pin).toBeNull()
    })

    it("leaves everything else as it was", () => {
      const before = mixed()
      const next = applyEdit(before, remove("limgrave", "c1"))
      expect(next.done).toEqual({ margit: true, c2: true })
      expect(next.notes).toEqual({ margit: "hit it", c2: "keep" })
      expect(next.stats).toEqual(before.stats)
      expect(next.closed).toEqual(before.closed)
      expect(next.custom.caelid).toEqual(before.custom.caelid)
    })

    it("keeps a pin on another item", () => {
      const state = { ...mixed(), pin: "c2" }
      expect(applyEdit(state, remove("limgrave", "c1")).pin).toBe("c2")
    })

    it("drops the region key when its list becomes empty", () => {
      const next = applyEdit(mixed(), remove("caelid", "c3"))
      expect("caelid" in next.custom).toBe(false)
      expect(next.custom.limgrave).toHaveLength(2)
    })

    it("does nothing for a YAML id, an unknown id or the wrong region", () => {
      const state = mixed()
      expect(applyEdit(state, remove("limgrave", "margit"))).toBe(state)
      expect(applyEdit(state, remove("limgrave", "nope"))).toBe(state)
      expect(applyEdit(state, remove("caelid", "c1"))).toBe(state)
      expect(applyEdit(state, remove("nowhere", "c1"))).toBe(state)
      expect(
        applyEdit({ ...state, custom: undefined }, remove("a", "c1")),
      ).toEqual({ ...state, custom: undefined })
    })

    it("applying it twice gives the same result as once", () => {
      const once = applyEdit(mixed(), remove("limgrave", "c1"))
      expect(applyEdit(once, remove("limgrave", "c1"))).toBe(once)
    })

    it("addCustom then removeCustom through applyEdits leaves no item", () => {
      const item = { id: "c9", kind: "area", name: "Oops" }
      const next = applyEdits(EMPTY_STATE, [
        { type: "addCustom", regionId: "limgrave", item },
        { type: "done", id: "c9", value: true },
        { type: "note", id: "c9", value: "x" },
        { type: "pin", id: "c9" },
        remove("limgrave", "c9"),
      ])
      expect(next).toEqual(EMPTY_STATE)
    })

    it("is not append-only: a newer one replaces an older for the same id", () => {
      const edits = [remove("limgrave", "c1"), remove("limgrave", "c1")].reduce(
        addEdit,
        [],
      )
      expect(edits).toHaveLength(1)
    })
  })

  it("an unknown type returns the same state", () => {
    const state = base()
    expect(applyEdit(state, { type: "nope", id: "x" })).toBe(state)
    expect(applyEdit(state, undefined)).toBe(state)
  })

  it("never changes its input", () => {
    for (const edit of EDITS) {
      const frozen = deepFreeze(base())
      expect(() => applyEdit(frozen, edit)).not.toThrow()
      expect(frozen).toEqual(base())
    }
  })

  it("applying an edit twice gives the same result as once", () => {
    for (const edit of EDITS) {
      const once = applyEdit(base(), edit)
      expect(applyEdit(once, edit)).toEqual(once)
    }
  })
})

describe("applyEdits", () => {
  it("applies in order", () => {
    const next = applyEdits(EMPTY_STATE, [
      { type: "done", id: "a", value: true },
      { type: "done", id: "a", value: false },
      { type: "note", id: "a", value: "x" },
    ])
    expect(next.done).toEqual({})
    expect(next.notes).toEqual({ a: "x" })
  })

  it("done: true then done: false ends un-ticked", () => {
    const edits = addEdit([{ type: "done", id: "a", value: true }], {
      type: "done",
      id: "a",
      value: false,
    })
    expect(
      applyEdits({ ...EMPTY_STATE, done: { a: true } }, edits).done,
    ).toEqual({})
    // also on a record that did not have it
    expect(applyEdits(EMPTY_STATE, edits).done).toEqual({})
  })

  it("an empty list returns the same state", () => {
    const state = base()
    expect(applyEdits(state, [])).toBe(state)
  })
})

describe("addEdit", () => {
  it("20 note edits for one id leave one", () => {
    let edits = []
    for (let i = 0; i < 20; i++) {
      edits = addEdit(edits, { type: "note", id: "a", value: "x".repeat(i) })
    }
    expect(edits).toEqual([{ type: "note", id: "a", value: "x".repeat(19) }])
  })

  it("keeps edits for other ids in order, newest goes last", () => {
    let edits = []
    edits = addEdit(edits, { type: "note", id: "a", value: "1" })
    edits = addEdit(edits, { type: "note", id: "b", value: "1" })
    edits = addEdit(edits, { type: "done", id: "a", value: true })
    edits = addEdit(edits, { type: "note", id: "a", value: "2" })
    expect(edits).toEqual([
      { type: "note", id: "b", value: "1" },
      { type: "done", id: "a", value: true },
      { type: "note", id: "a", value: "2" },
    ])
  })

  it("stat edits are matched by key", () => {
    let edits = []
    edits = addEdit(edits, { type: "stat", key: "level", value: 1 })
    edits = addEdit(edits, { type: "stat", key: "vigor", value: 1 })
    edits = addEdit(edits, { type: "stat", key: "level", value: 2 })
    expect(edits).toEqual([
      { type: "stat", key: "vigor", value: 1 },
      { type: "stat", key: "level", value: 2 },
    ])
  })

  it("done and closed with the same id are different edits", () => {
    let edits = []
    edits = addEdit(edits, { type: "done", id: "a", value: true })
    edits = addEdit(edits, { type: "closed", id: "a", value: true })
    expect(edits).toHaveLength(2)
  })

  it("pin edits for the same id are replaced; other ids are kept", () => {
    let edits = []
    edits = addEdit(edits, { type: "pin", id: "a" })
    edits = addEdit(edits, { type: "pin", id: null })
    edits = addEdit(edits, { type: "pin", id: "a" })
    expect(edits).toEqual([
      { type: "pin", id: null },
      { type: "pin", id: "a" },
    ])
  })

  it("complete and addCustom are only appended", () => {
    let edits = []
    edits = addEdit(edits, { type: "complete", id: "a" })
    edits = addEdit(edits, { type: "complete", id: "a" })
    edits = addEdit(edits, { type: "addCustom", regionId: "r", item: ITEM })
    edits = addEdit(edits, { type: "addCustom", regionId: "r", item: ITEM })
    expect(edits).toHaveLength(4)
  })

  it("does not change the list it is given", () => {
    const edits = Object.freeze([{ type: "note", id: "a", value: "1" }])
    const next = addEdit(edits, { type: "note", id: "a", value: "2" })
    expect(edits).toHaveLength(1)
    expect(edits[0].value).toBe("1")
    expect(next[0].value).toBe("2")
  })

  it("replaying the kept edits gives the same state as replaying them all", () => {
    const all = [
      { type: "note", id: "a", value: "1" },
      { type: "done", id: "a", value: true },
      { type: "note", id: "a", value: "12" },
      { type: "done", id: "a", value: false },
      { type: "pin", id: "a" },
      { type: "complete", id: "b" },
    ]
    const kept = all.reduce(addEdit, [])
    expect(applyEdits(EMPTY_STATE, kept)).toEqual(applyEdits(EMPTY_STATE, all))
  })
})
