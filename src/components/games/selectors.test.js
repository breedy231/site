import { describe, expect, it, vi } from "vitest"
import {
  PLAYING_WINDOW_DAYS,
  canAddCustom,
  pickNextUp,
  pickPlayingGame,
  pickWaypoints,
  statusLabel,
} from "./selectors"
import { DEFAULT_KINDS, KIND_COLORS, kindBadge, resolveKinds } from "./kinds"

const items = [
  { id: "a", kind: "boss", name: "A" },
  { id: "b", kind: "boss", name: "B" },
  { id: "c", kind: "boss", name: "C" },
  { id: "d", kind: "boss", name: "D" },
]
const state = (done = [], pin = null) => ({
  done: Object.fromEntries(done.map(id => [id, true])),
  pin,
})

describe("pickNextUp", () => {
  it("falls back to the first undone item in document order", () => {
    expect(pickNextUp(items, state(["a"]))?.id).toBe("b")
  })

  it("prefers an undone pin over the route", () => {
    expect(pickNextUp(items, state([], "d"), null, ["c"])?.id).toBe("d")
  })

  it("follows the route once the pin is done", () => {
    expect(
      pickNextUp(items, state(["d"], "d"), null, ["d", "c", "b"])?.id,
    ).toBe("c")
  })

  it("skips route ids that don't exist", () => {
    expect(pickNextUp(items, state(), null, ["zzz", "c"])?.id).toBe("c")
  })

  it("falls back to document order when the route is all done", () => {
    expect(pickNextUp(items, state(["c"]), null, ["c"])?.id).toBe("a")
  })

  it("treats Steam-unlocked route items as done", () => {
    const withSteam = [
      ...items,
      { id: "e", kind: "boss", name: "E", steam: "X" },
    ]
    expect(
      pickNextUp(withSteam, state(), { X: 1700000000 }, ["e", "b"])?.id,
    ).toBe("b")
  })

  it("returns null when everything is done", () => {
    expect(pickNextUp(items, state(["a", "b", "c", "d"]), null, ["a"])).toBe(
      null,
    )
  })
})

describe("kinds", () => {
  it("merges game kinds over the defaults", () => {
    const kinds = resolveKinds({
      etank: { label: "Energy Tank", color: "green" },
    })
    expect(kinds.area).toEqual(DEFAULT_KINDS.area)
    expect(kindBadge(kinds, "etank")).toEqual({
      label: "Energy Tank",
      className: KIND_COLORS.green,
    })
  })

  it("renders unknown kinds as the area badge", () => {
    expect(kindBadge(resolveKinds(), "nope").className).toBe(KIND_COLORS.gray)
  })
})

describe("pickWaypoints", () => {
  it("lists undone route steps after the current objective", () => {
    expect(
      pickWaypoints(items, state(["b"]), null, ["a", "b", "c", "d"], "a").map(
        i => i.id,
      ),
    ).toEqual(["c", "d"])
  })
  it("respects the limit and skips unknown ids", () => {
    expect(
      pickWaypoints(items, state(), null, ["x", "b", "c", "d"], null, 1).map(
        i => i.id,
      ),
    ).toEqual(["b"])
  })
})

describe("pickPlayingGame", () => {
  const NOW = new Date("2026-12-13T12:00:00Z")
  const DAY = 24 * 60 * 60 * 1000
  const MINUTE = 60 * 1000
  const ago = (ms, from = NOW) => new Date(from.getTime() - ms).toISOString()

  const game = (slug, overrides = {}) => ({
    slug,
    title: `Title ${slug}`,
    regions: [
      {
        id: "r1",
        items: [
          { id: "a", kind: "boss", name: "A" },
          { id: "b", kind: "boss", name: "B" },
        ],
      },
    ],
    ...overrides,
  })

  it("uses a 30 day window", () => {
    expect(PLAYING_WINDOW_DAYS).toBe(30)
  })

  it("returns null with no games or no progress", () => {
    expect(pickPlayingGame([], { x: { updatedAt: ago(DAY) } }, NOW)).toBeNull()
    expect(pickPlayingGame([game("x")], {}, NOW)).toBeNull()
  })

  it("describes a game changed 2 days ago", () => {
    const result = pickPlayingGame(
      [game("x")],
      { x: { updatedAt: ago(2 * DAY), done: { a: true } } },
      NOW,
    )
    expect(result).toEqual({
      slug: "x",
      name: "Title x",
      nextUp: { id: "b", kind: "boss", name: "B" },
      done: 1,
      total: 2,
      complete: false,
    })
  })

  it("picks the more recent of two games", () => {
    const progress = {
      old: { updatedAt: ago(5 * DAY) },
      recent: { updatedAt: ago(2 * DAY) },
    }
    expect(
      pickPlayingGame([game("old"), game("recent")], progress, NOW)?.slug,
    ).toBe("recent")
    expect(
      pickPlayingGame([game("recent"), game("old")], progress, NOW)?.slug,
    ).toBe("recent")
  })

  it("returns null when the most recent change is 31 days old", () => {
    const progress = { x: { updatedAt: ago(31 * DAY) } }
    expect(pickPlayingGame([game("x")], progress, NOW)).toBeNull()
  })

  it("counts exactly 30 days ago, but not a millisecond more", () => {
    const at = ms => ({ x: { updatedAt: ago(ms) } })
    expect(pickPlayingGame([game("x")], at(30 * DAY), NOW)?.slug).toBe("x")
    expect(pickPlayingGame([game("x")], at(30 * DAY + 1), NOW)).toBeNull()
  })

  it.each([
    ["is missing", {}],
    ["is not a date", { updatedAt: "not a date" }],
    ["is empty", { updatedAt: "" }],
    ["is a number", { updatedAt: NOW.getTime() - DAY }],
    ["is null", { updatedAt: null }],
  ])("does not pick a game whose updatedAt %s", (_label, record) => {
    const progress = { bad: record, good: { updatedAt: ago(10 * DAY) } }
    expect(pickPlayingGame([game("bad")], progress, NOW)).toBeNull()
    expect(
      pickPlayingGame([game("bad"), game("good")], progress, NOW)?.slug,
    ).toBe("good")
  })

  it("treats a null or missing record as never changed", () => {
    const progress = { a: null, b: undefined, c: { updatedAt: ago(DAY) } }
    expect(
      pickPlayingGame([game("a"), game("b"), game("c")], progress, NOW)?.slug,
    ).toBe("c")
  })

  it("allows a little clock skew into the future", () => {
    const iso = ms => ({
      x: { updatedAt: new Date(NOW.getTime() + ms).toISOString() },
    })
    expect(pickPlayingGame([game("x")], iso(MINUTE), NOW)?.slug).toBe("x")
    expect(pickPlayingGame([game("x")], iso(5 * MINUTE), NOW)?.slug).toBe("x")
    expect(pickPlayingGame([game("x")], iso(5 * MINUTE + 1), NOW)).toBeNull()
  })

  it("does not pick a change a day in the future", () => {
    const progress = {
      future: { updatedAt: new Date(NOW.getTime() + DAY).toISOString() },
    }
    expect(pickPlayingGame([game("future")], progress, NOW)).toBeNull()
  })

  it("breaks a tie in favour of the earlier game in the array", () => {
    const stamp = ago(DAY)
    const progress = {
      first: { updatedAt: stamp },
      second: { updatedAt: stamp },
    }
    expect(
      pickPlayingGame([game("first"), game("second")], progress, NOW)?.slug,
    ).toBe("first")
    expect(
      pickPlayingGame([game("second"), game("first")], progress, NOW)?.slug,
    ).toBe("second")
  })

  it("is complete when every item is done, including a custom item", () => {
    const record = {
      updatedAt: ago(DAY),
      done: { a: true, b: true, mine: true },
      custom: { r1: [{ id: "mine", kind: "item", name: "Mine" }] },
    }
    const result = pickPlayingGame([game("x")], { x: record }, NOW)
    expect(result).toMatchObject({
      nextUp: null,
      done: 3,
      total: 3,
      complete: true,
    })
  })

  it("is not complete while a custom item is undone", () => {
    const record = {
      updatedAt: ago(DAY),
      done: { a: true, b: true },
      custom: { r1: [{ id: "mine", kind: "item", name: "Mine" }] },
    }
    const result = pickPlayingGame([game("x")], { x: record }, NOW)
    expect(result).toMatchObject({ done: 2, total: 3, complete: false })
    expect(result.nextUp.id).toBe("mine")
  })

  it("is not complete for a game with no items", () => {
    const result = pickPlayingGame(
      [game("x", { regions: [{ id: "r1", items: [] }] })],
      { x: { updatedAt: ago(DAY) } },
      NOW,
    )
    expect(result).toMatchObject({
      nextUp: null,
      done: 0,
      total: 0,
      complete: false,
    })
  })

  it("prefers a pinned undone item over the route", () => {
    const g = game("x", { route: ["a"] })
    const result = pickPlayingGame(
      [g],
      { x: { updatedAt: ago(DAY), pin: "b" } },
      NOW,
    )
    expect(result.nextUp.id).toBe("b")
  })

  it("follows the route when nothing is pinned", () => {
    const g = game("x", { route: ["b"] })
    const result = pickPlayingGame([g], { x: { updatedAt: ago(DAY) } }, NOW)
    expect(result.nextUp.id).toBe("b")
  })

  it("ignores progress for slugs that are not in games", () => {
    const progress = {
      ghost: { updatedAt: ago(1 * MINUTE) },
      x: { updatedAt: ago(3 * DAY) },
    }
    expect(pickPlayingGame([game("x")], progress, NOW)?.slug).toBe("x")
    expect(pickPlayingGame([game("y")], progress, NOW)).toBeNull()
  })

  it("accepts now as a number of milliseconds", () => {
    const progress = { x: { updatedAt: ago(DAY) } }
    expect(pickPlayingGame([game("x")], progress, NOW.getTime())?.slug).toBe(
      "x",
    )
  })

  it("returns null when now is not a valid time", () => {
    const progress = { x: { updatedAt: ago(DAY) } }
    expect(pickPlayingGame([game("x")], progress, new Date("nope"))).toBeNull()
    expect(pickPlayingGame([game("x")], progress, undefined)).toBeNull()
  })

  it("does not read the clock or change its inputs", () => {
    const clock = vi.spyOn(Date, "now")
    const games = [game("x")]
    const progress = { x: { updatedAt: ago(DAY), done: { a: true } } }
    const before = JSON.stringify([games, progress])
    pickPlayingGame(games, progress, NOW)
    expect(JSON.stringify([games, progress])).toBe(before)
    expect(clock).not.toHaveBeenCalled()
    clock.mockRestore()
  })
})

describe("canAddCustom", () => {
  const list = n =>
    Array.from({ length: n }, (_, i) => ({
      id: `c${i}`,
      kind: "area",
      name: `Item ${i}`,
    }))

  it("allows an add at 99 custom items", () => {
    expect(canAddCustom({ r1: list(99) }, "r1")).toBe(true)
  })
  it("refuses at 100 and at 101", () => {
    expect(canAddCustom({ r1: list(100) }, "r1")).toBe(false)
    expect(canAddCustom({ r1: list(101) }, "r1")).toBe(false)
  })
  it("allows an unknown region, an empty region and missing custom", () => {
    expect(canAddCustom({ r1: list(100) }, "r2")).toBe(true)
    expect(canAddCustom({ r1: [] }, "r1")).toBe(true)
    expect(canAddCustom(undefined, "r1")).toBe(true)
  })
  it("counts only the region asked about", () => {
    expect(canAddCustom({ r1: list(100), r2: list(5) }, "r2")).toBe(true)
  })
})

describe("statusLabel", () => {
  const rows = [
    [
      "loading",
      { status: "loading", canEdit: false, loaded: false },
      "loading…",
    ],
    [
      "loading beats the rest",
      { status: "loading", canEdit: true, loaded: true },
      "loading…",
    ],
    ["saving", { status: "saving", canEdit: true, loaded: true }, "saving…"],
    [
      "saving while locked",
      { status: "saving", canEdit: false, loaded: true },
      "saving…",
    ],
    [
      "error, first load failed",
      { status: "error", canEdit: false, loaded: false },
      "not loaded",
    ],
    [
      "error, first load failed beats canEdit",
      { status: "error", canEdit: true, loaded: false },
      "not loaded",
    ],
    [
      "error, loaded, can edit",
      { status: "error", canEdit: true, loaded: true },
      "not saved",
    ],
    [
      "error, loaded, locked",
      { status: "error", canEdit: false, loaded: true },
      "read-only",
    ],
    [
      "idle, can edit",
      { status: "idle", canEdit: true, loaded: true },
      "editing",
    ],
    [
      "idle, locked",
      { status: "idle", canEdit: false, loaded: true },
      "read-only",
    ],
    [
      "saved, can edit",
      { status: "saved", canEdit: true, loaded: true },
      "editing",
    ],
  ]
  it.each(rows)("%s", (_name, args, label) => {
    expect(statusLabel(args)).toBe(label)
  })
})
