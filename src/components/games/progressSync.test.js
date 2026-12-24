import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { EMPTY_STATE, createProgressSync, normalize } from "./progressSync"

const SAVE_URL = "/api/game-progress?game=elden-ring"

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

const reply = (status, body) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
})

// A fake server behind a fake fetch. GET returns `server.record`; a PUT
// replaces it when the request *finishes*. `delays` lists how long each PUT
// takes, in call order (default 0). `failures` lists replies for PUT calls
// (in call order): a number is a status, "network" rejects, "hang" never
// answers (it rejects only if the request is aborted). `maxActive` is the most
// PUTs ever in flight at once.
function makeServer(record = {}, { delays = [], failures = [] } = {}) {
  const server = {
    record,
    gets: 0,
    puts: [],
    active: 0,
    maxActive: 0,
    aborts: 0,
    fetchFn: vi.fn((url, init) => {
      if (!init || !init.method) {
        server.gets++
        return Promise.resolve(reply(200, server.record))
      }
      const n = server.puts.length
      const body = JSON.parse(init.body)
      server.puts.push({ url, init, body, at: Date.now() })
      const failure = failures[n]
      const delay = delays[n] ?? 0
      server.active++
      server.maxActive = Math.max(server.maxActive, server.active)
      return new Promise((resolve, reject) => {
        if (failure === "hang") {
          init.signal.addEventListener("abort", () => {
            server.aborts++
            server.active--
            reject(new Error("aborted"))
          })
          return
        }
        const finish = () => {
          server.active--
          if (failure === "network") return reject(new Error("offline"))
          if (typeof failure === "number") return resolve(reply(failure, {}))
          server.record = body
          resolve(reply(200, { ok: true }))
        }
        // No delay: answer at once, so a bare `await` works under fake timers.
        if (delay > 0) setTimeout(finish, delay)
        else finish()
      })
    }),
  }
  return server
}

function setup(server, { key = "secret" } = {}) {
  const events = { states: [], statuses: [], rejected: 0 }
  const ctx = { key }
  const sync = createProgressSync({
    url: SAVE_URL,
    fetchFn: server.fetchFn,
    getKey: () => ctx.key,
    onState: s => events.states.push(s),
    onStatus: (status, error) => events.statuses.push([status, error]),
    onKeyRejected: () => {
      events.rejected++
      ctx.key = null
    },
  })
  return { sync, events, ctx }
}

const lastStatus = events => events.statuses[events.statuses.length - 1]
const tick = id => prev => ({ ...prev, done: { ...prev.done, [id]: true } })
const doneIds = record => Object.keys(record.done ?? {}).sort()

describe("normalize", () => {
  it("fills every missing field", () => {
    expect(normalize({})).toEqual(EMPTY_STATE)
    expect(normalize(null)).toEqual(EMPTY_STATE)
    expect(normalize(undefined)).toEqual(EMPTY_STATE)
  })

  it("keeps the fields it is given", () => {
    const raw = {
      stats: { a: 1 },
      done: { b: true },
      notes: { c: "hi" },
      pin: "d",
      custom: { e: [] },
      closed: { f: true },
    }
    expect(normalize(raw)).toEqual(raw)
  })
})

describe("load", () => {
  it("gives the normalized record and status idle", async () => {
    const server = makeServer({ done: { margit: true }, pin: "margit" })
    const { sync, events } = setup(server)
    await sync.load()
    expect(server.fetchFn).toHaveBeenCalledWith(SAVE_URL, {
      signal: expect.any(AbortSignal),
    })
    expect(sync.getState()).toEqual({
      ...EMPTY_STATE,
      done: { margit: true },
      pin: "margit",
    })
    expect(events.states).toEqual([sync.getState()])
    expect(lastStatus(events)).toEqual(["idle", undefined])
  })

  it("fills missing fields", async () => {
    const server = makeServer({})
    const { sync } = setup(server)
    await sync.load()
    expect(sync.getState()).toEqual(EMPTY_STATE)
  })

  it("reports a failed load (HTTP error)", async () => {
    const { sync, events } = setup({
      fetchFn: vi.fn(async () => reply(500, {})),
    })
    await sync.load()
    expect(lastStatus(events)).toEqual([
      "error",
      "Could not load progress: HTTP 500",
    ])
    expect(events.states).toEqual([])
  })

  it("reports a failed load (network error)", async () => {
    const { sync, events } = setup({
      fetchFn: vi.fn(async () => {
        throw new Error("offline")
      }),
    })
    await sync.load()
    expect(lastStatus(events)).toEqual([
      "error",
      "Could not load progress: offline",
    ])
  })

  it("ignores a late answer after stop()", async () => {
    const server = makeServer({ done: { margit: true } })
    const { sync, events } = setup(server)
    const loading = sync.load()
    sync.stop()
    await loading
    expect(events.states).toEqual([])
    expect(events.statuses).toEqual([])
    expect(sync.getState()).toEqual(EMPTY_STATE)
    // and no write goes out afterwards
    sync.update(tick("godrick"))
    await vi.advanceTimersByTimeAsync(1000)
    expect(server.puts).toHaveLength(0)
  })

  it("accepts a second load after stop() and ignores the first", async () => {
    const server = makeServer({ done: { margit: true } })
    const { sync, events } = setup(server)
    const first = sync.load()
    sync.stop()
    const second = sync.load()
    await Promise.all([first, second])
    expect(events.states).toHaveLength(1)
  })

  it("lets a pending save run after stop()", async () => {
    const server = makeServer({})
    const { sync } = setup(server)
    await sync.load()
    sync.update(tick("margit"))
    sync.stop()
    await vi.advanceTimersByTimeAsync(300)
    expect(server.puts).toHaveLength(1)
  })
})

describe("update", () => {
  it("sends nothing before the load has landed", async () => {
    const server = makeServer({})
    const { sync, events } = setup(server)
    sync.update(tick("margit"))
    await vi.advanceTimersByTimeAsync(1000)
    expect(server.puts).toHaveLength(0)
    expect(events.states).toEqual([])
    expect(sync.getState()).toEqual(EMPTY_STATE)
  })

  it("sends nothing without a key", async () => {
    const server = makeServer({})
    const { sync, events } = setup(server, { key: null })
    await sync.load()
    sync.update(tick("margit"))
    await vi.advanceTimersByTimeAsync(1000)
    expect(server.puts).toHaveLength(0)
    expect(events.states).toHaveLength(1) // the load only
  })

  it("waits 300 ms, then sends one PUT with the key header", async () => {
    const server = makeServer({})
    const { sync, events } = setup(server)
    await sync.load()
    sync.update(tick("margit"))
    expect(sync.getState().done).toEqual({ margit: true })
    await vi.advanceTimersByTimeAsync(299)
    expect(server.puts).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(1)
    expect(server.puts).toHaveLength(1)
    const { url, init, body } = server.puts[0]
    expect(url).toBe(SAVE_URL)
    expect(init.method).toBe("PUT")
    expect(init.keepalive).toBe(false)
    expect(init.headers).toEqual({
      "Content-Type": "application/json",
      "X-Tracker-Key": "secret",
    })
    expect(body).toEqual({ ...EMPTY_STATE, done: { margit: true } })
    expect(events.statuses.map(s => s[0])).toEqual(["idle", "saving", "saved"])
    expect(lastStatus(events)).toEqual(["saved", null])
  })

  it("sends one PUT with the final state after three quick updates", async () => {
    const server = makeServer({})
    const { sync } = setup(server)
    await sync.load()
    sync.update(tick("margit"))
    await vi.advanceTimersByTimeAsync(100)
    sync.update(tick("godrick"))
    await vi.advanceTimersByTimeAsync(100)
    sync.update(tick("rennala"))
    await vi.advanceTimersByTimeAsync(1000)
    expect(server.puts).toHaveLength(1)
    expect(doneIds(server.puts[0].body)).toEqual([
      "godrick",
      "margit",
      "rennala",
    ])
    expect(server.puts[0].init.headers["X-Tracker-Key"]).toBe("secret")
    expect(server.puts[0].init.headers["Content-Type"]).toBe("application/json")
  })

  it("passes the current state to the update function", async () => {
    const server = makeServer({ done: { margit: true } })
    const { sync } = setup(server)
    await sync.load()
    const fn = vi.fn(tick("godrick"))
    sync.update(fn)
    expect(fn).toHaveBeenCalledWith(
      expect.objectContaining({ done: { margit: true } }),
    )
  })
})

describe("flush", () => {
  it("sends a waiting save at once, with keepalive", async () => {
    const server = makeServer({})
    const { sync } = setup(server)
    await sync.load()
    sync.update(tick("margit"))
    await sync.flush()
    expect(server.puts).toHaveLength(1)
    expect(server.puts[0].init.keepalive).toBe(true)
    expect(doneIds(server.puts[0].body)).toEqual(["margit"])
    // the debounce timer was cancelled: no second PUT
    await vi.advanceTimersByTimeAsync(1000)
    expect(server.puts).toHaveLength(1)
  })

  it("sends nothing when there is nothing waiting", async () => {
    const server = makeServer({})
    const { sync } = setup(server)
    await sync.load()
    await sync.flush()
    expect(server.puts).toHaveLength(0)
    sync.update(tick("margit"))
    await vi.advanceTimersByTimeAsync(300)
    expect(server.puts).toHaveLength(1)
    await sync.flush()
    expect(server.puts).toHaveLength(1)
  })

  it("sends nothing without a key", async () => {
    const server = makeServer({})
    const { sync, ctx } = setup(server)
    await sync.load()
    sync.update(tick("margit"))
    ctx.key = null
    await sync.flush()
    expect(server.puts).toHaveLength(0)
  })
})

describe("save failures", () => {
  const updateAndSettle = async server => {
    const ctx = setup(server)
    await ctx.sync.load()
    ctx.sync.update(tick("margit"))
    await vi.advanceTimersByTimeAsync(300)
    return ctx
  }

  it("401 clears the key and asks to unlock again", async () => {
    const { events } = await updateAndSettle(
      makeServer({}, { failures: [401] }),
    )
    expect(events.rejected).toBe(1)
    expect(lastStatus(events)).toEqual([
      "error",
      "Write key rejected. Unlock again.",
    ])
  })

  it("500 says Save failed: HTTP 500", async () => {
    const { events } = await updateAndSettle(
      makeServer({}, { failures: [500] }),
    )
    expect(events.rejected).toBe(0)
    expect(lastStatus(events)).toEqual(["error", "Save failed: HTTP 500"])
  })

  it("a network error says Save failed with its message", async () => {
    const { events } = await updateAndSettle(
      makeServer({}, { failures: ["network"] }),
    )
    expect(lastStatus(events)).toEqual(["error", "Save failed: offline"])
  })
})

describe("verifyKey", () => {
  it("after the load, writes the current state", async () => {
    const server = makeServer({ done: { margit: true } })
    const { sync } = setup(server)
    await sync.load()
    await sync.verifyKey()
    expect(server.puts).toHaveLength(1)
    expect(server.puts[0].init.keepalive).toBe(false)
    expect(server.puts[0].body).toEqual({
      ...EMPTY_STATE,
      done: { margit: true },
    })
  })

  it("before the load, sends nothing", async () => {
    const server = makeServer({ done: { margit: true } })
    const { sync } = setup(server)
    await sync.verifyKey()
    expect(server.puts).toHaveLength(0)
  })

  it("a rejected key reports the 401", async () => {
    const server = makeServer({}, { failures: [401] })
    const { sync, events } = setup(server)
    await sync.load()
    await sync.verifyKey()
    expect(events.rejected).toBe(1)
    expect(lastStatus(events)).toEqual([
      "error",
      "Write key rejected. Unlock again.",
    ])
  })
})

describe("ordered saves and retry", () => {
  const loaded = async (server, opts) => {
    const ctx = setup(server, opts)
    await ctx.sync.load()
    return ctx
  }
  const times = server => server.puts.map(p => p.at - server.puts[0].at + 300)

  it("a slow first save does not overwrite a later one", async () => {
    const server = makeServer({}, { delays: [5000, 50] })
    const { sync } = await loaded(server)
    sync.update(tick("margit"))
    await vi.advanceTimersByTimeAsync(300) // PUT 1 starts, takes 5 s
    sync.update(tick("godrick"))
    await vi.advanceTimersByTimeAsync(300)
    await vi.advanceTimersByTimeAsync(10000)
    expect(doneIds(server.record)).toEqual(["godrick", "margit"])
    expect(server.maxActive).toBe(1)
  })

  it("a failed save is sent again, even on page hide", async () => {
    const server = makeServer({}, { failures: [500] })
    const { sync } = await loaded(server)
    sync.update(tick("margit"))
    await vi.advanceTimersByTimeAsync(300) // PUT 1 fails
    await sync.flush() // page hide
    expect(server.puts).toHaveLength(2)
    expect(server.puts[1].init.keepalive).toBe(true)
    await vi.advanceTimersByTimeAsync(100000)
    expect(server.puts).toHaveLength(2) // the retry timer was cancelled
    expect(doneIds(server.record)).toEqual(["margit"])
  })

  it("never overlaps across five fast changes; the last PUT has all five", async () => {
    const server = makeServer({}, { delays: [2000, 2000, 2000] })
    const { sync } = await loaded(server)
    for (const id of ["a", "b", "c", "d", "e"]) {
      sync.update(tick(id))
      await vi.advanceTimersByTimeAsync(400)
    }
    // t = 2000: PUT 1 (sent at 300) answers at 2300
    expect(server.puts).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(300) // t = 2300: sent at once
    expect(server.puts).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(10000)
    expect(server.puts).toHaveLength(2)
    expect(server.maxActive).toBe(1)
    expect(doneIds(server.puts[1].body)).toEqual(["a", "b", "c", "d", "e"])
    expect(doneIds(server.record)).toEqual(["a", "b", "c", "d", "e"])
  })

  it("waits out the usual 300 ms when the change is newer than that", async () => {
    const server = makeServer({}, { delays: [2000] })
    const { sync } = await loaded(server)
    sync.update(tick("margit"))
    await vi.advanceTimersByTimeAsync(2200) // PUT 1 answers at 2300
    sync.update(tick("godrick"))
    await vi.advanceTimersByTimeAsync(100) // t = 2300
    expect(server.puts).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(399) // 2699: change was at 2200
    expect(server.puts).toHaveLength(2)
    expect(doneIds(server.puts[1].body)).toEqual(["godrick", "margit"])
  })

  it("status is saving while a save runs, then saved", async () => {
    const server = makeServer({}, { delays: [1000] })
    const { sync, events } = await loaded(server)
    sync.update(tick("margit"))
    await vi.advanceTimersByTimeAsync(300)
    expect(lastStatus(events)[0]).toBe("saving")
    await vi.advanceTimersByTimeAsync(1000)
    expect(lastStatus(events)).toEqual(["saved", null])
  })

  describe("failures", () => {
    it("500, 500, 204 retries after 5 s then 15 s, then stops", async () => {
      const server = makeServer({}, { failures: [500, 500, 204] })
      const { sync, events } = await loaded(server)
      sync.update(tick("margit"))
      await vi.advanceTimersByTimeAsync(300)
      expect(lastStatus(events)).toEqual(["error", "Save failed: HTTP 500"])
      await vi.advanceTimersByTimeAsync(4999)
      expect(server.puts).toHaveLength(1)
      await vi.advanceTimersByTimeAsync(1)
      expect(server.puts).toHaveLength(2)
      await vi.advanceTimersByTimeAsync(14999)
      expect(server.puts).toHaveLength(2)
      await vi.advanceTimersByTimeAsync(1)
      expect(server.puts).toHaveLength(3)
      expect(times(server)).toEqual([300, 5300, 20300])
      expect(lastStatus(events)).toEqual(["saved", null]) // message cleared
      await vi.advanceTimersByTimeAsync(300000)
      expect(server.puts).toHaveLength(3)
    })

    it("then retries every 60 s while the page is open", async () => {
      const server = makeServer({}, { failures: Array(6).fill("network") })
      const { sync, events } = await loaded(server)
      sync.update(tick("margit"))
      await vi.advanceTimersByTimeAsync(300 + 5000 + 15000 + 60000 * 2)
      expect(times(server)).toEqual([300, 5300, 20300, 80300, 140300])
      expect(lastStatus(events)).toEqual(["error", "Save failed: offline"])
    })

    it("429 is retried", async () => {
      const server = makeServer({}, { failures: [429] })
      const { sync } = await loaded(server)
      sync.update(tick("margit"))
      await vi.advanceTimersByTimeAsync(300 + 5000)
      expect(server.puts).toHaveLength(2)
      expect(doneIds(server.record)).toEqual(["margit"])
    })

    it("a new change sends the normal way and resets the delays", async () => {
      const server = makeServer({}, { failures: [500, 500, 500] })
      const { sync } = await loaded(server)
      sync.update(tick("margit"))
      await vi.advanceTimersByTimeAsync(300 + 5000) // PUT 2 fails: next wait 15 s
      expect(server.puts).toHaveLength(2)
      await vi.advanceTimersByTimeAsync(1000)
      sync.update(tick("godrick"))
      await vi.advanceTimersByTimeAsync(299)
      expect(server.puts).toHaveLength(2)
      await vi.advanceTimersByTimeAsync(1) // PUT 3 fails, delays start over
      expect(server.puts).toHaveLength(3)
      await vi.advanceTimersByTimeAsync(4999)
      expect(server.puts).toHaveLength(3)
      await vi.advanceTimersByTimeAsync(1)
      expect(server.puts).toHaveLength(4)
      expect(doneIds(server.record)).toEqual(["godrick", "margit"])
    })

    it("a change made during a failing save is sent after the debounce, not the retry wait", async () => {
      const server = makeServer({}, { delays: [1000], failures: [500] })
      const { sync } = await loaded(server)
      sync.update(tick("margit"))
      await vi.advanceTimersByTimeAsync(600) // PUT 1 in flight
      sync.update(tick("godrick"))
      await vi.advanceTimersByTimeAsync(700) // PUT 1 fails at 1300
      expect(server.puts).toHaveLength(2) // 300 ms after the change at 600: at once
      expect(doneIds(server.puts[1].body)).toEqual(["godrick", "margit"])
    })

    it("400 and 413 are not retried on a timer; the next change sends", async () => {
      for (const status of [400, 413]) {
        const server = makeServer({}, { failures: [status] })
        const { sync, events } = await loaded(server)
        sync.update(tick("margit"))
        await vi.advanceTimersByTimeAsync(300)
        expect(lastStatus(events)).toEqual([
          "error",
          `Save failed: HTTP ${status}`,
        ])
        await vi.advanceTimersByTimeAsync(200000)
        expect(server.puts).toHaveLength(1)
        sync.update(tick("godrick"))
        await vi.advanceTimersByTimeAsync(300)
        expect(server.puts).toHaveLength(2)
        expect(doneIds(server.puts[1].body)).toEqual(["godrick", "margit"])
        expect(lastStatus(events)).toEqual(["saved", null])
      }
    })

    it("after a 400, page hide sends the state", async () => {
      const server = makeServer({}, { failures: [400] })
      const { sync } = await loaded(server)
      sync.update(tick("margit"))
      await vi.advanceTimersByTimeAsync(300)
      await sync.flush()
      expect(server.puts).toHaveLength(2)
      expect(doneIds(server.record)).toEqual(["margit"])
    })

    it("401 stays unsaved with no timer; entering a key sends the tick", async () => {
      const server = makeServer({}, { failures: [401] })
      const { sync, events, ctx } = await loaded(server)
      sync.update(tick("margit"))
      await vi.advanceTimersByTimeAsync(300)
      expect(events.rejected).toBe(1)
      expect(lastStatus(events)).toEqual([
        "error",
        "Write key rejected. Unlock again.",
      ])
      await vi.advanceTimersByTimeAsync(200000)
      expect(server.puts).toHaveLength(1)
      await sync.flush() // no key: nothing
      expect(server.puts).toHaveLength(1)
      ctx.key = "new-key"
      await sync.verifyKey()
      expect(server.puts).toHaveLength(2)
      expect(server.puts[1].init.headers["X-Tracker-Key"]).toBe("new-key")
      expect(doneIds(server.record)).toEqual(["margit"])
      expect(lastStatus(events)).toEqual(["saved", null])
    })

    it("a save that never answers is aborted at 15 s and retried", async () => {
      const server = makeServer({}, { failures: ["hang"] })
      const { sync, events } = await loaded(server)
      sync.update(tick("margit"))
      await vi.advanceTimersByTimeAsync(300 + 14999)
      expect(server.aborts).toBe(0)
      expect(lastStatus(events)[0]).toBe("saving")
      await vi.advanceTimersByTimeAsync(1)
      expect(server.aborts).toBe(1)
      expect(lastStatus(events)).toEqual(["error", "Save failed: timed out"])
      await vi.advanceTimersByTimeAsync(5000)
      expect(server.puts).toHaveLength(2)
      expect(doneIds(server.record)).toEqual(["margit"])
    })

    it("a hung save does not block the next one", async () => {
      const server = makeServer({}, { failures: ["hang"] })
      const { sync } = await loaded(server)
      sync.update(tick("margit"))
      await vi.advanceTimersByTimeAsync(300)
      sync.update(tick("godrick")) // while PUT 1 hangs
      await vi.advanceTimersByTimeAsync(15000)
      expect(server.puts).toHaveLength(2)
      expect(doneIds(server.record)).toEqual(["godrick", "margit"])
    })

    it("a load that never answers is aborted at 15 s", async () => {
      const seen = []
      const { sync, events } = setup({
        fetchFn: vi.fn((url, init) => {
          seen.push(init.signal)
          return new Promise(() => {})
        }),
      })
      sync.load()
      await vi.advanceTimersByTimeAsync(14999)
      expect(events.statuses).toEqual([])
      await vi.advanceTimersByTimeAsync(1)
      expect(seen[0].aborted).toBe(true)
      expect(lastStatus(events)).toEqual([
        "error",
        "Could not load progress: timed out",
      ])
    })

    it("stop() cancels the retry timer", async () => {
      const server = makeServer({}, { failures: [500] })
      const { sync } = await loaded(server)
      sync.update(tick("margit"))
      await vi.advanceTimersByTimeAsync(300)
      sync.stop()
      await vi.advanceTimersByTimeAsync(200000)
      expect(server.puts).toHaveLength(1)
    })

    it("stop() during a failing save schedules no retry", async () => {
      const server = makeServer({}, { delays: [1000], failures: [500] })
      const { sync } = await loaded(server)
      sync.update(tick("margit"))
      await vi.advanceTimersByTimeAsync(300)
      sync.stop()
      await vi.advanceTimersByTimeAsync(200000)
      expect(server.puts).toHaveLength(1)
    })
  })

  describe("retryNow", () => {
    it("sends nothing when nothing is unsaved", async () => {
      const server = makeServer({})
      const { sync } = await loaded(server)
      await sync.retryNow()
      expect(server.puts).toHaveLength(0)
      sync.update(tick("margit"))
      await vi.advanceTimersByTimeAsync(300)
      await sync.retryNow()
      expect(server.puts).toHaveLength(1)
    })

    it("sends nothing without a key or while a request is in flight", async () => {
      const server = makeServer({}, { delays: [1000] })
      const { sync, ctx } = await loaded(server)
      sync.update(tick("margit"))
      await vi.advanceTimersByTimeAsync(300)
      await sync.retryNow()
      expect(server.puts).toHaveLength(1)
      ctx.key = null
      await vi.advanceTimersByTimeAsync(5000)
      await sync.retryNow()
      expect(server.puts).toHaveLength(1)
    })

    it("sends the unsaved state now and cancels the waiting timer", async () => {
      const server = makeServer({}, { failures: [500] })
      const { sync } = await loaded(server)
      sync.update(tick("margit"))
      await vi.advanceTimersByTimeAsync(300) // fails, retry waits 5 s
      await vi.advanceTimersByTimeAsync(1000)
      await sync.retryNow()
      expect(server.puts).toHaveLength(2)
      expect(server.puts[1].init.keepalive).toBe(false)
      await vi.advanceTimersByTimeAsync(100000)
      expect(server.puts).toHaveLength(2)
      expect(doneIds(server.record)).toEqual(["margit"])
    })

    it("sends right away instead of waiting for the debounce", async () => {
      const server = makeServer({})
      const { sync } = await loaded(server)
      sync.update(tick("margit"))
      await sync.retryNow()
      expect(server.puts).toHaveLength(1)
      await vi.advanceTimersByTimeAsync(1000)
      expect(server.puts).toHaveLength(1)
    })
  })

  describe("flush beside a save", () => {
    it("during a slow save sends the newest state with keepalive", async () => {
      const server = makeServer({}, { delays: [5000, 50] })
      const { sync } = await loaded(server)
      sync.update(tick("margit"))
      await vi.advanceTimersByTimeAsync(300) // PUT 1 in flight
      sync.update(tick("godrick"))
      sync.flush() // not awaited: it answers 50 ms later, in fake time
      expect(server.puts).toHaveLength(2)
      expect(server.puts[1].init.keepalive).toBe(true)
      expect(doneIds(server.puts[1].body)).toEqual(["godrick", "margit"])
    })

    it("sends nothing when the newest state is already in a normal save", async () => {
      const server = makeServer({}, { delays: [5000] })
      const { sync } = await loaded(server)
      sync.update(tick("margit"))
      await vi.advanceTimersByTimeAsync(300)
      await sync.flush()
      expect(server.puts).toHaveLength(1)
    })

    it("twice sends once", async () => {
      const server = makeServer({}, { delays: [5000] })
      const { sync } = await loaded(server)
      sync.update(tick("margit"))
      sync.flush()
      sync.flush()
      expect(server.puts).toHaveLength(1)
      await vi.advanceTimersByTimeAsync(10000)
      expect(server.puts).toHaveLength(1)
    })

    it("beside a slow save that lands last, ends with the newest state", async () => {
      const server = makeServer({}, { delays: [5000, 50] })
      const { sync, events } = await loaded(server)
      sync.update(tick("margit"))
      await vi.advanceTimersByTimeAsync(300) // PUT 1: margit, lands at 5300
      sync.update(tick("godrick"))
      sync.flush() // PUT 2: both, lands at 350
      await vi.advanceTimersByTimeAsync(100)
      expect(doneIds(server.record)).toEqual(["godrick", "margit"])
      // PUT 2's reply does not make the page clean while PUT 1 runs
      expect(lastStatus(events)[0]).toBe("saving")
      await vi.advanceTimersByTimeAsync(5000) // PUT 1 lands last: margit only
      expect(server.puts).toHaveLength(3) // sent once more
      await vi.advanceTimersByTimeAsync(10000)
      expect(server.puts).toHaveLength(3)
      expect(doneIds(server.puts[2].body)).toEqual(["godrick", "margit"])
      expect(doneIds(server.record)).toEqual(["godrick", "margit"])
      expect(server.maxActive).toBe(2)
      expect(lastStatus(events)).toEqual(["saved", null])
    })

    it("stays unsaved when the re-send fails, and retries it", async () => {
      const server = makeServer(
        {},
        { delays: [5000, 50], failures: [undefined, undefined, 500] },
      )
      const { sync } = await loaded(server)
      sync.update(tick("margit"))
      await vi.advanceTimersByTimeAsync(300)
      sync.update(tick("godrick"))
      sync.flush()
      await vi.advanceTimersByTimeAsync(5100) // PUT 3 (the re-send) fails
      expect(server.puts).toHaveLength(3)
      await vi.advanceTimersByTimeAsync(5000)
      expect(server.puts).toHaveLength(4)
      expect(doneIds(server.record)).toEqual(["godrick", "margit"])
    })

    it("a 401 on the flush is not hidden by the 2xx of the save beside it", async () => {
      const server = makeServer(
        {},
        { delays: [2000, 50], failures: [undefined, 401] },
      )
      const { sync, events } = await loaded(server)
      sync.update(tick("margit"))
      await vi.advanceTimersByTimeAsync(300) // PUT 1 in flight until 2300
      sync.update(tick("godrick"))
      sync.flush() // PUT 2 gets 401 at 350
      await vi.advanceTimersByTimeAsync(100000)
      expect(server.puts).toHaveLength(2) // no re-send with the rejected key
      expect(events.rejected).toBe(1)
      expect(lastStatus(events)).toEqual([
        "error",
        "Write key rejected. Unlock again.",
      ])
    })

    it("a 401 on the save beside a 2xx flush ends with the key message", async () => {
      const server = makeServer(
        {},
        { delays: [2000, 50], failures: [401, undefined] },
      )
      const { sync, events } = await loaded(server)
      sync.update(tick("margit"))
      await vi.advanceTimersByTimeAsync(300)
      sync.update(tick("godrick"))
      sync.flush()
      await vi.advanceTimersByTimeAsync(100000)
      expect(server.puts).toHaveLength(2)
      expect(lastStatus(events)).toEqual([
        "error",
        "Write key rejected. Unlock again.",
      ])
    })

    it("when the last request to end fails, the re-send waits the retry delay", async () => {
      const server = makeServer({}, { delays: [5000, 50], failures: [500] })
      const { sync } = await loaded(server)
      sync.update(tick("margit"))
      await vi.advanceTimersByTimeAsync(300) // PUT 1 in flight, will fail at 5300
      sync.update(tick("godrick"))
      sync.flush() // PUT 2 lands at 350
      await vi.advanceTimersByTimeAsync(5000) // t = 5350: PUT 1 failed
      expect(server.puts).toHaveLength(2)
      await vi.advanceTimersByTimeAsync(4999)
      expect(server.puts).toHaveLength(2)
      await vi.advanceTimersByTimeAsync(1)
      expect(server.puts).toHaveLength(3)
      expect(doneIds(server.record)).toEqual(["godrick", "margit"])
    })

    it("a normal save waits for a flush in flight", async () => {
      const server = makeServer({}, { delays: [1000] })
      const { sync } = await loaded(server)
      sync.update(tick("margit"))
      sync.flush() // PUT 1, keepalive, 1 s
      sync.update(tick("godrick"))
      await vi.advanceTimersByTimeAsync(900)
      expect(server.puts).toHaveLength(1)
      await vi.advanceTimersByTimeAsync(200)
      expect(server.puts).toHaveLength(2)
      expect(server.maxActive).toBe(1)
      expect(doneIds(server.record)).toEqual(["godrick", "margit"])
    })

    it("sends no keepalive when the body is over 60,000 bytes (bytes, not characters)", async () => {
      const server = makeServer({})
      const { sync } = await loaded(server)
      // 31,000 two-byte characters: under 60,000 characters, over 60,000 bytes
      sync.update(prev => ({ ...prev, notes: { a: "é".repeat(31000) } }))
      await sync.flush()
      expect(server.puts[0].init.keepalive).toBe(false)
      // a later, smaller state goes out with keepalive again
      sync.update(prev => ({ ...prev, notes: { a: "e".repeat(55000) } }))
      await sync.flush()
      expect(server.puts[1].init.keepalive).toBe(true)
    })

    it("an over-size flush that gets no reply is sent again when the page is back", async () => {
      const server = makeServer({}, { failures: ["network"] })
      const { sync } = await loaded(server)
      sync.update(prev => ({ ...prev, notes: { a: "x".repeat(70000) } }))
      await sync.flush()
      expect(server.puts[0].init.keepalive).toBe(false)
      await sync.retryNow()
      expect(server.puts).toHaveLength(2)
      expect(server.record.notes.a).toHaveLength(70000)
    })
  })

  it("verifyKey while a save runs waits for it", async () => {
    const server = makeServer({}, { delays: [1000] })
    const { sync } = await loaded(server)
    sync.update(tick("margit"))
    await vi.advanceTimersByTimeAsync(300)
    await sync.verifyKey()
    expect(server.puts).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1000)
    expect(server.puts).toHaveLength(2)
    expect(server.maxActive).toBe(1)
  })
})

// Known faults, pinned with the behaviour we want. Each is an `it.fails`: it
// passes while the fault exists. When the fix lands (spec 51), the test
// starts failing; change `it.fails` to `it` then. (The two spec 48 faults are now
// plain tests in "ordered saves and retry".)
describe("known faults", () => {
  // Fixed in spec 51.
  it.fails("a tick keeps what another device saved meanwhile", async () => {
    const server = makeServer({ done: { margit: true } })
    const { sync } = setup(server)
    await sync.load()
    server.record = { done: { margit: true, godrick: true, rennala: true } }
    sync.update(tick("radahn"))
    await vi.advanceTimersByTimeAsync(1000)
    expect(doneIds(server.record)).toEqual([
      "godrick",
      "margit",
      "radahn",
      "rennala",
    ])
  })

  // Fixed in spec 51.
  it.fails("verifyKey keeps what another device saved meanwhile", async () => {
    const server = makeServer({ done: { margit: true } })
    const { sync } = setup(server)
    await sync.load()
    server.record = { done: { margit: true, godrick: true, rennala: true } }
    await sync.verifyKey()
    await vi.advanceTimersByTimeAsync(1000)
    expect(doneIds(server.record)).toEqual(["godrick", "margit", "rennala"])
  })
})
