import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { EMPTY, createSteamSync } from "./steamSync"

const URL = "/api/steam?appid=1245620"
const MIN = 60 * 1000
const LIMIT = 15 * 1000

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

const ok = body => ({ ok: true, status: 200, json: async () => body })

// Replies come from `script`, one per request, in order. A function entry
// runs instead (to throw or to hold a reply back).
const setup = script => {
  const queue = [...script]
  const fetchFn = vi.fn(async (url, init) => {
    const next = queue.shift()
    return typeof next === "function" ? next(url, init) : next
  })
  const seen = []
  const sync = createSteamSync({ url: URL, fetchFn, onData: d => seen.push(d) })
  return { sync, fetchFn, seen }
}

const one = { achievements: { ACH_A: 100 }, playtime2w: 60 }
const two = { achievements: { ACH_A: 100, ACH_B: 200 }, playtime2w: 120 }

describe("createSteamSync", () => {
  it("loads once and hands over the normalized data", async () => {
    const { sync, fetchFn, seen } = setup([ok(one)])
    await sync.load()
    expect(fetchFn).toHaveBeenCalledWith(URL, {
      signal: expect.any(AbortSignal),
    })
    expect(seen).toEqual([
      {
        achievements: { ACH_A: 100 },
        playtime2w: 60,
        playtimeForever: null,
        lastPlayed: null,
        warning: null,
      },
    ])
  })

  it("does not refetch before 10 minutes have passed", async () => {
    const { sync, fetchFn } = setup([ok(one), ok(two)])
    await sync.load()
    vi.advanceTimersByTime(10 * MIN)
    await sync.becameVisible()
    expect(fetchFn).toHaveBeenCalledTimes(1)
  })

  it("refetches after 10 minutes and shows the new achievements", async () => {
    const { sync, fetchFn, seen } = setup([ok(one), ok(two)])
    await sync.load()
    vi.advanceTimersByTime(10 * MIN + 1)
    await sync.becameVisible()
    expect(fetchFn).toHaveBeenCalledTimes(2)
    expect(Object.keys(seen.at(-1).achievements)).toEqual(["ACH_A", "ACH_B"])
  })

  it("never asks for ?refresh=1", async () => {
    const { sync, fetchFn } = setup([ok(one), ok(two)])
    await sync.load()
    vi.advanceTimersByTime(11 * MIN)
    await sync.becameVisible()
    for (const [url] of fetchFn.mock.calls) expect(url).not.toContain("refresh")
  })

  it("keeps the old achievements when a later fetch fails", async () => {
    const { sync, fetchFn, seen } = setup([
      ok(one),
      () => {
        throw new Error("offline")
      },
      { ok: false, status: 502, json: async () => ({}) },
    ])
    await sync.load()
    vi.advanceTimersByTime(11 * MIN)
    await sync.becameVisible()
    vi.advanceTimersByTime(11 * MIN)
    await sync.becameVisible()
    expect(fetchFn).toHaveBeenCalledTimes(3)
    expect(seen).toHaveLength(1)
  })

  it("keeps the old achievements on a warning-only reply", async () => {
    const { sync, seen } = setup([
      ok(one),
      ok({ achievements: {}, warning: "Profile is private" }),
    ])
    await sync.load()
    vi.advanceTimersByTime(11 * MIN)
    await sync.becameVisible()
    expect(seen).toHaveLength(1)
    expect(seen[0].achievements).toEqual({ ACH_A: 100 })
  })

  it("takes a later good reply after a warning-only one", async () => {
    const { sync, seen } = setup([
      ok(one),
      ok({ achievements: {}, warning: "x" }),
      ok(two),
    ])
    await sync.load()
    vi.advanceTimersByTime(11 * MIN)
    await sync.becameVisible()
    vi.advanceTimersByTime(11 * MIN)
    await sync.becameVisible()
    expect(Object.keys(seen.at(-1).achievements)).toEqual(["ACH_A", "ACH_B"])
  })

  it("shows a warning-only reply on the first load", async () => {
    const { sync, seen } = setup([ok({ achievements: {}, warning: "private" })])
    await sync.load()
    expect(seen[0].warning).toBe("private")
  })

  it("gives the empty value when the first load fails", async () => {
    const { sync, seen } = setup([
      () => {
        throw new Error("offline")
      },
    ])
    await sync.load()
    expect(seen).toEqual([EMPTY])
  })

  it("recovers after a failed first load", async () => {
    const { sync, seen } = setup([
      { ok: false, status: 500, json: async () => ({}) },
      ok(one),
    ])
    await sync.load()
    vi.advanceTimersByTime(11 * MIN)
    await sync.becameVisible()
    expect(seen).toHaveLength(2)
    expect(seen[1].achievements).toEqual({ ACH_A: 100 })
  })

  it("makes one request for two quick returns", async () => {
    let release
    const held = () =>
      new Promise(resolve => {
        release = () => resolve(ok(two))
      })
    const { sync, fetchFn } = setup([ok(one), held])
    await sync.load()
    vi.advanceTimersByTime(11 * MIN)
    const first = sync.becameVisible()
    sync.becameVisible()
    expect(fetchFn).toHaveBeenCalledTimes(2)
    release()
    await first
    // Just finished: another return soon after does not fetch either.
    await sync.becameVisible()
    expect(fetchFn).toHaveBeenCalledTimes(2)
  })

  it("does nothing before load, and ignores answers after stop", async () => {
    let release
    const { sync, fetchFn, seen } = setup([
      () =>
        new Promise(resolve => {
          release = () => resolve(ok(one))
        }),
    ])
    sync.becameVisible()
    expect(fetchFn).not.toHaveBeenCalled()
    const pending = sync.load()
    sync.stop()
    release()
    await pending
    expect(seen).toEqual([])
    vi.advanceTimersByTime(11 * MIN)
    sync.becameVisible()
    expect(fetchFn).toHaveBeenCalledTimes(1)
  })

  describe("time limit", () => {
    const never = () => new Promise(() => {})

    it("gives EMPTY 15 s after a first load that never answers", async () => {
      const { sync, seen } = setup([never])
      const pending = sync.load()
      await vi.advanceTimersByTimeAsync(LIMIT - 1)
      expect(seen).toEqual([])
      await vi.advanceTimersByTimeAsync(1)
      await pending
      expect(seen).toEqual([EMPTY])
    })

    it("aborts the signal it passed to fetch at the limit", async () => {
      let signal
      const { sync } = setup([
        (url, init) => {
          signal = init.signal
          return never()
        },
      ])
      const pending = sync.load()
      await vi.advanceTimersByTimeAsync(LIMIT - 1)
      expect(signal.aborted).toBe(false)
      await vi.advanceTimersByTimeAsync(1)
      await pending
      expect(signal.aborted).toBe(true)
    })

    it("fetches again on a later return after a timeout", async () => {
      const { sync, fetchFn, seen } = setup([never, ok(one)])
      const pending = sync.load()
      await vi.advanceTimersByTimeAsync(LIMIT)
      await pending
      await vi.advanceTimersByTimeAsync(10 * MIN)
      await sync.becameVisible()
      expect(fetchFn).toHaveBeenCalledTimes(2)
      expect(seen).toHaveLength(2)
      expect(seen[1].achievements).toEqual({ ACH_A: 100 })
    })

    it("times out when json() never finishes", async () => {
      const { sync, seen } = setup([{ ok: true, status: 200, json: never }])
      const pending = sync.load()
      await vi.advanceTimersByTimeAsync(LIMIT)
      await pending
      expect(seen).toEqual([EMPTY])
    })

    it("times out even when fetch ignores the signal and rejects late", async () => {
      let fail
      const { sync, seen } = setup([
        () =>
          new Promise((resolve, reject) => {
            fail = () => reject(new Error("aborted"))
          }),
      ])
      const pending = sync.load()
      await vi.advanceTimersByTimeAsync(LIMIT)
      await pending
      expect(seen).toEqual([EMPTY])
      fail() // must not throw or give a second answer
      await vi.advanceTimersByTimeAsync(0)
      expect(seen).toEqual([EMPTY])
    })

    it("ignores a reply that comes after the timeout", async () => {
      let release
      const { sync, seen } = setup([
        () =>
          new Promise(resolve => {
            release = () => resolve(ok(one))
          }),
      ])
      const pending = sync.load()
      await vi.advanceTimersByTimeAsync(LIMIT)
      await pending
      release()
      await vi.advanceTimersByTimeAsync(0)
      expect(seen).toEqual([EMPTY])
    })

    it("keeps the shown data when a refetch times out", async () => {
      const { sync, seen } = setup([ok(one), never])
      await sync.load()
      await vi.advanceTimersByTimeAsync(11 * MIN)
      const pending = sync.becameVisible()
      await vi.advanceTimersByTimeAsync(LIMIT)
      await pending
      expect(seen).toHaveLength(1)
      expect(seen[0].achievements).toEqual({ ACH_A: 100 })
    })

    it("leaves no timer behind after a normal reply", async () => {
      const { sync } = setup([ok(one)])
      await sync.load()
      expect(vi.getTimerCount()).toBe(0)
    })

    it("leaves no timer behind after a failed reply", async () => {
      const { sync } = setup([
        () => {
          throw new Error("offline")
        },
      ])
      await sync.load()
      expect(vi.getTimerCount()).toBe(0)
    })
  })
})
