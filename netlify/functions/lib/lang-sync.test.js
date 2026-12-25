import { readFileSync } from "node:fs"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

// The Spanish tracker is plain HTML served as-is, so its load and save code is
// pulled out of the page between `// sync:begin` and `// sync:end` markers.
const html = readFileSync(
  new URL("../../../public/lang/index.html", import.meta.url),
  "utf8",
)

function load() {
  const start = html.indexOf("// sync:begin")
  const end = html.indexOf("// sync:end")
  expect(start).toBeGreaterThan(-1)
  expect(end).toBeGreaterThan(start)
  const code = html.slice(start, end)
  return new Function(`${code}; return createLangSync`)()
}

const KEY = "spanish-plan-v1"

function memoryStorage(initial = {}) {
  const data = { ...initial }
  return {
    data,
    getItem: k => (k in data ? data[k] : null),
    setItem: (k, v) => {
      data[k] = String(v)
    },
  }
}

function reply(body) {
  return { ok: true, status: 200, json: async () => body }
}

// A fake server. A GET reads the record when it is sent and the answer arrives
// after `getDelay`; a POST lands on the record after `postDelays` (one entry per
// POST, in the order they are sent; the last one repeats).
function fakeServer({
  record,
  getDelay = 0,
  postDelays = [0],
  getFails = false,
  hangs = false,
}) {
  const server = { record, posts: [], keepalives: [], gets: 0, signals: [] }
  server.fetchFn = vi.fn((url, init = {}) => {
    expect(url).toBe("/api/progress?plan=spanish")
    server.signals.push(init.signal)
    if (hangs) return new Promise(() => {})
    if (init.method === "POST") {
      const body = JSON.parse(init.body)
      const n = server.posts.length
      server.posts.push(body)
      server.keepalives.push(init.keepalive === true)
      const delay = postDelays[Math.min(n, postDelays.length - 1)]
      return new Promise((resolve, reject) => {
        if (server.postFails) return reject(new Error("offline"))
        setTimeout(() => {
          server.record = body
          resolve(reply({ ok: true }))
        }, delay)
      })
    }
    server.gets++
    if (getFails) return Promise.reject(new Error("offline"))
    const snapshot = structuredClone(server.record)
    return new Promise(resolve =>
      setTimeout(() => resolve(reply(snapshot)), getDelay),
    )
  })
  return server
}

function make({ server, storage = memoryStorage() }) {
  const states = []
  const sync = load()({
    fetchFn: server.fetchFn,
    storage,
    onState: s => states.push(structuredClone(s)),
  })
  return { sync, storage, states }
}

const tick = ms => vi.advanceTimersByTimeAsync(ms)

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe("start", () => {
  it("shows the phone copy first, then the server copy", async () => {
    const storage = memoryStorage({
      [KEY]: JSON.stringify({ checked: { "w1a-d0": 1 }, start: "2026-11-09" }),
    })
    const server = fakeServer({
      record: { checked: { "w1a-d1": 1 }, start: "2026-11-16" },
      getDelay: 300,
    })
    const { sync, states } = make({ server, storage })
    sync.start()
    expect(states).toEqual([{ checked: { "w1a-d0": 1 }, start: "2026-11-09" }])
    await tick(300)
    expect(states).toHaveLength(2)
    expect(states[1]).toEqual({ checked: { "w1a-d1": 1 }, start: "2026-11-16" })
    expect(sync.getState()).toEqual(states[1])
    expect(JSON.parse(storage.data[KEY])).toEqual(states[1])
  })

  it("starts from the default plan when nothing is saved", async () => {
    const server = fakeServer({ record: null, getDelay: 10 })
    const { sync, states } = make({ server })
    sync.start()
    expect(states).toEqual([{ checked: {}, start: "2026-11-02" }])
    await tick(10)
    // a null answer is not a record: nothing changes
    expect(states).toHaveLength(1)
  })

  it("ignores damaged JSON on the phone", () => {
    const storage = memoryStorage({ [KEY]: "{not json" })
    const server = fakeServer({ record: {}, getDelay: 1000 })
    const { sync, states } = make({ server, storage })
    sync.start()
    expect(states).toEqual([{ checked: {}, start: "2026-11-02" }])
    expect(sync.getState()).toEqual({ checked: {}, start: "2026-11-02" })
  })

  it("ignores a phone copy that is not an object", () => {
    const storage = memoryStorage({ [KEY]: "5" })
    const server = fakeServer({ record: {}, getDelay: 1000 })
    const { sync } = make({ server, storage })
    sync.start()
    expect(sync.getState()).toEqual({ checked: {}, start: "2026-11-02" })
  })

  it("ignores a storage that throws", async () => {
    const storage = {
      getItem: () => {
        throw new Error("blocked")
      },
      setItem: () => {
        throw new Error("blocked")
      },
    }
    const server = fakeServer({
      record: { checked: { "w1a-d0": 1 }, start: "2026-11-09" },
      getDelay: 100,
    })
    const { sync, states } = make({ server, storage })
    sync.start()
    expect(states[0]).toEqual({ checked: {}, start: "2026-11-02" })
    await tick(100)
    expect(sync.getState().checked).toEqual({ "w1a-d0": 1 })
    sync.setMark("w1a-d1", true)
    await tick(500)
    expect(server.posts).toHaveLength(1)
  })

  it("works with no storage at all", async () => {
    const server = fakeServer({
      record: { checked: { "w1a-d0": 1 }, start: "2026-11-09" },
      getDelay: 100,
    })
    const states = []
    const sync = load()({
      fetchFn: server.fetchFn,
      storage: null,
      onState: s => states.push(structuredClone(s)),
    })
    sync.start()
    await tick(100)
    sync.setMark("w1a-d1", true)
    await tick(500)
    expect(states).toHaveLength(2)
    expect(server.posts).toEqual([
      { checked: { "w1a-d0": 1, "w1a-d1": 1 }, start: "2026-11-09" },
    ])
  })

  it("keeps the phone copy when the GET fails", async () => {
    const storage = memoryStorage({
      [KEY]: JSON.stringify({ checked: { "w1a-d0": 1 }, start: "2026-11-09" }),
    })
    const server = fakeServer({ record: {}, getFails: true })
    const { sync, states } = make({ server, storage })
    sync.start()
    await tick(1000)
    expect(states).toHaveLength(1)
    expect(sync.getState()).toEqual({
      checked: { "w1a-d0": 1 },
      start: "2026-11-09",
    })
  })

  it("keeps the phone copy when the GET answers with an error", async () => {
    const storage = memoryStorage({
      [KEY]: JSON.stringify({ checked: { "w1a-d0": 1 }, start: "2026-11-09" }),
    })
    const fetchFn = vi.fn(async () => ({
      ok: false,
      status: 401,
      json: async () => ({}),
    }))
    const sync = load()({ fetchFn, storage, onState() {} })
    sync.start()
    await tick(1000)
    expect(sync.getState().checked).toEqual({ "w1a-d0": 1 })
  })
})

describe("marking", () => {
  it("sends one POST with all marks made inside 500 ms", async () => {
    const server = fakeServer({ record: { checked: {}, start: "2026-11-02" } })
    const { sync, storage } = make({ server })
    sync.start()
    await tick(0)
    sync.setMark("w1a-d0", true)
    await tick(200)
    sync.setMark("w1a-d1", true)
    await tick(200)
    sync.setMark("w1a-d2", true)
    await tick(499)
    expect(server.posts).toHaveLength(0)
    await tick(1)
    expect(server.posts).toEqual([
      {
        checked: { "w1a-d0": 1, "w1a-d1": 1, "w1a-d2": 1 },
        start: "2026-11-02",
      },
    ])
    expect(JSON.parse(storage.data[KEY]).checked).toEqual(
      server.posts[0].checked,
    )
  })

  it("writes the phone copy at once", () => {
    const server = fakeServer({ record: {}, getDelay: 5000 })
    const { sync, storage } = make({ server })
    sync.setMark("w1a-d0", true)
    expect(JSON.parse(storage.data[KEY]).checked).toEqual({ "w1a-d0": 1 })
    expect(server.posts).toHaveLength(0)
  })

  it("removes the key when a mark is taken off", async () => {
    const server = fakeServer({ record: { checked: {}, start: "2026-11-02" } })
    const { sync } = make({ server })
    sync.start()
    await tick(0)
    sync.setMark("w1a-d0", true)
    sync.setMark("w1a-d1", true)
    sync.setMark("w1a-d0", false)
    await tick(500)
    expect(server.posts).toHaveLength(1)
    expect(server.posts[0].checked).toEqual({ "w1a-d1": 1 })
    expect("w1a-d0" in server.posts[0].checked).toBe(false)
  })

  it("setStart saves the date, and falls back to the default for empty", async () => {
    const server = fakeServer({ record: { checked: {}, start: "2026-11-02" } })
    const { sync } = make({ server })
    sync.start()
    await tick(0)
    sync.setStart("2026-12-01")
    await tick(500)
    expect(server.posts.at(-1).start).toBe("2026-12-01")
    sync.setStart("")
    await tick(500)
    expect(server.posts.at(-1).start).toBe("2026-11-02")
    expect(sync.getState().start).toBe("2026-11-02")
  })

  it("clearMarks empties the marks, keeps the start, and saves", async () => {
    const server = fakeServer({ record: { checked: {}, start: "2026-11-02" } })
    const { sync, storage } = make({ server })
    sync.start()
    await tick(0)
    sync.setStart("2026-12-01")
    sync.setMark("w1a-d0", true)
    sync.clearMarks()
    await tick(500)
    expect(server.posts).toEqual([{ checked: {}, start: "2026-12-01" }])
    expect(JSON.parse(storage.data[KEY])).toEqual({
      checked: {},
      start: "2026-12-01",
    })
  })

  it("sends the POST as JSON with the login cookie", async () => {
    const server = fakeServer({ record: {} })
    const { sync } = make({ server })
    sync.setMark("w1a-d0", true)
    await tick(500)
    const [, init] = server.fetchFn.mock.calls.at(-1)
    expect(init.method).toBe("POST")
    expect(init.headers).toEqual({ "Content-Type": "application/json" })
    expect(init.credentials).toBe("same-origin")
  })

  it("keeps the mark on the phone when the POST fails", async () => {
    const server = fakeServer({ record: { checked: {}, start: "2026-11-02" } })
    server.postFails = true
    const { sync, storage } = make({ server })
    sync.start()
    await tick(0)
    sync.setMark("w1a-d0", true)
    await tick(500)
    expect(JSON.parse(storage.data[KEY]).checked).toEqual({ "w1a-d0": 1 })
    expect(sync.getState().checked).toEqual({ "w1a-d0": 1 })
  })

  // TODAY: a mark whose POST failed is gone after a new start() that reads the
  // server. Specs/56-lang-page-unsent-marks-survive.md changes this rule; do
  // not change it before that. (draft-lang-offline-marks)
  it("today, see draft-lang-offline-marks: an unsent mark is gone after a new start", async () => {
    const storage = memoryStorage()
    const server = fakeServer({ record: { checked: {}, start: "2026-11-02" } })
    server.postFails = true
    const first = make({ server, storage })
    first.sync.start()
    await tick(0)
    first.sync.setMark("w1a-d0", true)
    await tick(500)
    expect(JSON.parse(storage.data[KEY]).checked).toEqual({ "w1a-d0": 1 })

    server.postFails = false
    const second = make({ server, storage })
    second.sync.start()
    expect(second.sync.getState().checked).toEqual({ "w1a-d0": 1 }) // phone copy
    await tick(10)
    expect(second.sync.getState().checked).toEqual({})
    expect(JSON.parse(storage.data[KEY]).checked).toEqual({})
  })
})

describe("saves in order", () => {
  it("a slow first POST does not overwrite a later, faster one", async () => {
    const server = fakeServer({
      record: { checked: {}, start: "2026-11-02" },
      postDelays: [5000, 0],
    })
    const { sync } = make({ server })
    sync.start()
    await tick(0)
    sync.setMark("w1a-d0", true)
    await tick(500) // POST 1 is sent, takes 5 s
    sync.setMark("w1a-d1", true)
    await tick(500) // POST 2 waits for POST 1
    expect(server.posts).toHaveLength(1)
    await tick(10000)
    expect(server.posts).toHaveLength(2)
    expect(server.record.checked).toEqual({ "w1a-d0": 1, "w1a-d1": 1 })
  })

  it("five marks during one slow POST give one more POST with all of them", async () => {
    const server = fakeServer({
      record: { checked: {}, start: "2026-11-02" },
      postDelays: [3000, 0],
    })
    const { sync } = make({ server })
    sync.start()
    await tick(0)
    sync.setMark("w1a-d0", true)
    await tick(500)
    expect(server.posts).toHaveLength(1)
    for (const d of [1, 2, 3, 4, 5]) {
      sync.setMark(`w1a-d${d}`, true)
      await tick(100)
    }
    expect(server.posts).toHaveLength(1)
    await tick(5000)
    expect(server.posts).toHaveLength(2)
    expect(server.posts[1].checked).toEqual({
      "w1a-d0": 1,
      "w1a-d1": 1,
      "w1a-d2": 1,
      "w1a-d3": 1,
      "w1a-d4": 1,
      "w1a-d5": 1,
    })
    await tick(5000)
    expect(server.posts).toHaveLength(2)
  })

  it("after a failed POST the next mark sends both marks", async () => {
    const server = fakeServer({ record: { checked: {}, start: "2026-11-02" } })
    server.postFails = true
    const { sync } = make({ server })
    sync.start()
    await tick(0)
    sync.setMark("w1a-d0", true)
    await tick(500)
    expect(server.posts).toHaveLength(1)
    await tick(60000) // nothing is retried
    expect(server.posts).toHaveLength(1)
    server.postFails = false
    sync.setMark("w1a-d1", true)
    await tick(500)
    expect(server.posts).toHaveLength(2)
    expect(server.posts[1].checked).toEqual({ "w1a-d0": 1, "w1a-d1": 1 })
    await tick(10)
    expect(server.record.checked).toEqual({ "w1a-d0": 1, "w1a-d1": 1 })
  })
})

describe("flush", () => {
  async function started(opts = {}) {
    const server = fakeServer({
      record: { checked: {}, start: "2026-11-02" },
      ...opts,
    })
    const made = make({ server })
    made.sync.start()
    await tick(0)
    return { server, ...made }
  }

  it("inside the 500 ms sends once with keepalive, and the timer does not send again", async () => {
    const { server, sync } = await started()
    sync.setMark("w1a-d0", true)
    await tick(200)
    sync.flush()
    expect(server.posts).toEqual([
      { checked: { "w1a-d0": 1 }, start: "2026-11-02" },
    ])
    expect(server.keepalives).toEqual([true])
    await tick(5000)
    expect(server.posts).toHaveLength(1)
  })

  it("twice sends once", async () => {
    const { server, sync } = await started({ postDelays: [1000] })
    sync.setMark("w1a-d0", true)
    sync.flush()
    sync.flush()
    await tick(5000)
    expect(server.posts).toHaveLength(1)
  })

  it("with nothing new sends nothing", async () => {
    const { server, sync } = await started()
    sync.flush()
    expect(server.posts).toHaveLength(0)
    sync.setMark("w1a-d0", true)
    await tick(500)
    expect(server.posts).toHaveLength(1)
    await tick(100)
    sync.flush()
    await tick(5000)
    expect(server.posts).toHaveLength(1)
  })

  it("normal sends do not use keepalive", async () => {
    const { server, sync } = await started()
    sync.setMark("w1a-d0", true)
    await tick(500)
    expect(server.keepalives).toEqual([false])
  })

  it("during a slow POST sends the newer state, and the server ends with the newest when the slow POST lands last", async () => {
    const { server, sync } = await started({ postDelays: [5000, 0, 0] })
    sync.setMark("w1a-d0", true)
    await tick(500) // POST 1 in flight, lands at 5500
    sync.setMark("w1a-d1", true)
    sync.flush() // POST 2, keepalive, lands at once
    expect(server.posts).toHaveLength(2)
    expect(server.posts[1].checked).toEqual({ "w1a-d0": 1, "w1a-d1": 1 })
    expect(server.keepalives).toEqual([false, true])
    await tick(10)
    expect(server.record.checked).toEqual({ "w1a-d0": 1, "w1a-d1": 1 })
    await tick(5000) // POST 1 lands last and puts the older state on the server
    // both ended, the page is alive: the newest is sent once more
    expect(server.posts).toHaveLength(3)
    expect(server.keepalives[2]).toBe(false)
    await tick(10)
    expect(server.record.checked).toEqual({ "w1a-d0": 1, "w1a-d1": 1 })
    await tick(10000)
    expect(server.posts).toHaveLength(3)
  })

  it("a mark made after a flush is sent when the flush POST ends", async () => {
    const { server, sync } = await started({ postDelays: [2000, 0] })
    sync.setMark("w1a-d0", true)
    sync.flush()
    sync.setMark("w1a-d1", true)
    await tick(1000)
    expect(server.posts).toHaveLength(1)
    await tick(2000)
    expect(server.posts).toHaveLength(2)
    expect(server.record.checked).toEqual({ "w1a-d0": 1, "w1a-d1": 1 })
  })
})

describe("15 s limit", () => {
  it("aborts a POST with no answer, and the next mark sends the whole state", async () => {
    const server = fakeServer({
      record: { checked: {}, start: "2026-11-02" },
    })
    const { sync } = make({ server })
    sync.start()
    await tick(0)
    server.hangPosts = true
    const realFetch = server.fetchFn.getMockImplementation()
    server.fetchFn.mockImplementation((url, init = {}) => {
      if (server.hangPosts && init.method === "POST") {
        server.posts.push(JSON.parse(init.body))
        server.signals.push(init.signal)
        return new Promise(() => {})
      }
      return realFetch(url, init)
    })
    sync.setMark("w1a-d0", true)
    await tick(500)
    const signal = server.signals.at(-1)
    expect(signal.aborted).toBe(false)
    sync.setMark("w1a-d1", true) // waits: one POST at a time
    await tick(14000)
    expect(server.posts).toHaveLength(1)
    await tick(1000) // 15 s after the send
    expect(signal.aborted).toBe(true)
    // the failed POST ended, so the waiting mark goes out
    expect(server.posts).toHaveLength(2)
    expect(server.posts[1].checked).toEqual({ "w1a-d0": 1, "w1a-d1": 1 })
  })

  it("aborts a GET with no answer and keeps the phone copy", async () => {
    const storage = memoryStorage({
      [KEY]: JSON.stringify({ checked: { "w1a-d0": 1 }, start: "2026-11-09" }),
    })
    const server = fakeServer({ record: {}, hangs: true })
    const { sync, states } = make({ server, storage })
    sync.start()
    await tick(14999)
    expect(server.signals[0].aborted).toBe(false)
    await tick(1)
    expect(server.signals[0].aborted).toBe(true)
    expect(states).toHaveLength(1)
    expect(sync.getState().checked).toEqual({ "w1a-d0": 1 })
    // sync still works after the failed load
    sync.setMark("w1a-d1", true)
  })
})

// Known faults. Each is `it.fails` with the behaviour we want, so it starts
// failing loudly (and must become a plain `it`) once the fix lands.
describe("known faults", () => {
  // 55: marks made while the page loads
  it.fails(
    "a mark made during a slow first load is kept, and does not erase the server's marks",
    async () => {
      const server = fakeServer({
        record: { checked: { "w1a-d0": 1 }, start: "2026-11-02" },
        getDelay: 2000,
      })
      const { sync } = make({ server })
      sync.start()
      await tick(100)
      sync.setMark("w1a-d1", true)
      await tick(5000)
      expect(server.posts).toHaveLength(1)
      const both = { "w1a-d0": 1, "w1a-d1": 1 }
      expect(server.record.checked).toEqual(both)
      expect(sync.getState().checked).toEqual(both)
    },
  )

  it.fails("a mark made 400 ms into an 800 ms load is not lost", async () => {
    const server = fakeServer({
      record: { checked: { "w1a-d0": 1 }, start: "2026-11-02" },
      getDelay: 800,
    })
    const { sync, storage } = make({ server })
    sync.start()
    await tick(400)
    sync.setMark("w1a-d1", true)
    await tick(5000)
    expect(server.posts).toHaveLength(1)
    const both = { "w1a-d0": 1, "w1a-d1": 1 }
    expect(server.record.checked).toEqual(both)
    expect(sync.getState().checked).toEqual(both)
    expect(JSON.parse(storage.data[KEY]).checked).toEqual(both)
  })
})
