import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { EMPTY_STATE, createProgressSync, normalize } from "./progressSync"

const SAVE_URL = "/api/game-progress?game=elden-ring"

const servers = []

beforeEach(() => {
  vi.useFakeTimers()
  servers.length = 0
})

afterEach(() => {
  vi.useRealTimers()
  // Spec 51: no save may go out without the version header.
  for (const server of servers) {
    expect(
      server.puts.filter(
        p => p.init.headers["X-Base-Updated-At"] === undefined,
      ),
    ).toEqual([])
  }
})

const reply = (status, body) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => {
    if (body === undefined) throw new Error("no body")
    return body
  },
})

// A fake server behind a fake fetch, following spec 50. GET returns
// `server.record`. A PUT is decided when the request *finishes*: with an
// X-Base-Updated-At header that differs from the stored `updatedAt` (or "none"
// when it has none) it answers 409 { error, current } and writes nothing; else
// it stores the body with a new `updatedAt` and answers 200 { updatedAt }.
// `server.change(record)` is another device saving.
// `delays` lists how long each PUT takes, in call order (default 0).
// `failures` lists replies for PUT calls (in call order): a number is a status
// (nothing is written), "network" rejects, "hang" never answers (it rejects
// only if the request is aborted), { status, body } is a fixed reply, and
// { status: 204, write: true } is an older function: it saves, answers 204.
// `rival(server, n)` runs when PUT number n lands, before the check (another
// device saving at that moment). `maxActive` is the most PUTs in flight at once.
function makeServer(
  record = {},
  { delays = [], failures = [], rival = null } = {},
) {
  let stamps = 0
  const stamp = () =>
    new Date(Date.UTC(2026, 0, 1, 0, 0, ++stamps)).toISOString()
  const server = {
    record,
    gets: 0,
    puts: [],
    active: 0,
    maxActive: 0,
    aborts: 0,
    change(next) {
      server.record = { ...next, updatedAt: stamp() }
    },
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
          if (failure && !failure.write) {
            return resolve(reply(failure.status, failure.body))
          }
          if (rival) rival(server, n)
          const header = init.headers["X-Base-Updated-At"]
          if (
            header !== undefined &&
            header !== (server.record.updatedAt ?? "none")
          ) {
            return resolve(
              reply(409, { error: "changed", current: server.record }),
            )
          }
          server.change(body)
          if (failure?.write) return resolve(reply(failure.status))
          resolve(reply(200, { updatedAt: server.record.updatedAt }))
        }
        // No delay: answer at once, so a bare `await` works under fake timers.
        if (delay > 0) setTimeout(finish, delay)
        else finish()
      })
    }),
  }
  servers.push(server)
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
const tick = id => ({ type: "done", id, value: true })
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
      "X-Base-Updated-At": "none",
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

  it("puts the edit on the current state", async () => {
    const server = makeServer({ done: { margit: true } })
    const { sync } = setup(server)
    await sync.load()
    sync.update(tick("godrick"))
    expect(sync.getState().done).toEqual({ margit: true, godrick: true })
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
      // PUT 2's reply does not end "saving" while PUT 1 runs
      expect(lastStatus(events)[0]).toBe("saving")
      await vi.advanceTimersByTimeAsync(5000) // PUT 1 gets a 409: nothing to add
      await vi.advanceTimersByTimeAsync(10000)
      expect(server.puts).toHaveLength(2)
      expect(doneIds(server.record)).toEqual(["godrick", "margit"])
      expect(server.maxActive).toBe(2)
      expect(lastStatus(events)).toEqual(["saved", null])
    })

    it("beside a slow save that lands first, saves the rest again", async () => {
      const server = makeServer({}, { delays: [1000, 2000] })
      const { sync, events } = await loaded(server)
      sync.update(tick("margit"))
      await vi.advanceTimersByTimeAsync(300) // PUT 1: margit, lands at 1300
      sync.update(tick("godrick"))
      sync.flush() // PUT 2: both, lands at 2300 with a 409
      await vi.advanceTimersByTimeAsync(1000)
      expect(doneIds(server.record)).toEqual(["margit"])
      expect(lastStatus(events)[0]).toBe("saving") // godrick is not stored yet
      await vi.advanceTimersByTimeAsync(10000)
      expect(server.puts).toHaveLength(3)
      expect(doneIds(server.record)).toEqual(["godrick", "margit"])
      expect(lastStatus(events)).toEqual(["saved", null])
    })

    it("a flush that fails while the save beside it lands is sent again", async () => {
      const server = makeServer(
        {},
        { delays: [1000, 50], failures: [undefined, 500] },
      )
      const { sync } = await loaded(server)
      sync.update(tick("margit"))
      await vi.advanceTimersByTimeAsync(300)
      sync.update(tick("godrick"))
      sync.flush() // PUT 2 fails at 350
      await vi.advanceTimersByTimeAsync(5000) // PUT 1 lands at 1300; godrick left
      expect(server.puts).toHaveLength(3)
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

    it("a save that fails after the flush beside it landed changes nothing", async () => {
      const server = makeServer({}, { delays: [5000, 50], failures: [500] })
      const { sync, events } = await loaded(server)
      sync.update(tick("margit"))
      await vi.advanceTimersByTimeAsync(300) // PUT 1 in flight, will fail at 5300
      sync.update(tick("godrick"))
      sync.flush() // PUT 2 lands at 350
      await vi.advanceTimersByTimeAsync(100000)
      expect(server.puts).toHaveLength(2)
      expect(doneIds(server.record)).toEqual(["godrick", "margit"])
      expect(lastStatus(events)).toEqual(["saved", null])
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
      sync.update({ type: "note", id: "a", value: "é".repeat(31000) })
      await sync.flush()
      expect(server.puts[0].init.keepalive).toBe(false)
      // a later, smaller state goes out with keepalive again
      sync.update({ type: "note", id: "a", value: "e".repeat(55000) })
      await sync.flush()
      expect(server.puts[1].init.keepalive).toBe(true)
    })

    it("an over-size flush that gets no reply is sent again when the page is back", async () => {
      const server = makeServer({}, { failures: ["network"] })
      const { sync } = await loaded(server)
      sync.update({ type: "note", id: "a", value: "x".repeat(70000) })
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

describe("merge with a newer record (spec 51)", () => {
  const loaded = async (server, opts) => {
    const ctx = setup(server, opts)
    await ctx.sync.load()
    return ctx
  }
  const note = (id, value) => ({ type: "note", id, value })
  const calls = server =>
    server.fetchFn.mock.calls.map(([, init]) => init?.method ?? "GET")

  it("sends the loaded version, then the one the last save answered", async () => {
    const STAMP = "2025-12-01T10:00:00.000Z"
    const server = makeServer({ done: { margit: true }, updatedAt: STAMP })
    const { sync } = await loaded(server)
    sync.update(tick("godrick"))
    await vi.advanceTimersByTimeAsync(300)
    expect(server.puts[0].init.headers["X-Base-Updated-At"]).toBe(STAMP)
    const saved = server.record.updatedAt
    expect(saved).not.toBe(STAMP)
    sync.update(tick("rennala"))
    await vi.advanceTimersByTimeAsync(300)
    expect(server.puts[1].init.headers["X-Base-Updated-At"]).toBe(saved)
  })

  it("a tick keeps what another device saved meanwhile", async () => {
    const server = makeServer({ done: { margit: true } })
    const { sync } = await loaded(server)
    server.change({ done: { margit: true, godrick: true, rennala: true } })
    sync.update(tick("radahn"))
    await vi.advanceTimersByTimeAsync(1000)
    expect(doneIds(server.record)).toEqual([
      "godrick",
      "margit",
      "radahn",
      "rennala",
    ])
    expect(server.puts).toHaveLength(2) // the 409, then the merged save
  })

  it("verifyKey keeps what another device saved meanwhile", async () => {
    const server = makeServer({ done: { margit: true } })
    const { sync, events } = await loaded(server)
    server.change({ done: { margit: true, godrick: true, rennala: true } })
    await sync.verifyKey()
    await vi.advanceTimersByTimeAsync(1000)
    expect(doneIds(server.record)).toEqual(["godrick", "margit", "rennala"])
    // The 409 means the key was accepted: no error, nothing more to save.
    expect(server.puts).toHaveLength(1)
    expect(events.rejected).toBe(0)
    expect(lastStatus(events)).toEqual(["saved", null])
    expect(doneIds(sync.getState())).toEqual(["godrick", "margit", "rennala"])
  })

  it("shows the merged state after a 409", async () => {
    const server = makeServer({})
    const { sync, events } = await loaded(server)
    server.change({ done: { godrick: true } })
    sync.update(tick("margit"))
    await vi.advanceTimersByTimeAsync(300)
    const last = events.states[events.states.length - 1]
    expect(doneIds(last)).toEqual(["godrick", "margit"])
    expect(doneIds(sync.getState())).toEqual(["godrick", "margit"])
  })

  it("a removal answered with 409 is replayed on the newer record", async () => {
    const typo = { id: "c1", kind: "area", name: "Cvae" }
    const mine = { id: "c2", kind: "area", name: "Ruins" }
    const theirs = { id: "c3", kind: "area", name: "Swamp" }
    const server = makeServer({
      done: { c1: true },
      notes: { c1: "typo" },
      pin: "c1",
      custom: { limgrave: [typo, mine] },
    })
    const { sync } = await loaded(server)
    server.change({
      done: { c1: true, godrick: true },
      notes: { c1: "typo", godrick: "slow" },
      pin: "c1",
      custom: { limgrave: [typo, mine], caelid: [theirs] },
    })
    sync.update({ type: "removeCustom", regionId: "limgrave", id: "c1" })
    await vi.advanceTimersByTimeAsync(1000)
    expect(server.puts).toHaveLength(2) // the 409, then the merged save
    expect(server.record.custom).toEqual({
      limgrave: [mine],
      caelid: [theirs],
    })
    expect(server.record.done).toEqual({ godrick: true })
    expect(server.record.notes).toEqual({ godrick: "slow" })
    expect(server.record.pin).toBeNull()
  })

  it("a note here and a tick there both survive", async () => {
    const server = makeServer({})
    const { sync } = await loaded(server)
    server.change({ done: { godrick: true } })
    sync.update(note("margit", "use bleed"))
    await vi.advanceTimersByTimeAsync(1000)
    expect(server.record.notes).toEqual({ margit: "use bleed" })
    expect(doneIds(server.record)).toEqual(["godrick"])
  })

  it("an un-tick here survives a merge", async () => {
    const server = makeServer({ done: { margit: true, godrick: true } })
    const { sync } = await loaded(server)
    server.change({ done: { margit: true, godrick: true, rennala: true } })
    sync.update({ type: "done", id: "margit", value: false })
    await vi.advanceTimersByTimeAsync(1000)
    expect(doneIds(server.record)).toEqual(["godrick", "rennala"])
  })

  it("for the same item, this page's change wins", async () => {
    const server = makeServer({})
    const { sync } = await loaded(server)
    server.change({ notes: { margit: "theirs" }, pin: "godrick" })
    sync.update(note("margit", "mine"))
    await vi.advanceTimersByTimeAsync(1000)
    expect(server.record.notes).toEqual({ margit: "mine" })
    expect(server.record.pin).toBe("godrick")
  })

  it("a custom item added on each side keeps both", async () => {
    const server = makeServer({})
    const { sync } = await loaded(server)
    const theirs = { id: "c-theirs", kind: "boss", name: "Theirs" }
    const mine = { id: "c-mine", kind: "item", name: "Mine" }
    server.change({ custom: { limgrave: [theirs] } })
    sync.update({ type: "addCustom", regionId: "limgrave", item: mine })
    await vi.advanceTimersByTimeAsync(1000)
    expect(server.record.custom.limgrave).toEqual([theirs, mine])
  })

  it("two sync objects making alternating changes end equal on the server", async () => {
    const server = makeServer({})
    const a = await loaded(server)
    const b = await loaded(server)
    const ids = ["a1", "a2", "a3", "b1", "b2", "b3"]
    a.sync.update(tick("a1"))
    b.sync.update(tick("b1"))
    await vi.advanceTimersByTimeAsync(1000)
    a.sync.update(tick("a2"))
    await vi.advanceTimersByTimeAsync(1000)
    b.sync.update(tick("b2"))
    await vi.advanceTimersByTimeAsync(1000)
    a.sync.update(tick("a3"))
    b.sync.update(tick("b3"))
    await vi.advanceTimersByTimeAsync(5000)
    expect(doneIds(server.record)).toEqual(ids)
    expect(lastStatus(a.events)).toEqual(["saved", null])
    expect(lastStatus(b.events)).toEqual(["saved", null])
  })

  it("an edit made during the save that follows a 409 is kept", async () => {
    const server = makeServer(
      {},
      {
        delays: [1000, 1000],
        rival: (srv, n) => {
          if (n === 0) srv.change({ done: { rival: true } })
        },
      },
    )
    const { sync } = await loaded(server)
    sync.update(tick("e1"))
    await vi.advanceTimersByTimeAsync(800) // PUT 1 in flight until 1300
    sync.update(tick("e2"))
    await vi.advanceTimersByTimeAsync(600) // 409 at 1300; PUT 2 runs until 2300
    expect(server.puts).toHaveLength(2)
    sync.update(tick("e3")) // during the save that follows the 409
    await vi.advanceTimersByTimeAsync(5000)
    expect(doneIds(server.record)).toEqual(["e1", "e2", "e3", "rival"])
    expect(server.puts).toHaveLength(3)
  })

  it("three 409s in a row stop, show an error, and retry later", async () => {
    const server = makeServer(
      {},
      {
        rival: (srv, n) => {
          if (n < 3) {
            srv.change({ done: { ...srv.record.done, [`x${n}`]: true } })
          }
        },
      },
    )
    const { sync, events } = await loaded(server)
    sync.update(tick("margit"))
    await vi.advanceTimersByTimeAsync(300)
    expect(server.puts).toHaveLength(3)
    expect(lastStatus(events)[0]).toBe("error")
    await vi.advanceTimersByTimeAsync(4999)
    expect(server.puts).toHaveLength(3)
    await vi.advanceTimersByTimeAsync(1)
    expect(server.puts).toHaveLength(4)
    expect(doneIds(server.record)).toEqual(["margit", "x0", "x1", "x2"])
    expect(lastStatus(events)).toEqual(["saved", null])
  })

  it("a 204 leads to a load before the next save", async () => {
    const server = makeServer({}, { failures: [{ status: 204, write: true }] })
    const { sync, events } = await loaded(server)
    sync.update(tick("margit"))
    await vi.advanceTimersByTimeAsync(300)
    expect(lastStatus(events)).toEqual(["saved", null])
    expect(calls(server)).toEqual(["GET", "PUT"])
    server.change({ done: { margit: true, rival: true } })
    const theirs = server.record.updatedAt
    sync.update(tick("godrick"))
    await vi.advanceTimersByTimeAsync(300)
    expect(calls(server)).toEqual(["GET", "PUT", "GET", "PUT"])
    expect(server.puts[1].init.headers["X-Base-Updated-At"]).toBe(theirs)
    expect(doneIds(server.record)).toEqual(["godrick", "margit", "rival"])
  })

  it("a 409 without a current record leads to a load, then a save", async () => {
    const server = makeServer({}, { failures: [{ status: 409, body: {} }] })
    const { sync } = await loaded(server)
    server.change({ done: { rival: true } })
    sync.update(tick("margit"))
    await vi.advanceTimersByTimeAsync(300)
    expect(calls(server)).toEqual(["GET", "PUT", "GET", "PUT"])
    expect(doneIds(server.record)).toEqual(["margit", "rival"])
    expect(server.puts[1].init.headers["X-Base-Updated-At"]).not.toBe("none")
  })

  it("a failed load before a save is retried like a failed save", async () => {
    const server = makeServer({}, { failures: [{ status: 204, write: true }] })
    const { sync, events } = await loaded(server)
    sync.update(tick("margit"))
    await vi.advanceTimersByTimeAsync(300) // 204: the version is unknown
    const realFetch = server.fetchFn.getMockImplementation()
    let failing = true
    server.fetchFn.mockImplementation((url, init) =>
      failing && !init?.method
        ? Promise.reject(new Error("offline"))
        : realFetch(url, init),
    )
    sync.update(tick("godrick"))
    await vi.advanceTimersByTimeAsync(300)
    expect(server.puts).toHaveLength(1)
    expect(lastStatus(events)).toEqual([
      "error",
      "Save failed: could not load (offline)",
    ])
    failing = false
    await vi.advanceTimersByTimeAsync(5000)
    expect(doneIds(server.record)).toEqual(["godrick", "margit"])
  })

  it("flush beside a running save ends with both edits stored, save lands first", async () => {
    const server = makeServer({}, { delays: [1000, 1500] })
    const { sync } = await loaded(server)
    server.change({ done: { rival: true } })
    sync.update(tick("e1"))
    await vi.advanceTimersByTimeAsync(300)
    sync.update(tick("e2"))
    sync.flush()
    await vi.advanceTimersByTimeAsync(20000)
    expect(doneIds(server.record)).toEqual(["e1", "e2", "rival"])
  })

  it("flush beside a running save ends with both edits stored, flush lands first", async () => {
    const server = makeServer({}, { delays: [3000, 50] })
    const { sync } = await loaded(server)
    server.change({ done: { rival: true } })
    sync.update(tick("e1"))
    await vi.advanceTimersByTimeAsync(300)
    sync.update(tick("e2"))
    sync.flush()
    await vi.advanceTimersByTimeAsync(20000)
    expect(doneIds(server.record)).toEqual(["e1", "e2", "rival"])
  })

  it("two flush calls on a stale tab keep the other device's ticks", async () => {
    const server = makeServer({ done: { margit: true } })
    const { sync } = await loaded(server)
    server.change({ done: { margit: true, godrick: true, rennala: true } })
    sync.update(tick("radahn"))
    sync.flush()
    sync.flush()
    await vi.advanceTimersByTimeAsync(5000)
    expect(doneIds(server.record)).toEqual([
      "godrick",
      "margit",
      "radahn",
      "rennala",
    ])
    expect(server.puts).toHaveLength(2) // the 409, then the merged save
    expect(server.puts[0].init.keepalive).toBe(true)
  })

  it("a flush after a flush that got a 409 still merges", async () => {
    const server = makeServer({ done: { margit: true } })
    const { sync } = await loaded(server)
    server.change({ done: { margit: true, godrick: true } })
    sync.update(tick("radahn"))
    await sync.flush()
    sync.update(tick("rennala"))
    await sync.flush()
    await vi.advanceTimersByTimeAsync(5000)
    expect(doneIds(server.record)).toEqual([
      "godrick",
      "margit",
      "radahn",
      "rennala",
    ])
  })

  it("typing 30 note changes during one slow save causes one more save", async () => {
    const server = makeServer({}, { delays: [5000] })
    const { sync } = await loaded(server)
    sync.update(tick("margit"))
    await vi.advanceTimersByTimeAsync(300) // PUT 1 in flight
    for (let i = 1; i <= 30; i++) {
      sync.update(note("margit", "x".repeat(i)))
      await vi.advanceTimersByTimeAsync(50)
    }
    await vi.advanceTimersByTimeAsync(20000)
    expect(server.puts).toHaveLength(2)
    expect(server.record.notes.margit).toBe("x".repeat(30))
  })

  it("a save whose reply was lost is merged when sent again", async () => {
    // The server stores PUT 1, but its reply never comes: the page aborts at 15 s.
    const server = makeServer({}, { delays: [20000] })
    const { sync, events } = await loaded(server)
    sync.update(tick("margit"))
    await vi.advanceTimersByTimeAsync(300 + 15000)
    expect(lastStatus(events)).toEqual(["error", "Save failed: timed out"])
    await vi.advanceTimersByTimeAsync(10000) // PUT 1 lands; then the retry
    expect(doneIds(server.record)).toEqual(["margit"])
    expect(server.puts).toHaveLength(3) // lost, 409 with our own edit, merged
    expect(lastStatus(events)).toEqual(["saved", null])
  })

  it("a change while the base is being loaded again does not start a second save", async () => {
    const server = makeServer({}, { failures: [{ status: 204, write: true }] })
    const { sync } = await loaded(server)
    sync.update(tick("margit"))
    await vi.advanceTimersByTimeAsync(300) // 204: version unknown
    const realFetch = server.fetchFn.getMockImplementation()
    server.fetchFn.mockImplementation((url, init) =>
      init?.method
        ? realFetch(url, init)
        : new Promise(resolve =>
            setTimeout(() => resolve(realFetch(url, init)), 1000),
          ),
    )
    sync.update(tick("godrick"))
    await vi.advanceTimersByTimeAsync(300) // the GET starts
    sync.update(tick("rennala"))
    await vi.advanceTimersByTimeAsync(600) // timer for rennala; GET still running
    expect(server.puts).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(5000)
    expect(server.puts).toHaveLength(2)
    expect(doneIds(server.record)).toEqual(["godrick", "margit", "rennala"])
  })

  it("409s with another failure between them are not 'in a row'", async () => {
    const server = makeServer(
      {},
      {
        failures: [undefined, 500, undefined, 500],
        rival: (srv, n) => {
          if (n % 2 === 0 && n < 5) {
            srv.change({ done: { ...srv.record.done, [`x${n}`]: true } })
          }
        },
      },
    )
    const { sync, events } = await loaded(server)
    sync.update(tick("margit"))
    await vi.advanceTimersByTimeAsync(300 + 5000 + 15000)
    expect(server.puts).toHaveLength(6)
    expect(lastStatus(events)).toEqual(["saved", null])
    expect(doneIds(server.record)).toEqual(["margit", "x0", "x2", "x4"])
  })

  it("a flush whose reload fails shows the error and is retried", async () => {
    const server = makeServer({}, { failures: [{ status: 204, write: true }] })
    const { sync, events } = await loaded(server)
    sync.update(tick("margit"))
    await vi.advanceTimersByTimeAsync(300) // 204: version unknown
    const realFetch = server.fetchFn.getMockImplementation()
    server.fetchFn.mockImplementation((url, init) =>
      init?.method
        ? realFetch(url, init)
        : Promise.reject(new Error("offline")),
    )
    sync.update(tick("godrick"))
    await sync.flush() // the reload fails
    expect(lastStatus(events)[0]).toBe("error")
    server.fetchFn.mockImplementation(realFetch)
    await vi.advanceTimersByTimeAsync(5000)
    expect(doneIds(server.record)).toEqual(["godrick", "margit"])
  })
})

// Spec 52: a failed first load is retried, a tab you come back to is refreshed.

// Makes GET answers follow a script, one entry per GET in call order (later
// GETs answer at once): "fail" rejects, "hang" never answers, a number is how
// many ms an answer takes. The answer is the record as it was when the GET
// started, like a real request. PUTs go to the fake server unchanged.
function scriptGets(server, script) {
  const real = server.fetchFn.getMockImplementation()
  let n = 0
  server.fetchFn.mockImplementation((url, init) => {
    if (init?.method) return real(url, init)
    const step = script[n++] ?? 0
    const snapshot = server.record
    if (step === "hang") return new Promise(() => {})
    return new Promise((resolve, reject) => {
      const answer = () =>
        step === "fail"
          ? reject(new Error("offline"))
          : resolve(reply(200, snapshot))
      if (step === "fail" || step === 0) answer()
      else setTimeout(answer, step)
    })
  })
}

const getCount = server =>
  server.fetchFn.mock.calls.filter(call => !call[1]?.method).length

describe("failed first load (spec 52)", () => {
  const LOAD_ERROR = "Could not load progress: offline"

  it("retries after 5 s, then 15 s, and clears the error when a load works", async () => {
    const server = makeServer({ done: { margit: true } })
    scriptGets(server, ["fail", "fail"])
    const { sync, events } = setup(server)
    await sync.load()
    expect(lastStatus(events)).toEqual(["error", LOAD_ERROR])
    await vi.advanceTimersByTimeAsync(4999)
    expect(getCount(server)).toBe(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(getCount(server)).toBe(2)
    expect(lastStatus(events)).toEqual(["error", LOAD_ERROR])
    expect(events.states).toEqual([])
    await vi.advanceTimersByTimeAsync(14999)
    expect(getCount(server)).toBe(2)
    expect(lastStatus(events)).toEqual(["error", LOAD_ERROR])
    await vi.advanceTimersByTimeAsync(1)
    expect(getCount(server)).toBe(3)
    expect(lastStatus(events)).toEqual(["idle", null])
    expect(doneIds(sync.getState())).toEqual(["margit"])
    expect(events.states).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(200000)
    expect(getCount(server)).toBe(3)
  })

  it("then keeps trying every 60 s", async () => {
    const server = makeServer({})
    scriptGets(server, ["fail", "fail", "fail", "fail", "fail"])
    const { sync } = setup(server)
    await sync.load()
    await vi.advanceTimersByTimeAsync(5000 + 15000) // gets 2 and 3
    expect(getCount(server)).toBe(3)
    await vi.advanceTimersByTimeAsync(59999)
    expect(getCount(server)).toBe(3)
    await vi.advanceTimersByTimeAsync(1) // get 4
    expect(getCount(server)).toBe(4)
    await vi.advanceTimersByTimeAsync(60000) // get 5
    expect(getCount(server)).toBe(5)
    await vi.advanceTimersByTimeAsync(60000) // get 6 works
    expect(getCount(server)).toBe(6)
    await vi.advanceTimersByTimeAsync(200000)
    expect(getCount(server)).toBe(6)
  })

  it("a load that times out is retried too", async () => {
    const server = makeServer({ done: { margit: true } })
    scriptGets(server, ["hang"])
    const { sync, events } = setup(server)
    sync.load()
    await vi.advanceTimersByTimeAsync(15000)
    expect(lastStatus(events)).toEqual([
      "error",
      "Could not load progress: timed out",
    ])
    await vi.advanceTimersByTimeAsync(5000)
    expect(lastStatus(events)).toEqual(["idle", null])
    expect(doneIds(sync.getState())).toEqual(["margit"])
  })

  it("an online event between delays loads once and cancels the timer", async () => {
    const server = makeServer({ done: { margit: true } })
    scriptGets(server, ["fail"])
    const { sync, events } = setup(server)
    await sync.load()
    await vi.advanceTimersByTimeAsync(1000)
    await sync.retryNow()
    expect(getCount(server)).toBe(2)
    expect(lastStatus(events)).toEqual(["idle", null])
    await vi.advanceTimersByTimeAsync(200000)
    expect(getCount(server)).toBe(2)
  })

  it("the page becoming visible loads at once too", async () => {
    const server = makeServer({ done: { margit: true } })
    scriptGets(server, ["fail"])
    const { sync, events } = setup(server)
    await sync.load()
    await vi.advanceTimersByTimeAsync(1000)
    await sync.becameVisible()
    expect(getCount(server)).toBe(2)
    expect(lastStatus(events)).toEqual(["idle", null])
    await vi.advanceTimersByTimeAsync(200000)
    expect(getCount(server)).toBe(2)
  })

  it("never runs two loads at once", async () => {
    const server = makeServer({})
    scriptGets(server, ["fail", 3000])
    const { sync } = setup(server)
    await sync.load()
    await vi.advanceTimersByTimeAsync(5000) // retry starts, takes 3 s
    expect(getCount(server)).toBe(2)
    await sync.retryNow()
    await sync.becameVisible()
    expect(getCount(server)).toBe(2)
    await vi.advanceTimersByTimeAsync(3000)
    expect(getCount(server)).toBe(2)
  })

  it("an online event during the first load starts no second load", async () => {
    const server = makeServer({})
    scriptGets(server, [3000])
    const { sync } = setup(server)
    const loading = sync.load()
    await sync.retryNow()
    await sync.becameVisible()
    expect(getCount(server)).toBe(1)
    await vi.advanceTimersByTimeAsync(3000)
    await loading
    expect(getCount(server)).toBe(1)
  })

  it("a failed retry after an online event goes on to the next delay", async () => {
    const server = makeServer({})
    scriptGets(server, ["fail", "fail"])
    const { sync } = setup(server)
    await sync.load()
    await sync.retryNow() // fails again
    expect(getCount(server)).toBe(2)
    await vi.advanceTimersByTimeAsync(14999)
    expect(getCount(server)).toBe(2)
    await vi.advanceTimersByTimeAsync(1)
    expect(getCount(server)).toBe(3)
  })

  it("stop() cancels the timer", async () => {
    const server = makeServer({})
    scriptGets(server, ["fail"])
    const { sync } = setup(server)
    await sync.load()
    sync.stop()
    await vi.advanceTimersByTimeAsync(200000)
    await sync.retryNow()
    await sync.becameVisible()
    expect(getCount(server)).toBe(1)
  })

  it("stop() during a retry ignores its answer and plans no more", async () => {
    const server = makeServer({ done: { margit: true } })
    scriptGets(server, ["fail", 1000, "fail"])
    const { sync, events } = setup(server)
    await sync.load()
    await vi.advanceTimersByTimeAsync(5000)
    sync.stop()
    await vi.advanceTimersByTimeAsync(200000)
    expect(getCount(server)).toBe(2)
    expect(events.states).toEqual([])
  })

  it("a tick before the load works is dropped here (the page hides the controls then); after it they save", async () => {
    const server = makeServer({})
    scriptGets(server, ["fail"])
    const { sync } = setup(server)
    await sync.load()
    sync.update(tick("margit"))
    await vi.advanceTimersByTimeAsync(300)
    expect(server.puts).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(5000)
    sync.update(tick("godrick"))
    await vi.advanceTimersByTimeAsync(300)
    expect(doneIds(server.record)).toEqual(["godrick"])
  })

  it("a first load that works leaves the error text alone", async () => {
    const server = makeServer({})
    const { sync, events } = setup(server)
    await sync.load()
    expect(events.statuses).toEqual([["idle", undefined]])
  })
})

describe("refresh on coming back (spec 52)", () => {
  const loaded = async (server, opts) => {
    const ctx = setup(server, opts)
    await ctx.sync.load()
    return ctx
  }
  const other = ids => ({ done: Object.fromEntries(ids.map(id => [id, true])) })

  it("after 31 s shows the other device's tick, without a status change", async () => {
    const server = makeServer({})
    const { sync, events } = await loaded(server)
    const statusCount = events.statuses.length
    server.change(other(["godrick"]))
    await vi.advanceTimersByTimeAsync(31000)
    await sync.becameVisible()
    expect(getCount(server)).toBe(2)
    expect(doneIds(sync.getState())).toEqual(["godrick"])
    expect(events.states).toHaveLength(2)
    expect(events.statuses).toHaveLength(statusCount)
    // it is the new base: a save goes out with the new version
    sync.update(tick("margit"))
    await vi.advanceTimersByTimeAsync(300)
    expect(server.puts).toHaveLength(1)
    expect(doneIds(server.record)).toEqual(["godrick", "margit"])
  })

  it("does nothing after 10 s, or at exactly 30 s", async () => {
    const server = makeServer({})
    const { sync } = await loaded(server)
    server.change(other(["godrick"]))
    await vi.advanceTimersByTimeAsync(10000)
    await sync.becameVisible()
    await vi.advanceTimersByTimeAsync(20000)
    await sync.becameVisible()
    expect(getCount(server)).toBe(1)
    expect(doneIds(sync.getState())).toEqual([])
    await vi.advanceTimersByTimeAsync(1)
    await sync.becameVisible()
    expect(getCount(server)).toBe(2)
    expect(doneIds(sync.getState())).toEqual(["godrick"])
  })

  it("a refresh or a save starts the 30 s count again", async () => {
    const server = makeServer({})
    const { sync } = await loaded(server)
    await vi.advanceTimersByTimeAsync(31000)
    await sync.becameVisible() // refresh
    await vi.advanceTimersByTimeAsync(20000)
    await sync.becameVisible()
    expect(getCount(server)).toBe(2)
    sync.update(tick("margit"))
    await vi.advanceTimersByTimeAsync(300) // save
    await vi.advanceTimersByTimeAsync(25000)
    await sync.becameVisible()
    expect(getCount(server)).toBe(2)
    await vi.advanceTimersByTimeAsync(6000)
    await sync.becameVisible()
    expect(getCount(server)).toBe(3)
  })

  it("works without a key (read-only page)", async () => {
    const server = makeServer({})
    const { sync } = await loaded(server, { key: null })
    server.change(other(["godrick"]))
    await vi.advanceTimersByTimeAsync(31000)
    await sync.becameVisible()
    expect(doneIds(sync.getState())).toEqual(["godrick"])
  })

  it("with unsent edits it sends and does not load", async () => {
    const server = makeServer({}, { failures: [500] })
    const { sync } = await loaded(server)
    sync.update(tick("margit"))
    await vi.advanceTimersByTimeAsync(300) // fails, retry waits 5 s
    await vi.advanceTimersByTimeAsync(31000 - 300)
    await vi.advanceTimersByTimeAsync(0)
    expect(server.puts).toHaveLength(2) // the 5 s retry has worked already
    sync.update(tick("godrick"))
    await sync.becameVisible() // edit waiting for its debounce
    expect(server.puts).toHaveLength(3)
    expect(getCount(server)).toBe(1)
    expect(doneIds(server.record)).toEqual(["godrick", "margit"])
  })

  it("does not load while a save is in flight", async () => {
    const server = makeServer({}, { delays: [2000] })
    const { sync } = await loaded(server)
    await vi.advanceTimersByTimeAsync(31000)
    sync.update(tick("margit"))
    await vi.advanceTimersByTimeAsync(300) // PUT in flight
    await sync.becameVisible()
    expect(getCount(server)).toBe(1)
  })

  it("does not start a second refresh while one runs", async () => {
    const server = makeServer({})
    const { sync } = await loaded(server)
    scriptGets(server, [5000])
    await vi.advanceTimersByTimeAsync(31000)
    sync.becameVisible()
    sync.becameVisible()
    await vi.advanceTimersByTimeAsync(5000)
    expect(getCount(server)).toBe(2)
  })

  it("keeps an edit made during a slow refresh and saves it", async () => {
    const server = makeServer({})
    const { sync } = await loaded(server)
    server.change(other(["godrick"]))
    scriptGets(server, [200])
    await vi.advanceTimersByTimeAsync(31000)
    sync.becameVisible()
    await vi.advanceTimersByTimeAsync(50)
    sync.update(tick("margit")) // its save would start at +350
    expect(doneIds(sync.getState())).toEqual(["margit"])
    await vi.advanceTimersByTimeAsync(150) // answer lands
    expect(doneIds(sync.getState())).toEqual(["godrick", "margit"])
    await vi.advanceTimersByTimeAsync(1000)
    expect(server.puts).toHaveLength(1)
    expect(doneIds(server.record)).toEqual(["godrick", "margit"])
  })

  it("a save that starts during a refresh makes its answer ignored", async () => {
    const server = makeServer({})
    const { sync, events } = await loaded(server)
    scriptGets(server, [2000]) // answers with the record as it is now (empty)
    await vi.advanceTimersByTimeAsync(31000)
    sync.becameVisible()
    sync.update(tick("margit"))
    await vi.advanceTimersByTimeAsync(300) // save starts and lands
    expect(doneIds(server.record)).toEqual(["margit"])
    await vi.advanceTimersByTimeAsync(2000) // old answer arrives
    expect(doneIds(sync.getState())).toEqual(["margit"])
    expect(lastStatus(events)).toEqual(["saved", null])
    // the next save is based on the saved version, so it is accepted
    sync.update(tick("godrick"))
    await vi.advanceTimersByTimeAsync(300)
    expect(server.puts).toHaveLength(2)
    expect(doneIds(server.record)).toEqual(["godrick", "margit"])
    expect(events.statuses.some(([s]) => s === "error")).toBe(false)
  })

  it("an answer after a save started and finished does not undo it", async () => {
    const server = makeServer({ done: { margit: true } })
    const { sync } = await loaded(server)
    scriptGets(server, [5000])
    await vi.advanceTimersByTimeAsync(31000)
    sync.becameVisible()
    sync.update({ type: "done", id: "margit", value: false })
    await vi.advanceTimersByTimeAsync(300)
    expect(doneIds(server.record)).toEqual([])
    await vi.advanceTimersByTimeAsync(5000)
    expect(doneIds(sync.getState())).toEqual([])
  })

  it("a failed refresh changes nothing", async () => {
    const server = makeServer({ done: { margit: true } })
    const { sync, events } = await loaded(server)
    scriptGets(server, ["fail"])
    const statuses = events.statuses.length
    const states = events.states.length
    await vi.advanceTimersByTimeAsync(31000)
    await sync.becameVisible()
    expect(getCount(server)).toBe(2)
    expect(events.statuses).toHaveLength(statuses)
    expect(events.states).toHaveLength(states)
    expect(doneIds(sync.getState())).toEqual(["margit"])
    // and it can try again the next time
    await sync.becameVisible()
    expect(getCount(server)).toBe(3)
    // a refresh that times out is ignored too
    scriptGets(server, ["hang"])
    sync.becameVisible()
    await vi.advanceTimersByTimeAsync(15000)
    expect(events.statuses).toHaveLength(statuses)
    sync.update(tick("godrick"))
    await vi.advanceTimersByTimeAsync(300)
    expect(doneIds(server.record)).toEqual(["godrick", "margit"])
  })

  it("an answer after stop() is ignored", async () => {
    const server = makeServer({})
    const { sync, events } = await loaded(server)
    scriptGets(server, [1000])
    server.change(other(["godrick"]))
    await vi.advanceTimersByTimeAsync(31000)
    sync.becameVisible()
    sync.stop()
    await vi.advanceTimersByTimeAsync(1000)
    expect(events.states).toHaveLength(1)
  })

  it("does not move back to an older record", async () => {
    const server = makeServer({})
    const { sync } = await loaded(server)
    const oldRecord = server.record
    server.change(other(["godrick"]))
    sync.update(tick("margit"))
    await vi.advanceTimersByTimeAsync(300) // 409, merge, save
    expect(doneIds(server.record)).toEqual(["godrick", "margit"])
    server.fetchFn.mockImplementation((url, init) =>
      init?.method
        ? Promise.reject(new Error("unused"))
        : Promise.resolve(
            reply(200, { ...oldRecord, updatedAt: "2000-01-01T00:00:00.000Z" }),
          ),
    )
    await vi.advanceTimersByTimeAsync(31000)
    await sync.becameVisible()
    expect(doneIds(sync.getState())).toEqual(["godrick", "margit"])
  })

  it("does nothing before the first load is done", async () => {
    const server = makeServer({})
    scriptGets(server, [3000])
    const { sync } = setup(server)
    const loading = sync.load()
    await vi.advanceTimersByTimeAsync(31000)
    await sync.becameVisible()
    expect(getCount(server)).toBe(1)
    await loading
  })
})
