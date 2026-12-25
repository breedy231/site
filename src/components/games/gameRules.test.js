import { describe, expect, it } from "vitest"
import { gameProblems } from "./gameRules"

const valid = () => ({
  slug: "test-game",
  title: "Test",
  stats: [{ key: "lvl", label: "Level" }],
  regions: [
    {
      id: "r1",
      name: "One",
      items: [
        { id: "a", kind: "boss", name: "A" },
        { id: "b", kind: "item", name: "B" },
      ],
    },
    { id: "r2", name: "Two", items: [{ id: "c", kind: "quest", name: "C" }] },
  ],
  route: ["a", "c"],
  hud: {
    inventory: { kind: "item", groups: [], order: ["b"] },
    counters: [{ kind: "boss", stat: "lvl" }],
    readouts: [{ kind: "quest", stat: "lvl" }],
  },
})

describe("gameProblems", () => {
  it("accepts a minimal valid game", () => {
    expect(gameProblems(valid())).toEqual([])
  })

  it("does not throw when hud, route, stats and kinds are missing", () => {
    const game = valid()
    delete game.hud
    delete game.route
    delete game.stats
    delete game.kinds
    expect(gameProblems(game)).toEqual([])
    expect(gameProblems({ slug: "x" })).toEqual([])
  })

  it("does not throw when hud parts or region items are missing", () => {
    const game = valid()
    game.hud = {}
    delete game.regions[0].items
    expect(gameProblems(game)).toEqual(['Route references unknown item "a"'])
  })

  it("reports a duplicate item id", () => {
    const game = valid()
    game.regions[1].items.push({ id: "a", kind: "boss", name: "again" })
    expect(gameProblems(game)).toEqual(['Duplicate item id "a"'])
  })

  it("reports an unknown item kind", () => {
    const game = valid()
    game.regions[0].items[0].kind = "weapon"
    expect(gameProblems(game)).toEqual(['Item "a" has unknown kind "weapon"'])
  })

  it("accepts a kind the game declares itself", () => {
    const game = valid()
    game.kinds = { weapon: { label: "Weapon", color: "red" } }
    game.regions[0].items[0].kind = "weapon"
    expect(gameProblems(game)).toEqual([])
  })

  it("reports an unknown kind in the hud", () => {
    const game = valid()
    game.hud.inventory.kind = "nope"
    game.hud.counters[0].kind = "nope2"
    game.hud.readouts[0].kind = "nope3"
    expect(gameProblems(game)).toEqual([
      'hud references unknown kind "nope"',
      'hud references unknown kind "nope2"',
      'hud references unknown kind "nope3"',
    ])
  })

  it("reports an unknown route item", () => {
    const game = valid()
    game.route.push("zzz")
    expect(gameProblems(game)).toEqual(['Route references unknown item "zzz"'])
  })

  it("reports a stat key the server would drop", () => {
    const game = valid()
    game.stats.push({ key: "bad key", label: "Bad" })
    expect(gameProblems(game)).toEqual([
      'Stat key "bad key" must be 1-64 letters, digits, "_" or "-"; the server drops any other',
    ])
  })

  it("reports a stat key that is too long", () => {
    const game = valid()
    const key = "k".repeat(65)
    game.stats.push({ key, label: "Long" })
    expect(gameProblems(game)).toEqual([
      `Stat key "${key}" must be 1-64 letters, digits, "_" or "-"; the server drops any other`,
    ])
  })

  it("reports a slug the server would refuse", () => {
    for (const slug of ["Bad_Slug", "", "a".repeat(41), "has space"]) {
      const game = { ...valid(), slug }
      expect(gameProblems(game)).toEqual([
        `Slug "${slug}" must be 1-40 lowercase letters, digits or "-"; the server refuses any other`,
      ])
    }
  })

  it("reports two regions with the same id", () => {
    const game = valid()
    game.regions[1].id = "r1"
    expect(gameProblems(game)).toEqual(['Duplicate region id "r1"'])
  })

  it("reports an inventory order id that is not an item", () => {
    const game = valid()
    game.hud.inventory.order = ["b", "ghost"]
    expect(gameProblems(game)).toEqual([
      'hud.inventory.order references unknown item "ghost"',
    ])
  })

  it("reports a counter or readout stat that is not in stats", () => {
    const game = valid()
    game.hud.counters[0].stat = "missing"
    game.hud.readouts[0].stat = "gone"
    expect(gameProblems(game)).toEqual([
      'hud.counters references unknown stat "missing"',
      'hud.readouts references unknown stat "gone"',
    ])
  })

  it("reports a hud stat when the game has no stats at all", () => {
    const game = valid()
    delete game.stats
    expect(gameProblems(game)).toEqual([
      'hud.counters references unknown stat "lvl"',
      'hud.readouts references unknown stat "lvl"',
    ])
  })
})
