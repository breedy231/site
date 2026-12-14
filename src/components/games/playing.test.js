import { describe, expect, it, vi } from "vitest"
import { loadPlayingGame } from "./playing"

const NOW = new Date("2026-12-13T12:00:00.000Z")
const daysAgo = n => new Date(NOW.getTime() - n * 86400000).toISOString()

const game = (slug, title = slug) => ({
  slug,
  title,
  route: [],
  regions: [
    {
      id: "r",
      items: [
        { id: `${slug}-a`, name: "First", kind: "item" },
        { id: `${slug}-b`, name: "Second", kind: "item" },
      ],
    },
  ],
})

const GAMES = [game("alpha", "Alpha"), game("beta", "Beta")]
const urlFor = endpoint => `/x/${endpoint}`

// Fake fetch: slug -> record | Error | { status } for a non-OK reply.
const fakeFetch = byUrl =>
  vi.fn(async url => {
    const slug = new URL(url, "https://example.test").searchParams.get("game")
    const r = byUrl[slug]
    if (r instanceof Error) throw r
    if (r && r.status)
      return { ok: false, status: r.status, json: async () => ({}) }
    return { ok: true, status: 200, json: async () => r ?? {} }
  })

describe("loadPlayingGame", () => {
  it("does not fetch for an empty games list", async () => {
    const f = fakeFetch({})
    expect(await loadPlayingGame([], urlFor, NOW, f)).toBeNull()
    expect(f).not.toHaveBeenCalled()
  })

  it("fetches game-progress?game=<slug> once per game", async () => {
    const f = fakeFetch({})
    await loadPlayingGame(GAMES, urlFor, NOW, f)
    expect(f.mock.calls.map(c => c[0]).sort()).toEqual([
      "/x/game-progress?game=alpha",
      "/x/game-progress?game=beta",
    ])
  })

  it("returns the card data for a game changed 2 days ago", async () => {
    const f = fakeFetch({
      alpha: { done: { "alpha-a": true }, updatedAt: daysAgo(2) },
    })
    expect(await loadPlayingGame(GAMES, urlFor, NOW, f)).toEqual({
      slug: "alpha",
      name: "Alpha",
      nextUp: { id: "alpha-b", name: "Second", kind: "item" },
      done: 1,
      total: 2,
      complete: false,
    })
  })

  it("picks the most recently changed of two games", async () => {
    const f = fakeFetch({
      alpha: { updatedAt: daysAgo(5) },
      beta: { updatedAt: daysAgo(2) },
    })
    expect((await loadPlayingGame(GAMES, urlFor, NOW, f)).slug).toBe("beta")
  })

  it("returns null when nothing changed in 30 days", async () => {
    const f = fakeFetch({ alpha: { updatedAt: daysAgo(31) } })
    expect(await loadPlayingGame(GAMES, urlFor, NOW, f)).toBeNull()
  })

  it("treats a record with no updatedAt as never changed", async () => {
    const f = fakeFetch({ alpha: { done: { "alpha-a": true } } })
    expect(await loadPlayingGame(GAMES, urlFor, NOW, f)).toBeNull()
  })

  it("says complete when every item is done", async () => {
    const f = fakeFetch({
      alpha: {
        done: { "alpha-a": true, "alpha-b": true },
        updatedAt: daysAgo(1),
      },
    })
    const out = await loadPlayingGame(GAMES, urlFor, NOW, f)
    expect(out).toMatchObject({ complete: true, nextUp: null, done: 2 })
  })

  it("still considers other games when one fetch rejects", async () => {
    const f = fakeFetch({
      alpha: new Error("network"),
      beta: { updatedAt: daysAgo(3) },
    })
    expect((await loadPlayingGame(GAMES, urlFor, NOW, f)).slug).toBe("beta")
  })

  it("still considers other games when one fetch is not OK", async () => {
    const f = fakeFetch({
      alpha: { status: 500 },
      beta: { updatedAt: daysAgo(3) },
    })
    expect((await loadPlayingGame(GAMES, urlFor, NOW, f)).slug).toBe("beta")
  })

  it("returns null when every fetch fails", async () => {
    const f = fakeFetch({ alpha: new Error("x"), beta: { status: 503 } })
    expect(await loadPlayingGame(GAMES, urlFor, NOW, f)).toBeNull()
  })

  it("treats a body that is not JSON as a missing record", async () => {
    const f = vi.fn(async () => ({
      ok: true,
      json: async () => {
        throw new SyntaxError("bad")
      },
    }))
    expect(await loadPlayingGame(GAMES, urlFor, NOW, f)).toBeNull()
  })

  it("URL-encodes the slug", async () => {
    const f = fakeFetch({})
    await loadPlayingGame([game("a b")], urlFor, NOW, f)
    expect(f.mock.calls[0][0]).toBe("/x/game-progress?game=a%20b")
  })
})
