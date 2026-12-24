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
// (in call order): a number is a status, "network" rejects.
function makeServer(record = {}, { delays = [], failures = [] } = {}) {
  const server = {
    record,
    gets: 0,
    puts: [],
    fetchFn: vi.fn((url, init) => {
      if (!init || !init.method) {
        server.gets++
        return Promise.resolve(reply(200, server.record))
      }
      const n = server.puts.length
      const body = JSON.parse(init.body)
      server.puts.push({ url, init, body })
      const failure = failures[n]
      const delay = delays[n] ?? 0
      return new Promise((resolve, reject) => {
        const finish = () => {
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
    expect(server.fetchFn).toHaveBeenCalledWith(SAVE_URL)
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

// Known faults, pinned with the behaviour we want. Each is an `it.fails`: it
// passes while the fault exists. When the fix lands (spec 48 or 51), the test
// starts failing; change `it.fails` to `it` then.
describe("known faults", () => {
  // Fixed in spec 48.
  it.fails("a slow first save does not overwrite a later one", async () => {
    const server = makeServer({}, { delays: [5000, 50] })
    const { sync } = setup(server)
    await sync.load()
    sync.update(tick("margit"))
    await vi.advanceTimersByTimeAsync(300) // PUT 1 starts, takes 5 s
    sync.update(tick("godrick"))
    await vi.advanceTimersByTimeAsync(300) // PUT 2 starts, takes 50 ms
    await vi.advanceTimersByTimeAsync(10000)
    expect(doneIds(server.record)).toEqual(["godrick", "margit"])
  })

  // Fixed in spec 48.
  it.fails("a failed save is sent again, even on page hide", async () => {
    const server = makeServer({}, { failures: [500] })
    const { sync } = setup(server)
    await sync.load()
    sync.update(tick("margit"))
    await vi.advanceTimersByTimeAsync(300) // PUT 1 fails
    await sync.flush() // page hide
    await vi.advanceTimersByTimeAsync(10000)
    expect(server.puts.length).toBeGreaterThanOrEqual(2)
    expect(doneIds(server.record)).toEqual(["margit"])
  })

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
