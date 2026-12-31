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
    removeItem: k => {
      delete data[k]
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
  const server = {
    record,
    posts: [],
    keepalives: [],
    gets: 0,
    signals: [],
    getFails,
    status: null, // set to 401, 500 ... to answer every request with that status
    postStatus: null, // the same, for POSTs only (a GET is answered as usual)
  }
  server.fetchFn = vi.fn((url, init = {}) => {
    expect(url).toBe("/api/progress?plan=spanish")
    server.signals.push(init.signal)
    if (hangs) return new Promise(() => {})
    if (server.status) {
      if (init.method === "POST") server.posts.push(JSON.parse(init.body))
      else server.gets++
      return Promise.resolve({
        ok: false,
        status: server.status,
        json: async () => ({ error: "no" }),
      })
    }
    if (init.method === "POST" && server.postStatus) {
      server.posts.push(JSON.parse(init.body))
      server.keepalives.push(init.keepalive === true)
      return Promise.resolve({
        ok: false,
        status: server.postStatus,
        json: async () => ({ error: "no" }),
      })
    }
    if (init.method === "POST") {
      const body = JSON.parse(init.body)
      const n = server.posts.length
      server.posts.push(body)
      server.keepalives.push(init.keepalive === true)
      const delay = postDelays[Math.min(n, postDelays.length - 1)]
      return new Promise((resolve, reject) => {
        if (server.postFails) {
          if (server.postFailDelay)
            return setTimeout(
              () => reject(new Error("offline")),
              server.postFailDelay,
            )
          return reject(new Error("offline"))
        }
        setTimeout(() => {
          server.record = body
          resolve(reply({ ok: true }))
        }, delay)
      })
    }
    server.gets++
    if (server.getFails) {
      return new Promise((_, reject) =>
        setTimeout(() => reject(new Error("offline")), getDelay),
      )
    }
    const snapshot = structuredClone(server.record)
    if (!getDelay) return Promise.resolve(reply(snapshot))
    return new Promise(resolve =>
      setTimeout(() => resolve(reply(snapshot)), getDelay),
    )
  })
  return server
}

// Each instance has its own fetchFn. After close() it always fails, as a killed
// page would, so its timers cannot save a mark for a later visit.
function make({ server, storage = memoryStorage() }) {
  const states = []
  const loginNeeded = vi.fn()
  let closed = false
  const sync = load()({
    fetchFn: (url, init) =>
      closed
        ? Promise.reject(new Error("page closed"))
        : server.fetchFn(url, init),
    storage,
    onState: s => states.push(structuredClone(s)),
    onLoginNeeded: loginNeeded,
  })
  return {
    sync,
    storage,
    states,
    loginNeeded,
    close: () => {
      closed = true
    },
  }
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
    await tick(700)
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
    await tick(700)
    expect(states).toHaveLength(3) // phone copy, first GET, the send's GET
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
    await tick(510)
    expect(server.posts.at(-1).start).toBe("2026-12-01")
    sync.setStart("")
    await tick(510)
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
    const server = fakeServer({ record: { checked: {}, start: "2026-11-02" } })
    const { sync } = make({ server })
    sync.start()
    await tick(0)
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

  // Changed on purpose by Specs/56-lang-page-unsent-marks-survive.md: this used
  // to pin "an unsent mark is gone after a new start" (the old offline-marks
  // draft). The phone now remembers what was not sent, so the mark survives.
  it("an unsent mark is still there after a new start, and is sent", async () => {
    const storage = memoryStorage()
    const server = fakeServer({ record: { checked: {}, start: "2026-11-02" } })
    server.postFails = true
    const first = make({ server, storage })
    first.sync.start()
    await tick(0)
    first.sync.setMark("w1a-d0", true)
    await tick(500)
    expect(JSON.parse(storage.data[KEY]).checked).toEqual({ "w1a-d0": 1 })
    first.close()

    server.postFails = false
    const second = make({ server, storage })
    second.sync.start()
    expect(second.sync.getState().checked).toEqual({ "w1a-d0": 1 }) // phone copy
    await tick(10)
    expect(second.sync.getState().checked).toEqual({ "w1a-d0": 1 })
    expect(server.record.checked).toEqual({ "w1a-d0": 1 })
    expect(JSON.parse(storage.data[KEY]).checked).toEqual({ "w1a-d0": 1 })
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

  it("a mark made while a flush's POST runs is sent when it ends, after the usual wait", async () => {
    const { server, sync } = await started({ postDelays: [2000, 0] })
    sync.setMark("w1a-d0", true)
    sync.flush()
    await tick(0)
    sync.setMark("w1a-d1", true)
    await tick(1000)
    expect(server.posts).toHaveLength(1)
    await tick(1000) // POST 1 lands
    expect(server.posts).toHaveLength(1)
    await tick(510)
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
    // the failed POST ended, so the waiting mark goes out after the usual wait
    await tick(510)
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

// Marks made while the page is still loading (spec 55).
describe("marks during the first load", () => {
  const SERVER = () => ({
    checked: { "w1a-d0": 1, "w1a-d9": 1 },
    start: "2026-11-02",
  })

  it("a mark made during a slow first load is kept, and does not erase the server's marks", async () => {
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
  })

  it("a mark made 400 ms into an 800 ms load is not lost", async () => {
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

  it("shows and saves the mark on the phone at once, and sends nothing before the answer", async () => {
    const server = fakeServer({ record: SERVER(), getDelay: 2000 })
    const { sync, storage, states } = make({ server })
    sync.start()
    sync.setMark("w1a-d1", true)
    expect(sync.getState().checked).toEqual({ "w1a-d1": 1 })
    expect(JSON.parse(storage.data[KEY]).checked).toEqual({ "w1a-d1": 1 })
    await tick(1999)
    expect(server.posts).toHaveLength(0)
    expect(server.gets).toBe(1)
    await tick(1)
    expect(server.posts).toHaveLength(1)
    expect(states.at(-1).checked).toEqual({
      "w1a-d0": 1,
      "w1a-d9": 1,
      "w1a-d1": 1,
    })
    expect(JSON.parse(storage.data[KEY]).checked).toEqual(states.at(-1).checked)
  })

  it("an un-mark during the load wins over the server's mark", async () => {
    const server = fakeServer({ record: SERVER(), getDelay: 1000 })
    const { sync } = make({ server })
    sync.start()
    sync.setMark("w1a-d0", false)
    await tick(1000)
    expect(sync.getState().checked).toEqual({ "w1a-d9": 1 })
    await tick(10)
    expect(server.posts).toEqual([
      { checked: { "w1a-d9": 1 }, start: "2026-11-02" },
    ])
  })

  it("a mark, an un-mark and a mark again during the load: the last one counts", async () => {
    const server = fakeServer({ record: SERVER(), getDelay: 1000 })
    const { sync } = make({ server })
    sync.start()
    sync.setMark("w1a-d1", true)
    sync.setMark("w1a-d1", false)
    sync.setMark("w1a-d1", true)
    sync.setMark("w1a-d9", false)
    sync.setMark("w1a-d9", true)
    await tick(1010)
    expect(server.record.checked).toEqual({
      "w1a-d0": 1,
      "w1a-d9": 1,
      "w1a-d1": 1,
    })
  })

  it("clear, then one mark, during the load leaves only that mark", async () => {
    const server = fakeServer({ record: SERVER(), getDelay: 1000 })
    const { sync } = make({ server })
    sync.start()
    sync.setMark("w1a-d3", true) // before the clear: dropped
    sync.clearMarks()
    sync.setMark("w1a-d1", true)
    await tick(1010)
    expect(sync.getState().checked).toEqual({ "w1a-d1": 1 })
    expect(server.posts).toEqual([
      { checked: { "w1a-d1": 1 }, start: "2026-11-02" },
    ])
  })

  it("a clear alone during the load empties the server's marks and keeps its date", async () => {
    const server = fakeServer({
      record: { checked: { "w1a-d0": 1 }, start: "2026-11-16" },
      getDelay: 1000,
    })
    const { sync } = make({ server })
    sync.start()
    sync.clearMarks()
    await tick(1010)
    expect(server.posts).toEqual([{ checked: {}, start: "2026-11-16" }])
  })

  it("a date change during the load is kept", async () => {
    const server = fakeServer({ record: SERVER(), getDelay: 1000 })
    const { sync, storage } = make({ server })
    sync.start()
    sync.setStart("2026-12-07")
    await tick(1010)
    expect(sync.getState()).toEqual({
      checked: { "w1a-d0": 1, "w1a-d9": 1 },
      start: "2026-12-07",
    })
    expect(server.posts).toEqual([sync.getState()])
    expect(JSON.parse(storage.data[KEY]).start).toBe("2026-12-07")
  })

  it("an empty date during the load falls back to the default", async () => {
    const server = fakeServer({
      record: { checked: {}, start: "2026-11-16" },
      getDelay: 1000,
    })
    const { sync } = make({ server })
    sync.start()
    sync.setStart("")
    await tick(1010)
    expect(server.posts).toEqual([{ checked: {}, start: "2026-11-02" }])
  })

  it("no changes during the load means no POST", async () => {
    const server = fakeServer({ record: SERVER(), getDelay: 1000 })
    const { sync } = make({ server })
    sync.start()
    await tick(10000)
    expect(server.posts).toHaveLength(0)
    expect(sync.getState().checked).toEqual({ "w1a-d0": 1, "w1a-d9": 1 })
  })

  it("changes made after the load are not remembered for a second apply", async () => {
    const server = fakeServer({ record: SERVER(), getDelay: 100 })
    const { sync } = make({ server })
    sync.start()
    sync.setMark("w1a-d1", true)
    await tick(110)
    sync.setMark("w1a-d1", false)
    await tick(600)
    expect(server.posts.at(-1).checked).toEqual({ "w1a-d0": 1, "w1a-d9": 1 })
    expect(server.gets).toBe(2) // the un-mark is a new change: a new send
  })

  it("flush during the first load sends nothing", async () => {
    const server = fakeServer({ record: SERVER(), getDelay: 1000 })
    const { sync } = make({ server })
    sync.start()
    sync.setMark("w1a-d1", true)
    sync.flush()
    expect(server.posts).toHaveLength(0)
    expect(server.keepalives).toEqual([])
    await tick(500)
    sync.flush()
    expect(server.posts).toHaveLength(0)
    await tick(500)
    // the mark goes out once the server copy has arrived
    expect(server.posts).toHaveLength(1)
    expect(server.keepalives).toEqual([false])
  })

  it("flush after a failed first load sends nothing", async () => {
    const server = fakeServer({ record: SERVER(), getFails: true })
    const { sync } = make({ server })
    sync.start()
    sync.setMark("w1a-d1", true)
    await tick(10)
    sync.flush()
    expect(server.posts).toHaveLength(0)
  })

  it("never has two GETs at once", async () => {
    const server = fakeServer({ record: SERVER(), getDelay: 2000 })
    const { sync } = make({ server })
    sync.start()
    sync.setMark("w1a-d1", true)
    await tick(600)
    sync.setMark("w1a-d2", true)
    sync.pageVisible()
    await tick(10000)
    expect(server.gets).toBe(1)
    expect(server.posts).toHaveLength(1)
  })

  describe("when the first GET fails", () => {
    it("keeps the marks on screen and on the phone, and sends nothing", async () => {
      const server = fakeServer({ record: SERVER(), getFails: true })
      const { sync, storage } = make({ server })
      sync.start()
      await tick(100)
      sync.setMark("w1a-d1", true)
      expect(sync.getState().checked).toEqual({ "w1a-d1": 1 })
      expect(JSON.parse(storage.data[KEY]).checked).toEqual({ "w1a-d1": 1 })
    })

    it("then a mark causes a GET first, then a POST with the server's and the new marks", async () => {
      const server = fakeServer({ record: SERVER(), getFails: true })
      const { sync } = make({ server })
      sync.start()
      await tick(100)
      expect(server.gets).toBe(1)
      server.getFails = false
      sync.setMark("w1a-d1", true)
      await tick(499)
      expect(server.gets).toBe(1)
      expect(server.posts).toHaveLength(0)
      await tick(1)
      expect(server.gets).toBe(2)
      await tick(10)
      expect(server.posts).toEqual([
        {
          checked: { "w1a-d0": 1, "w1a-d9": 1, "w1a-d1": 1 },
          start: "2026-11-02",
        },
      ])
      expect(sync.getState().checked).toEqual(server.posts[0].checked)
    })

    it("and fails again on the next mark: no POST", async () => {
      const server = fakeServer({ record: SERVER(), getFails: true })
      const { sync, storage } = make({ server })
      sync.start()
      await tick(100)
      sync.setMark("w1a-d1", true)
      await tick(500)
      expect(server.gets).toBe(2)
      await tick(10000)
      expect(server.posts).toHaveLength(0)
      sync.flush()
      expect(server.posts).toHaveLength(0)
      expect(JSON.parse(storage.data[KEY]).checked).toEqual({ "w1a-d1": 1 })
    })

    it("a mark made during a first GET that then fails is sent after the 5 s retry succeeds", async () => {
      const server = fakeServer({
        record: SERVER(),
        getDelay: 1000,
        getFails: true,
      })
      const { sync } = make({ server })
      sync.start()
      await tick(300)
      sync.setMark("w1a-d1", true)
      await tick(700) // the GET fails at 1000
      expect(server.gets).toBe(1)
      server.getFails = false
      await tick(4999)
      expect(server.gets).toBe(1)
      await tick(1) // 5 s after the failure
      expect(server.gets).toBe(2)
      await tick(1000)
      expect(server.posts).toEqual([
        {
          checked: { "w1a-d0": 1, "w1a-d9": 1, "w1a-d1": 1 },
          start: "2026-11-02",
        },
      ])
    })

    it("the 5 s retry happens once; a failed retry waits for a mark or the page showing again", async () => {
      const server = fakeServer({ record: SERVER(), getFails: true })
      const { sync } = make({ server })
      sync.start()
      sync.setMark("w1a-d1", true)
      await tick(10) // first GET failed with a change remembered
      await tick(5000)
      expect(server.gets).toBe(2)
      await tick(120000)
      expect(server.gets).toBe(2)
      server.getFails = false
      sync.pageVisible()
      await tick(10)
      expect(server.gets).toBe(3)
      expect(server.posts).toHaveLength(1)
      expect(server.posts[0].checked).toEqual({
        "w1a-d0": 1,
        "w1a-d9": 1,
        "w1a-d1": 1,
      })
    })

    it("tries again each time the page becomes visible, while changes are remembered", async () => {
      const server = fakeServer({ record: SERVER(), getFails: true })
      const { sync } = make({ server })
      sync.start()
      sync.setMark("w1a-d1", true)
      await tick(6000)
      expect(server.gets).toBe(2)
      sync.pageVisible()
      await tick(10)
      expect(server.gets).toBe(3)
      sync.pageVisible()
      await tick(10)
      expect(server.gets).toBe(4)
      expect(server.posts).toHaveLength(0)
    })

    // Changed by Specs/72: the page showing again after a failed first load now
    // tries the load again (nothing else does: no timer retries it).
    it("does not retry on its own when no changes are remembered", async () => {
      const server = fakeServer({ record: SERVER(), getFails: true })
      const { sync } = make({ server })
      sync.start()
      await tick(60000)
      expect(server.gets).toBe(1) // no timer retried it
      sync.pageVisible()
      await tick(60000)
      expect(server.gets).toBe(2)
      expect(server.posts).toHaveLength(0)
    })

    it("a late mark made after a good load is not sent twice", async () => {
      const server = fakeServer({ record: SERVER(), getFails: true })
      const { sync } = make({ server })
      sync.start()
      sync.setMark("w1a-d1", true)
      await tick(10)
      server.getFails = false
      await tick(5000)
      await tick(10)
      expect(server.posts).toHaveLength(1)
      await tick(60000)
      expect(server.posts).toHaveLength(1)
      expect(server.gets).toBe(2)
    })
  })

  it("a GET whose body never arrives fails after 15 s and does not block the next one", async () => {
    let calls = 0
    const fetchFn = vi.fn(async (url, init = {}) => {
      if (init.method === "POST") return reply({ ok: true })
      calls++
      if (calls === 1)
        return { ok: true, status: 200, json: () => new Promise(() => {}) }
      return reply({ checked: { "w1a-d0": 1 }, start: "2026-11-02" })
    })
    const sync = load()({ fetchFn, storage: memoryStorage(), onState() {} })
    sync.start()
    sync.setMark("w1a-d1", true)
    await tick(14999)
    expect(calls).toBe(1)
    await tick(1) // 15 s: failed, the 5 s retry is set
    await tick(5000)
    expect(calls).toBe(2)
    await tick(10)
    expect(sync.getState().checked).toEqual({ "w1a-d0": 1, "w1a-d1": 1 })
    const posts = fetchFn.mock.calls.filter(([, i]) => i?.method === "POST")
    expect(posts).toHaveLength(1)
  })

  describe("a server answer that is not a record counts as a failed GET", () => {
    for (const [name, record] of [
      ["null", null],
      ["an empty object", {}],
      ["an array", []],
      ["a string", "hi"],
      ["checked that is not an object", { checked: 5, start: "2026-11-02" }],
      ["checked that is null", { checked: null }],
    ]) {
      it(`${name}: nothing is replaced, nothing is sent`, async () => {
        const server = fakeServer({ record })
        const { sync } = make({ server })
        sync.start()
        sync.setMark("w1a-d1", true)
        await tick(10)
        expect(sync.getState().checked).toEqual({ "w1a-d1": 1 })
        await tick(10000)
        expect(server.posts).toHaveLength(0)
      })
    }

    it("non-2xx is a failed GET too", async () => {
      const fetchFn = vi.fn(async () => ({
        ok: false,
        status: 500,
        json: async () => ({ checked: {} }),
      }))
      const sync = load()({ fetchFn, storage: memoryStorage(), onState() {} })
      sync.start()
      sync.setMark("w1a-d1", true)
      await tick(20000)
      expect(
        fetchFn.mock.calls.every(([, init]) => init.method !== "POST"),
      ).toBe(true)
    })
  })
})

describe("expired login (401)", () => {
  const SERVER = () => ({ checked: { "w1a-d0": 1 }, start: "2026-11-02" })

  it("a 401 on a POST calls onLoginNeeded once", async () => {
    const server = fakeServer({ record: SERVER() })
    const { sync, loginNeeded } = make({ server })
    sync.start()
    await tick(10)
    server.postStatus = 401
    sync.setMark("w1a-d1", true)
    await tick(600)
    expect(server.posts).toHaveLength(1)
    expect(loginNeeded).toHaveBeenCalledTimes(1)
  })

  it("two more marks while waiting send nothing and do not call it again", async () => {
    const server = fakeServer({ record: SERVER() })
    const { sync, loginNeeded, storage } = make({ server })
    sync.start()
    await tick(10)
    server.postStatus = 401
    sync.setMark("w1a-d1", true)
    await tick(600)
    server.postStatus = null
    sync.setMark("w1a-d2", true)
    sync.setMark("w1a-d3", true)
    await tick(60000)
    expect(server.posts).toHaveLength(1)
    expect(loginNeeded).toHaveBeenCalledTimes(1)
    const marks = { "w1a-d0": 1, "w1a-d1": 1, "w1a-d2": 1, "w1a-d3": 1 }
    expect(sync.getState().checked).toEqual(marks)
    expect(JSON.parse(storage.data[KEY]).checked).toEqual(marks)
  })

  it("flush and a page that shows again send nothing while waiting", async () => {
    const server = fakeServer({ record: SERVER() })
    const { sync } = make({ server })
    sync.start()
    await tick(10)
    server.postStatus = 401
    sync.setMark("w1a-d1", true)
    await tick(600)
    server.postStatus = null
    sync.flush()
    sync.pageVisible()
    await tick(60000)
    expect(server.posts).toHaveLength(1)
  })

  it("resume() sends one POST with all the marks", async () => {
    const server = fakeServer({ record: SERVER() })
    const { sync } = make({ server })
    sync.start()
    await tick(10)
    server.postStatus = 401
    sync.setMark("w1a-d1", true)
    await tick(600)
    sync.setMark("w1a-d2", true)
    sync.setMark("w1a-d3", true)
    server.postStatus = null
    sync.resume()
    await tick(60000)
    expect(server.posts).toHaveLength(2)
    expect(server.record.checked).toEqual({
      "w1a-d0": 1,
      "w1a-d1": 1,
      "w1a-d2": 1,
      "w1a-d3": 1,
    })
  })

  it("a 401 on the first GET, then resume(), loads and applies the marks made meanwhile", async () => {
    const server = fakeServer({ record: SERVER() })
    server.status = 401
    const { sync, loginNeeded } = make({ server })
    sync.start()
    await tick(10)
    expect(loginNeeded).toHaveBeenCalledTimes(1)
    sync.setMark("w1a-d1", true)
    await tick(60000)
    expect(server.gets).toBe(1)
    expect(server.posts).toHaveLength(0)
    expect(loginNeeded).toHaveBeenCalledTimes(1)
    server.status = null
    sync.resume()
    await tick(10)
    await tick(10)
    expect(sync.getState().checked).toEqual({ "w1a-d0": 1, "w1a-d1": 1 })
    expect(server.posts).toHaveLength(1)
    expect(server.record.checked).toEqual({ "w1a-d0": 1, "w1a-d1": 1 })
  })

  it("start() offline shows the phone copy, lists a mark, and a later 401 asks for login and keeps it", async () => {
    // The page shows the saved plan when the login check cannot be answered
    // (lang-gate.test.js); this is what start() then does with no signal.
    const storage = memoryStorage({
      [KEY]: JSON.stringify({ checked: { "w1a-d0": 1 }, start: "2026-11-09" }),
    })
    const server = fakeServer({ record: SERVER(), getFails: true })
    const { sync, states, loginNeeded } = make({ server, storage })
    sync.start()
    expect(states).toEqual([{ checked: { "w1a-d0": 1 }, start: "2026-11-09" }])
    sync.setMark("w1a-d1", true)
    const marks = { "w1a-d0": 1, "w1a-d1": 1 }
    expect(JSON.parse(storage.data[`${KEY}-unsent`]).marks).toEqual({
      "w1a-d1": 1,
    })
    await tick(600)
    expect(loginNeeded).not.toHaveBeenCalled()
    expect(server.posts).toHaveLength(0)
    // the signal returns, but the cookie is gone
    server.getFails = false
    server.status = 401
    await tick(60000)
    expect(loginNeeded).toHaveBeenCalledTimes(1)
    expect(server.posts).toHaveLength(0)
    expect(sync.getState().checked).toEqual(marks)
    expect(JSON.parse(storage.data[KEY]).checked).toEqual(marks)
    expect(JSON.parse(storage.data[`${KEY}-unsent`]).marks).toEqual({
      "w1a-d1": 1,
    })
  })

  it("a second 401 after resume() calls it again", async () => {
    const server = fakeServer({ record: SERVER() })
    const { sync, loginNeeded } = make({ server })
    sync.start()
    await tick(10)
    server.postStatus = 401
    sync.setMark("w1a-d1", true)
    await tick(600)
    expect(loginNeeded).toHaveBeenCalledTimes(1)
    sync.resume() // still 401
    await tick(10)
    expect(server.posts).toHaveLength(2)
    expect(loginNeeded).toHaveBeenCalledTimes(2)
    server.postStatus = null
    sync.resume()
    await tick(10)
    expect(server.posts).toHaveLength(3)
    expect(server.record.checked).toEqual({ "w1a-d0": 1, "w1a-d1": 1 })
  })

  it("a 500 does not call it", async () => {
    const server = fakeServer({ record: SERVER() })
    const { sync, loginNeeded } = make({ server })
    sync.start()
    await tick(10)
    server.postStatus = 500
    sync.setMark("w1a-d1", true)
    await tick(600)
    expect(server.posts).toHaveLength(1)
    expect(loginNeeded).not.toHaveBeenCalled()
    server.postStatus = 413
    sync.setMark("w1a-d2", true)
    await tick(600)
    expect(loginNeeded).not.toHaveBeenCalled()
  })

  it("a 500 on the first GET does not call it", async () => {
    const server = fakeServer({ record: SERVER() })
    server.status = 500
    const { sync, loginNeeded } = make({ server })
    sync.start()
    sync.setMark("w1a-d1", true)
    await tick(20000)
    expect(loginNeeded).not.toHaveBeenCalled()
  })

  it("resume() with nothing unsent sends nothing", async () => {
    const server = fakeServer({ record: SERVER() })
    const { sync } = make({ server })
    sync.start()
    await tick(10)
    sync.resume()
    await tick(60000)
    expect(server.posts).toHaveLength(0)
    expect(server.gets).toBe(1)
  })

  it("a 401 on the first GET with no marks, then resume(), just loads", async () => {
    const server = fakeServer({ record: SERVER() })
    server.status = 401
    const { sync, states } = make({ server })
    sync.start()
    await tick(10)
    server.status = null
    sync.resume()
    await tick(10)
    expect(sync.getState()).toEqual(SERVER())
    expect(states.at(-1)).toEqual(SERVER())
    expect(server.posts).toHaveLength(0)
  })

  it("a 401 on a POST while a newer mark waits for its timer sends nothing more", async () => {
    const server = fakeServer({ record: SERVER(), postDelays: [300] })
    const { sync, loginNeeded } = make({ server })
    sync.start()
    await tick(10)
    sync.setMark("w1a-d1", true)
    await tick(500) // POST sent, in flight
    server.postStatus = 401 // not used by the in-flight POST; next one gets 401
    sync.setMark("w1a-d2", true)
    await tick(60000)
    // in-flight POST landed, then the follow-up got the 401
    expect(loginNeeded).toHaveBeenCalledTimes(1)
    const count = server.posts.length
    sync.setMark("w1a-d3", true)
    await tick(60000)
    expect(server.posts).toHaveLength(count)
  })

  it("a flush beside a running POST does nothing; the POST that follows gets the 401 and one POST goes out after the login", async () => {
    const server = fakeServer({ record: SERVER(), postDelays: [300] })
    const { sync, loginNeeded } = make({ server })
    sync.start()
    await tick(10)
    sync.setMark("w1a-d1", true)
    await tick(500) // POST 1 in flight
    sync.setMark("w1a-d2", true)
    server.postStatus = 401
    sync.flush() // a send is running: nothing
    expect(server.posts).toHaveLength(1)
    await tick(2000) // POST 1 landed; the next send's POST got the 401
    expect(server.posts).toHaveLength(2)
    expect(loginNeeded).toHaveBeenCalledTimes(1)
    server.postStatus = null
    sync.resume()
    await tick(1000)
    expect(server.posts).toHaveLength(3)
    expect(server.record.checked).toEqual({
      "w1a-d0": 1,
      "w1a-d1": 1,
      "w1a-d2": 1,
    })
  })
})

// Marks that were not sent survive the page closing (spec 56, second part).
describe("unsent marks survive", () => {
  const LIST = "spanish-plan-v1-unsent"
  const REC = () => ({ checked: {}, start: "2026-11-02" })
  const listOf = storage =>
    storage.data[LIST] === undefined
      ? undefined
      : JSON.parse(storage.data[LIST])

  // "offline": every GET and POST fails
  const offline = server => {
    server.getFails = true
    server.postFails = true
  }
  const online = server => {
    server.getFails = false
    server.postFails = false
  }

  it("a mark made offline is kept on the phone as a list", async () => {
    const server = fakeServer({ record: REC() })
    offline(server)
    const { sync, storage } = make({ server })
    sync.start()
    await tick(10)
    sync.setMark("w1a-d0", true)
    expect(listOf(storage)).toEqual({ marks: { "w1a-d0": 1 } })
    sync.setMark("w1a-d1", false)
    sync.setStart("2026-12-07")
    expect(listOf(storage)).toEqual({
      marks: { "w1a-d0": 1, "w1a-d1": 0 },
      start: "2026-12-07",
    })
  })

  it("marked offline, closed, later visit online: the server and the screen have it, the key is gone", async () => {
    const storage = memoryStorage()
    const server = fakeServer({ record: REC() })
    offline(server)
    const first = make({ server, storage })
    first.sync.start()
    await tick(10)
    first.sync.setMark("w1a-d0", true)
    await tick(10000)
    first.close()
    online(server)
    const second = make({ server, storage })
    second.sync.start()
    expect(second.sync.getState().checked).toEqual({ "w1a-d0": 1 })
    await tick(100)
    expect(server.record.checked).toEqual({ "w1a-d0": 1 })
    expect(second.sync.getState().checked).toEqual({ "w1a-d0": 1 })
    expect(second.states.at(-1).checked).toEqual({ "w1a-d0": 1 })
    expect(LIST in storage.data).toBe(false)
  })

  it("start() shows the phone copy with the list on top before the GET answers", () => {
    const storage = memoryStorage({
      [KEY]: JSON.stringify({ checked: { a: 1 }, start: "2026-11-09" }),
      [LIST]: JSON.stringify({
        marks: { a: 0, b: 1 },
        start: "2026-12-07",
      }),
    })
    const server = fakeServer({ record: REC(), getDelay: 5000 })
    const { sync, states } = make({ server, storage })
    sync.start()
    expect(states).toEqual([{ checked: { b: 1 }, start: "2026-12-07" }])
  })

  it("un-mark with a 2xx removes the key; another device marks it again; a later visit keeps that mark", async () => {
    const storage = memoryStorage()
    const server = fakeServer({
      record: { checked: { x: 1 }, start: "2026-11-02" },
    })
    const first = make({ server, storage })
    first.sync.start()
    await tick(10)
    first.sync.setMark("x", false)
    await tick(600)
    expect(server.record.checked).toEqual({})
    expect(LIST in storage.data).toBe(false)
    first.close()
    server.record = { checked: { x: 1 }, start: "2026-11-02" }
    const second = make({ server, storage })
    second.sync.start()
    await tick(100)
    expect(second.sync.getState().checked).toEqual({ x: 1 })
    expect(server.record.checked).toEqual({ x: 1 })
    expect(server.posts).toHaveLength(1)
  })

  it("the server gained a mark from another device meanwhile: both marks are there in the end", async () => {
    const storage = memoryStorage()
    const server = fakeServer({ record: REC() })
    offline(server)
    const first = make({ server, storage })
    first.sync.start()
    await tick(10)
    first.sync.setMark("w2a-d0", true)
    await tick(10000)
    first.close()
    online(server)
    server.record = { checked: { "w2a-d1": 1 }, start: "2026-11-02" }
    const second = make({ server, storage })
    second.sync.start()
    await tick(100)
    expect(server.record.checked).toEqual({ "w2a-d0": 1, "w2a-d1": 1 })
    expect(second.sync.getState().checked).toEqual({ "w2a-d0": 1, "w2a-d1": 1 })
  })

  it("the same id un-marked on the phone offline and still marked on the server: un-marked wins", async () => {
    const storage = memoryStorage({
      [KEY]: JSON.stringify({ checked: { x: 1 }, start: "2026-11-02" }),
    })
    const server = fakeServer({
      record: { checked: { x: 1, y: 1 }, start: "2026-11-02" },
    })
    offline(server)
    const first = make({ server, storage })
    first.sync.start()
    await tick(10)
    first.sync.setMark("x", false)
    await tick(10000)
    first.close()
    online(server)
    const second = make({ server, storage })
    second.sync.start()
    await tick(100)
    expect(server.record.checked).toEqual({ y: 1 })
    expect(second.sync.getState().checked).toEqual({ y: 1 })
    expect(LIST in storage.data).toBe(false)
  })

  it("a clear offline after a good GET, another device adds a mark, later visit: only the new mark is left", async () => {
    const storage = memoryStorage()
    const server = fakeServer({
      record: { checked: { a: 1, b: 1 }, start: "2026-11-02" },
    })
    const first = make({ server, storage })
    first.sync.start()
    await tick(10)
    offline(server)
    first.sync.clearMarks()
    await tick(10000)
    expect(listOf(storage)).toEqual({ marks: { a: 0, b: 0 } })
    first.close()
    online(server)
    server.record = { checked: { a: 1, b: 1, n: 1 }, start: "2026-11-02" }
    const second = make({ server, storage })
    second.sync.start()
    await tick(100)
    expect(server.record.checked).toEqual({ n: 1 })
    expect(second.sync.getState().checked).toEqual({ n: 1 })
    expect(LIST in storage.data).toBe(false)
  })

  it("a clear before the first GET ends clears the server's marks; a mark made after the clear stays", async () => {
    const storage = memoryStorage()
    const server = fakeServer({
      record: { checked: { a: 1, b: 1 }, start: "2026-11-16" },
      getDelay: 1000,
    })
    const { sync } = make({ server, storage })
    sync.start()
    sync.clearMarks()
    await tick(100)
    sync.setMark("m", true)
    await tick(5000)
    expect(server.record).toEqual({ checked: { m: 1 }, start: "2026-11-16" })
    expect(sync.getState().checked).toEqual({ m: 1 })
    expect(LIST in storage.data).toBe(false)
  })

  it("a clear alone before the first GET ends clears the server's marks and the key is gone", async () => {
    const storage = memoryStorage()
    const server = fakeServer({
      record: { checked: { a: 1 }, start: "2026-11-16" },
      getDelay: 1000,
    })
    const { sync } = make({ server, storage })
    sync.start()
    sync.clearMarks()
    await tick(2000)
    expect(server.record).toEqual({ checked: {}, start: "2026-11-16" })
    expect(LIST in storage.data).toBe(false)
  })

  it("an un-mark and a re-mark after a clear before the first GET: the last one counts", async () => {
    const server = fakeServer({
      record: { checked: { a: 1, b: 1 }, start: "2026-11-02" },
      getDelay: 1000,
    })
    const { sync } = make({ server })
    sync.start()
    sync.clearMarks()
    sync.setMark("a", true)
    sync.setMark("b", true)
    sync.setMark("b", false)
    await tick(3000)
    expect(server.record.checked).toEqual({ a: 1 })
  })

  it("a clear before the first GET, closed, another device adds z, later visit: z is still there", async () => {
    const storage = memoryStorage({
      [KEY]: JSON.stringify({ checked: { a: 1 }, start: "2026-11-02" }),
    })
    const server = fakeServer({ record: REC() })
    offline(server)
    const first = make({ server, storage })
    first.sync.start()
    first.sync.clearMarks()
    await tick(10000)
    expect(listOf(storage)).toEqual({ marks: { a: 0 } })
    first.close()
    online(server)
    server.record = { checked: { a: 1, z: 1 }, start: "2026-11-02" }
    const second = make({ server, storage })
    second.sync.start()
    await tick(100)
    expect(server.record.checked).toEqual({ z: 1 })
  })

  it("a clear that waits for the first GET keeps retrying like any unsent change", async () => {
    const server = fakeServer({
      record: { checked: { a: 1 }, start: "2026-11-02" },
    })
    server.getFails = true
    const { sync } = make({ server })
    sync.start()
    sync.clearMarks()
    await tick(10)
    expect(server.gets).toBe(1)
    server.getFails = false
    await tick(5000)
    expect(server.gets).toBe(2)
    await tick(100)
    expect(server.record.checked).toEqual({})
  })

  it("a page open for two days: an offline mark, another device adds z, then y online: the server has all three", async () => {
    const server = fakeServer({ record: REC() })
    const { sync, storage } = make({ server })
    sync.start()
    await tick(10)
    offline(server)
    sync.setMark("x", true)
    await tick(10000)
    expect(server.posts).toHaveLength(0)
    online(server)
    server.record = { checked: { z: 1 }, start: "2026-11-02" }
    sync.setMark("y", true)
    await tick(1000)
    expect(server.record.checked).toEqual({ x: 1, y: 1, z: 1 })
    expect(sync.getState().checked).toEqual({ x: 1, y: 1, z: 1 })
    expect(LIST in storage.data).toBe(false)
  })

  it("the same through resume() after a 401", async () => {
    const server = fakeServer({ record: REC() })
    const { sync, loginNeeded } = make({ server })
    sync.start()
    await tick(10)
    server.postStatus = 401
    sync.setMark("x", true)
    await tick(1000)
    expect(loginNeeded).toHaveBeenCalledTimes(1)
    server.postStatus = null
    server.record = { checked: { z: 1 }, start: "2026-11-02" }
    sync.setMark("y", true)
    await tick(1000)
    expect(server.posts).toHaveLength(1)
    sync.resume()
    await tick(1000)
    expect(server.record.checked).toEqual({ x: 1, y: 1, z: 1 })
  })

  it("an unsent start date wins; without one the server's date is used", async () => {
    const storage = memoryStorage()
    const server = fakeServer({
      record: { checked: {}, start: "2026-11-16" },
    })
    offline(server)
    const first = make({ server, storage })
    first.sync.start()
    await tick(10)
    first.sync.setStart("2026-12-07")
    await tick(10000)
    first.close()
    online(server)
    const second = make({ server, storage })
    second.sync.start()
    await tick(100)
    expect(server.record.start).toBe("2026-12-07")
    expect(second.sync.getState().start).toBe("2026-12-07")
    expect(LIST in storage.data).toBe(false)

    const other = fakeServer({ record: { checked: {}, start: "2026-11-23" } })
    const third = make({ server: other, storage })
    third.sync.start()
    await tick(100)
    expect(third.sync.getState().start).toBe("2026-11-23")
    expect(other.posts).toHaveLength(0)
  })

  it("an empty list and an old phone copy with extra marks: the server copy wins and nothing is sent", async () => {
    const storage = memoryStorage({
      [KEY]: JSON.stringify({ checked: { old: 1, a: 1 }, start: "2026-11-09" }),
    })
    const server = fakeServer({
      record: { checked: { a: 1, b: 1 }, start: "2026-11-02" },
    })
    const { sync } = make({ server, storage })
    sync.start()
    await tick(10000)
    expect(sync.getState()).toEqual({
      checked: { a: 1, b: 1 },
      start: "2026-11-02",
    })
    expect(JSON.parse(storage.data[KEY])).toEqual(sync.getState())
    expect(server.posts).toHaveLength(0)
  })

  it("a 401 on the POST, closed, later visit after login: the mark is sent", async () => {
    const storage = memoryStorage()
    const server = fakeServer({ record: REC() })
    const first = make({ server, storage })
    first.sync.start()
    await tick(10)
    server.postStatus = 401
    first.sync.setMark("w1a-d0", true)
    await tick(1000)
    expect(first.loginNeeded).toHaveBeenCalledTimes(1)
    first.close()
    server.postStatus = null
    const second = make({ server, storage })
    second.sync.start()
    await tick(100)
    expect(server.record.checked).toEqual({ "w1a-d0": 1 })
    expect(LIST in storage.data).toBe(false)
  })

  it("a mark changed again while its POST runs: the 2xx for the old value does not remove the entry", async () => {
    const server = fakeServer({ record: REC(), postDelays: [2000, 0] })
    const { sync, storage } = make({ server })
    sync.start()
    await tick(10)
    sync.setMark("x", true)
    await tick(500) // POST 1 is on its way
    expect(server.posts).toHaveLength(1)
    sync.setMark("x", false)
    await tick(2000) // POST 1 landed
    expect(listOf(storage)).toEqual({ marks: { x: 0 } })
    await tick(5000)
    expect(server.posts).toHaveLength(2)
    expect(server.record.checked).toEqual({})
    expect(LIST in storage.data).toBe(false)
  })

  it("two instances on one storage, one mark each: after both have sent, the server has both", async () => {
    const storage = memoryStorage()
    const server = fakeServer({ record: REC() })
    const a = make({ server, storage })
    const b = make({ server, storage })
    a.sync.start()
    b.sync.start()
    await tick(10)
    a.sync.setMark("a", true)
    b.sync.setMark("b", true)
    expect(listOf(storage).marks).toEqual({ a: 1, b: 1 })
    await tick(2000)
    expect(server.record.checked).toEqual({ a: 1, b: 1 })
    expect(LIST in storage.data).toBe(false)
  })

  it("an entry another tab wrote is not overwritten by this tab's change", () => {
    const storage = memoryStorage()
    const server = fakeServer({ record: REC(), getDelay: 99999 })
    const { sync } = make({ server, storage })
    sync.setMark("a", true)
    storage.data[LIST] = JSON.stringify({ marks: { a: 1, other: 1 } })
    sync.setMark("c", true)
    expect(listOf(storage).marks).toEqual({ a: 1, other: 1, c: 1 })
  })

  describe("flush", () => {
    async function started(opts = {}) {
      const server = fakeServer({ record: REC(), ...opts })
      const made = make({ server })
      made.sync.start()
      await tick(10)
      return { server, ...made }
    }

    it("inside the 500 ms: one GET, one POST, and the timer does not send again", async () => {
      const { server, sync } = await started()
      sync.setMark("a", true)
      await tick(200)
      sync.flush()
      expect(server.gets).toBe(2)
      await tick(10)
      expect(server.posts).toEqual([{ checked: { a: 1 }, start: "2026-11-02" }])
      expect(server.keepalives).toEqual([true])
      const getKeepalives = server.fetchFn.mock.calls
        .filter(([, i]) => i.method !== "POST")
        .map(([, i]) => i.keepalive === true)
      expect(getKeepalives).toEqual([false, true])
      await tick(5000)
      expect(server.posts).toHaveLength(1)
      expect(server.gets).toBe(2)
    })

    it("killed after the GET: the mark is sent on the next visit", async () => {
      const storage = memoryStorage()
      const server = fakeServer({ record: REC(), getDelay: 100 })
      const first = make({ server, storage })
      first.sync.start()
      await tick(200)
      first.sync.setMark("a", true)
      first.sync.flush()
      first.close()
      await tick(1000)
      expect(server.posts).toHaveLength(0)
      expect(listOf(storage)).toEqual({ marks: { a: 1 } })
      const second = make({ server, storage })
      second.sync.start()
      await tick(1000)
      expect(server.record.checked).toEqual({ a: 1 })
      expect(LIST in storage.data).toBe(false)
    })

    it("does nothing while a send runs, and the newer mark goes out in the next send", async () => {
      const { server, sync } = await started({ postDelays: [2000, 0] })
      sync.setMark("a", true)
      await tick(500) // POST 1 running
      sync.setMark("b", true)
      sync.flush()
      sync.flush()
      await tick(1000)
      expect(server.posts).toHaveLength(1)
      expect(server.gets).toBe(2)
      await tick(5000)
      expect(server.posts).toHaveLength(2)
      expect(server.posts[1].checked).toEqual({ a: 1, b: 1 })
      expect(server.keepalives).toEqual([false, false])
    })

    it("a mark, an un-mark and a mark of one id during a slow POST, with flush between: the server ends with the mark and the key is gone", async () => {
      const { server, sync, storage } = await started({ postDelays: [3000, 0] })
      sync.setMark("x", true)
      await tick(500)
      sync.setMark("x", false)
      sync.flush()
      sync.setMark("x", true)
      sync.flush()
      await tick(10000)
      expect(server.record.checked).toEqual({ x: 1 })
      expect(LIST in storage.data).toBe(false)
    })

    it("another device saves z after this page's last GET, then mark y and flush: the server has both", async () => {
      const { server, sync } = await started()
      server.record = { checked: { z: 1 }, start: "2026-11-02" }
      sync.setMark("y", true)
      sync.flush()
      await tick(100)
      expect(server.record.checked).toEqual({ y: 1, z: 1 })
    })

    it("works before the first GET has succeeded", async () => {
      const storage = memoryStorage({
        [LIST]: JSON.stringify({ marks: { a: 1 } }),
      })
      const server = fakeServer({ record: REC() })
      server.getFails = true
      const { sync } = make({ server, storage })
      sync.start()
      await tick(10)
      server.getFails = false
      sync.flush()
      await tick(10)
      expect(server.record.checked).toEqual({ a: 1 })
    })

    it("with an empty list sends nothing", async () => {
      const { server, sync } = await started()
      sync.flush()
      await tick(1000)
      expect(server.gets).toBe(1)
      expect(server.posts).toHaveLength(0)
    })
  })

  describe("the page showing again", () => {
    it("a send fails, the page is hidden and becomes visible online: the mark is sent without a new tap", async () => {
      const server = fakeServer({ record: REC() })
      const { sync, storage } = make({ server })
      sync.start()
      await tick(10)
      server.postFails = true
      sync.setMark("a", true)
      await tick(600)
      sync.flush() // hidden
      await tick(100)
      server.postFails = false
      sync.pageVisible()
      await tick(100)
      expect(server.record.checked).toEqual({ a: 1 })
      expect(LIST in storage.data).toBe(false)
    })

    it("does nothing with an empty list", async () => {
      const server = fakeServer({ record: REC() })
      const { sync } = make({ server })
      sync.start()
      await tick(10)
      sync.pageVisible()
      await tick(1000)
      expect(server.gets).toBe(1)
    })

    it("does not start a second send while one runs", async () => {
      const server = fakeServer({ record: REC(), getDelay: 2000 })
      const { sync } = make({ server })
      sync.start()
      sync.setMark("a", true)
      sync.pageVisible()
      sync.pageVisible()
      await tick(5000)
      expect(server.gets).toBe(1)
      expect(server.posts).toHaveLength(1)
    })
  })

  // Spec 91: the signal comes back while a send runs, and that send fails.
  describe("the signal returns during a send", () => {
    it("a POST that then fails is followed by one more send, and the list empties", async () => {
      const server = fakeServer({ record: REC() })
      server.postFails = true
      server.postFailDelay = 1000
      const { sync, storage } = make({ server })
      sync.start()
      await tick(10)
      sync.setMark("a", true)
      await tick(600) // POST 1 in flight
      expect(server.posts).toHaveLength(1)
      sync.pageVisible() // ignored: a send is running
      server.postFails = false
      await tick(1000) // POST 1 fails
      await tick(600) // the extra send
      expect(server.posts).toHaveLength(2)
      expect(server.record.checked).toEqual({ a: 1 })
      expect(LIST in storage.data).toBe(false)
    })

    it("a retry GET that then fails is followed by one more send", async () => {
      const server = fakeServer({
        record: REC(),
        getDelay: 1000,
        getFails: true,
      })
      const { sync, storage } = make({ server })
      sync.start()
      sync.setMark("a", true)
      await tick(1000) // first GET fails; the retry is due in 5 s
      await tick(5000) // retry GET starts
      sync.pageVisible() // ignored: the retry is running
      server.getFails = false
      await tick(1000) // retry fails
      await tick(500 + 1000 + 100) // the extra send: GET, then POST
      expect(server.record.checked).toEqual({ a: 1 })
      expect(LIST in storage.data).toBe(false)
    })

    it("if the extra send fails too, there is no third without a new event", async () => {
      const server = fakeServer({ record: REC() })
      server.postFails = true
      server.postFailDelay = 1000
      const { sync, storage } = make({ server })
      sync.start()
      await tick(10)
      sync.setMark("a", true)
      await tick(600)
      sync.pageVisible()
      await tick(60000)
      expect(server.posts).toHaveLength(2)
      expect(server.gets).toBe(3) // load, send, extra send
      expect(JSON.parse(storage.data[LIST])).toEqual({ marks: { a: 1 } })
      // a new event still sends
      server.postFails = false
      sync.pageVisible()
      await tick(100)
      expect(server.record.checked).toEqual({ a: 1 })
    })

    it("the same for a retry GET: the extra send gets only its usual one retry, then stops", async () => {
      const server = fakeServer({
        record: REC(),
        getDelay: 1000,
        getFails: true,
      })
      const { sync } = make({ server })
      sync.start()
      sync.setMark("a", true)
      await tick(1000) // first GET fails
      await tick(5000) // retry GET starts
      sync.pageVisible() // during the retry
      await tick(60000)
      // first GET, its retry, the extra send's GET and that GET's own one
      // timed retry (the usual rule for a failed first GET); nothing after
      expect(server.gets).toBe(4)
      expect(server.posts).toHaveLength(0)
    })

    it("a send that succeeds adds no extra request", async () => {
      const server = fakeServer({ record: REC(), postDelays: [1000] })
      const { sync } = make({ server })
      sync.start()
      await tick(10)
      sync.setMark("a", true)
      await tick(600)
      sync.pageVisible()
      await tick(60000)
      expect(server.gets).toBe(2)
      expect(server.posts).toHaveLength(1)
      expect(server.record.checked).toEqual({ a: 1 })
    })

    it("a signal when no send is running does not add a send after a later failure", async () => {
      const server = fakeServer({ record: REC() })
      const { sync } = make({ server })
      sync.start()
      await tick(10)
      sync.pageVisible() // nothing unsent, fresh: no request
      server.postFails = true
      sync.setMark("a", true)
      await tick(60000)
      expect(server.posts).toHaveLength(1)
    })

    it("a 401 sends nothing more", async () => {
      const server = fakeServer({ record: REC() })
      const { sync, storage, loginNeeded } = make({ server })
      sync.start()
      await tick(10)
      const real = server.fetchFn.getMockImplementation()
      server.fetchFn.mockImplementation((url, init = {}) => {
        if (init.method !== "POST") return real(url, init)
        server.posts.push(JSON.parse(init.body))
        return new Promise(resolve =>
          setTimeout(
            () => resolve({ ok: false, status: 401, json: async () => ({}) }),
            1000,
          ),
        )
      })
      sync.setMark("a", true)
      await tick(600)
      sync.pageVisible()
      await tick(60000)
      expect(server.posts).toHaveLength(1)
      expect(server.gets).toBe(2)
      expect(loginNeeded).toHaveBeenCalledTimes(1)
      expect(JSON.parse(storage.data[LIST])).toEqual({ marks: { a: 1 } })
    })
  })

  describe("a list that is damaged", () => {
    for (const raw of [
      "{not json",
      "null",
      "[]",
      "5",
      '"text"',
      '{ "marks": { "a": 7 } }',
      '{ "marks": [1, 2] }',
      '{ "marks": null, "start": 5 }',
    ]) {
      it(`${raw} is ignored and start() works`, async () => {
        const storage = memoryStorage({ [LIST]: raw })
        const server = fakeServer({
          record: { checked: { s: 1 }, start: "2026-11-02" },
        })
        const { sync } = make({ server, storage })
        expect(() => sync.start()).not.toThrow()
        await tick(1000)
        expect(sync.getState().checked).toEqual({ s: 1 })
        expect(server.posts).toHaveLength(0)
      })
    }

    it("keeps the good entries and drops the bad ones", async () => {
      const storage = memoryStorage({
        [LIST]: JSON.stringify({
          marks: { a: 7, b: 1, c: 0, d: "1", e: true },
          start: "tomorrow",
        }),
      })
      const server = fakeServer({
        record: { checked: { c: 1, s: 1 }, start: "2026-11-02" },
      })
      const { sync } = make({ server, storage })
      sync.start()
      await tick(1000)
      expect(server.record).toEqual({
        checked: { b: 1, s: 1 },
        start: "2026-11-02",
      })
      expect(LIST in storage.data).toBe(false)
    })
  })

  describe("when a send fails", () => {
    it("a failed POST is not retried on a timer, and the list stays", async () => {
      const server = fakeServer({ record: REC() })
      server.postFails = true
      const { sync, storage } = make({ server })
      sync.start()
      await tick(10)
      sync.setMark("a", true)
      await tick(60000)
      expect(server.posts).toHaveLength(1)
      expect(listOf(storage)).toEqual({ marks: { a: 1 } })
    })

    it("a mark made while a POST runs, which then fails, goes out in the next send", async () => {
      const server = fakeServer({ record: REC(), postDelays: [1000] })
      const { sync } = make({ server })
      sync.start()
      await tick(10)
      sync.setMark("a", true)
      await tick(600) // POST 1 in flight
      server.postFails = true
      sync.setMark("b", true)
      await tick(1000) // POST 1 lands fine; the next send's POST fails
      server.postFails = false
      await tick(5000)
      expect(server.record.checked).toEqual({ a: 1, b: 1 })
    })

    it("a mark made while the 5 s retry GET runs, which then fails, is sent in the next send", async () => {
      const server = fakeServer({
        record: REC(),
        getDelay: 1000,
        getFails: true,
      })
      const { sync } = make({ server })
      sync.start()
      sync.setMark("a", true)
      await tick(1000) // first GET fails; retry in 5 s
      await tick(5000) // retry GET starts
      sync.setMark("b", true)
      await tick(1000) // retry fails
      server.getFails = false
      await tick(3000)
      expect(server.record.checked).toEqual({ a: 1, b: 1 })
    })

    it("a mark made during a GET shows at once and is not hidden by the server copy", async () => {
      const server = fakeServer({
        record: { checked: { s: 1 }, start: "2026-11-02" },
        getDelay: 1000,
      })
      const { sync } = make({ server })
      sync.start()
      await tick(500)
      sync.setMark("a", true)
      expect(sync.getState().checked).toEqual({ a: 1 })
      await tick(600)
      expect(sync.getState().checked).toEqual({ a: 1, s: 1 })
      expect(server.record.checked).toEqual({ a: 1, s: 1 })
    })
  })

  describe("storage that does not work", () => {
    it("a storage that throws on read and write: marks and un-marks work and are sent", async () => {
      const storage = {
        getItem: () => {
          throw new Error("blocked")
        },
        setItem: () => {
          throw new Error("blocked")
        },
        removeItem: () => {
          throw new Error("blocked")
        },
      }
      const server = fakeServer({
        record: { checked: { s: 1 }, start: "2026-11-02" },
      })
      const sync = load()({
        fetchFn: server.fetchFn,
        storage,
        onState() {},
      })
      sync.start()
      await tick(10)
      sync.setMark("a", true)
      sync.setMark("s", false)
      await tick(1000)
      expect(server.record.checked).toEqual({ a: 1 })
      sync.setMark("a", false)
      await tick(1000)
      expect(server.record.checked).toEqual({})
    })

    it("no storage at all: the list is kept in memory and sent", async () => {
      const server = fakeServer({ record: REC() })
      server.postFails = true
      const sync = load()({
        fetchFn: server.fetchFn,
        storage: null,
        onState() {},
      })
      sync.start()
      await tick(10)
      sync.setMark("a", true)
      await tick(1000)
      server.postFails = false
      sync.setMark("b", true)
      await tick(1000)
      expect(server.record.checked).toEqual({ a: 1, b: 1 })
    })

    it("only setItem throws: marks and un-marks still work and are sent", async () => {
      const storage = memoryStorage()
      storage.setItem = () => {
        throw new Error("full")
      }
      storage.removeItem = k => {
        delete storage.data[k]
      }
      const server = fakeServer({ record: REC() })
      server.postFails = true
      const sync = load()({
        fetchFn: server.fetchFn,
        storage,
        onState() {},
      })
      sync.start()
      await tick(10)
      sync.setMark("a", true)
      sync.setMark("b", true)
      sync.setMark("b", false)
      await tick(1000)
      server.postFails = false
      sync.setMark("c", true)
      await tick(1000)
      expect(server.record.checked).toEqual({ a: 1, c: 1 })
    })

    it("only removeItem throws: the list is still sent", async () => {
      const storage = memoryStorage()
      storage.removeItem = () => {
        throw new Error("blocked")
      }
      const server = fakeServer({ record: REC() })
      const { sync } = make({ server, storage })
      sync.start()
      await tick(10)
      sync.setMark("a", true)
      await tick(1000)
      expect(server.record.checked).toEqual({ a: 1 })
      sync.setMark("b", true)
      await tick(1000)
      expect(server.record.checked).toEqual({ a: 1, b: 1 })
    })

    it("uses the stored list again once a write works", async () => {
      const storage = memoryStorage()
      const realSet = storage.setItem
      let broken = true
      storage.setItem = (k, v) => {
        if (broken) throw new Error("full")
        realSet(k, v)
      }
      const server = fakeServer({ record: REC(), getDelay: 99999 })
      const { sync } = make({ server, storage })
      sync.setMark("a", true)
      expect(LIST in storage.data).toBe(false)
      broken = false
      sync.setMark("b", true)
      expect(listOf(storage).marks).toEqual({ a: 1, b: 1 })
    })
  })
})

describe("leaving the password screen and coming back, before start()", () => {
  const LIST = "spanish-plan-v1-unsent"
  const SERVER = () => ({ checked: { "w1a-d0": 1 }, start: "2026-11-02" })
  const unsent = () =>
    memoryStorage({ [LIST]: JSON.stringify({ marks: { "w1a-d5": 1 } }) })

  for (const name of ["pageVisible", "flush"]) {
    it(`${name}() makes no request before start(); start() then loads and sends`, async () => {
      const server = fakeServer({ record: SERVER() })
      server.status = 401 // no login yet
      const { sync, loginNeeded } = make({ server, storage: unsent() })
      sync[name]()
      await tick(60000)
      expect(server.gets).toBe(0)
      expect(server.fetchFn).not.toHaveBeenCalled()
      expect(loginNeeded).not.toHaveBeenCalled()

      // the password is accepted
      server.status = null
      sync.start()
      await tick(1000)
      expect(sync.getState().checked).toEqual({ "w1a-d0": 1, "w1a-d5": 1 })
      expect(server.posts).toHaveLength(1)
      expect(server.posts[0].checked).toEqual({ "w1a-d0": 1, "w1a-d5": 1 })

      // and later marks are sent
      sync.setMark("w1a-d6", true)
      await tick(1000)
      expect(server.posts).toHaveLength(2)
      expect(server.record.checked).toEqual({
        "w1a-d0": 1,
        "w1a-d5": 1,
        "w1a-d6": 1,
      })
    })
  }

  it("start() after a 401 on its own first GET still works once the login is back (resume)", async () => {
    const server = fakeServer({ record: SERVER() })
    server.status = 401
    const { sync, loginNeeded } = make({ server, storage: unsent() })
    sync.start()
    await tick(10)
    expect(loginNeeded).toHaveBeenCalledTimes(1)
    server.status = null
    sync.resume()
    await tick(1000)
    expect(server.posts).toHaveLength(1)
  })
})

// The page showing again, or the signal coming back (spec 72).
describe("refreshing when the page shows again", () => {
  const REC = () => ({ checked: { x: 1 }, start: "2026-11-02" })
  const NEWER = () => ({ checked: { x: 1, z: 1 }, start: "2026-11-02" })

  async function loaded(opts = {}) {
    const server = fakeServer({ record: REC(), ...opts })
    const made = make({ server })
    made.sync.start()
    await tick(1010)
    expect(made.sync.getState().checked).toEqual({ x: 1 })
    return { server, ...made }
  }

  it("after 31 s it GETs and shows a newer server record, with no POST", async () => {
    const { server, sync, states, storage } = await loaded()
    server.record = NEWER()
    await tick(31000)
    sync.pageVisible()
    await tick(10)
    expect(server.gets).toBe(2)
    expect(server.posts).toHaveLength(0)
    expect(sync.getState()).toEqual(NEWER())
    expect(states.at(-1)).toEqual(NEWER())
    expect(JSON.parse(storage.data[KEY])).toEqual(NEWER())
  })

  it("within 30 s with nothing unsent it makes no request", async () => {
    const { server, sync } = await loaded()
    server.record = NEWER()
    // the good GET answered at 0 ms; loaded() has run 1010 ms
    await tick(28000)
    sync.pageVisible() // 29.01 s
    await tick(990)
    sync.pageVisible() // exactly 30 s is not more than 30 s
    await tick(0)
    expect(server.gets).toBe(1)
    expect(sync.getState().checked).toEqual({ x: 1 })
    await tick(1)
    sync.pageVisible() // 30.001 s
    await tick(10)
    expect(server.gets).toBe(2)
    expect(sync.getState().checked).toEqual({ x: 1, z: 1 })
  })

  it("a refresh counts from the last good GET, so a second one right after makes no request", async () => {
    const { server, sync } = await loaded()
    await tick(31000)
    sync.pageVisible()
    await tick(10)
    sync.pageVisible()
    await tick(10)
    expect(server.gets).toBe(2)
  })

  it("after a failed first load it loads, and shows the record", async () => {
    const server = fakeServer({ record: REC(), getFails: true })
    const { sync, states } = make({ server })
    sync.start()
    await tick(10)
    expect(states).toHaveLength(1)
    server.getFails = false
    sync.pageVisible()
    await tick(10)
    expect(server.gets).toBe(2)
    expect(sync.getState()).toEqual(REC())
    expect(server.posts).toHaveLength(0)
  })

  it("a failed refresh keeps the screen and the phone copy, and nothing retries it", async () => {
    const { server, sync, states, storage } = await loaded()
    const shown = states.length
    const phone = storage.data[KEY]
    await tick(31000)
    server.getFails = true
    sync.pageVisible()
    await tick(120000)
    expect(server.gets).toBe(2)
    expect(server.posts).toHaveLength(0)
    expect(states).toHaveLength(shown)
    expect(sync.getState()).toEqual(REC())
    expect(storage.data[KEY]).toBe(phone)
  })

  it("a refresh with something unsent sends it, even inside 30 s", async () => {
    const { server, sync } = await loaded()
    server.postFails = true
    sync.setMark("a", true)
    await tick(600)
    expect(server.posts).toHaveLength(1)
    server.postFails = false
    sync.pageVisible()
    await tick(100)
    expect(server.record.checked).toEqual({ x: 1, a: 1 })
  })

  it("a mark made while the refresh GET is in flight stays on screen and is posted", async () => {
    const { server, sync } = await loaded({ getDelay: 1000 })
    server.record = NEWER()
    await tick(31000)
    sync.pageVisible()
    await tick(300)
    sync.setMark("m", true)
    expect(sync.getState().checked).toEqual({ x: 1, m: 1 })
    await tick(700) // the GET answers
    expect(sync.getState().checked).toEqual({ x: 1, z: 1, m: 1 })
    await tick(10)
    expect(server.posts).toHaveLength(1)
    expect(server.posts[0].checked).toEqual({ x: 1, z: 1, m: 1 })
    expect(server.record.checked).toEqual({ x: 1, z: 1, m: 1 })
  })

  it("an un-mark made while the refresh GET is in flight wins over the server's mark and is posted", async () => {
    const { server, sync } = await loaded({ getDelay: 1000 })
    await tick(31000)
    sync.pageVisible()
    await tick(300)
    sync.setMark("x", false)
    expect(sync.getState().checked).toEqual({})
    await tick(710)
    expect(sync.getState().checked).toEqual({})
    await tick(10)
    expect(server.posts).toHaveLength(1)
    expect(server.record.checked).toEqual({})
  })

  it("two calls together (online and visible on wake) make one GET", async () => {
    const { server, sync } = await loaded({ getDelay: 1000 })
    await tick(31000)
    sync.pageVisible()
    sync.pageVisible()
    await tick(1100)
    sync.pageVisible() // the good GET just answered: not stale
    await tick(1100)
    expect(server.gets).toBe(2)
  })

  it("a mark made while the refresh GET runs, which then fails, is retried like any unsent mark", async () => {
    const { server, sync } = await loaded({ getDelay: 1000 })
    await tick(31000)
    server.getFails = true
    sync.pageVisible()
    await tick(300)
    sync.setMark("m", true)
    await tick(700) // the GET fails
    server.getFails = false
    await tick(5000)
    await tick(1100)
    expect(server.record.checked).toEqual({ x: 1, m: 1 })
  })

  it("a refresh that answers 401 asks for the login, and resume() shows the newer record", async () => {
    const { server, sync, loginNeeded, states } = await loaded()
    server.record = NEWER()
    await tick(31000)
    server.status = 401
    sync.pageVisible()
    await tick(10)
    expect(loginNeeded).toHaveBeenCalledTimes(1)
    expect(sync.getState()).toEqual(REC())
    server.status = null
    sync.pageVisible() // waiting for the login: no request
    await tick(60000)
    expect(server.gets).toBe(2) // nothing while waiting
    sync.resume()
    await tick(10)
    expect(server.gets).toBe(3)
    expect(sync.getState()).toEqual(NEWER())
    expect(states.at(-1)).toEqual(NEWER())
    expect(server.posts).toHaveLength(0)
  })

  it("once a good GET has cleared the 401, resume() sends nothing", async () => {
    const { server, sync } = await loaded()
    await tick(31000)
    server.status = 401
    sync.pageVisible()
    await tick(10)
    server.status = null
    sync.resume()
    await tick(10)
    expect(server.gets).toBe(3)
    sync.resume()
    await tick(10)
    expect(server.gets).toBe(3)
    expect(server.posts).toHaveLength(0)
  })

  it("makes no request before start()", async () => {
    const server = fakeServer({ record: REC() })
    const { sync } = make({ server })
    await tick(60000)
    sync.pageVisible()
    await tick(10)
    expect(server.fetchFn).not.toHaveBeenCalled()
  })

  it("a clock set back counts as stale instead of blocking refreshes", async () => {
    const { server, sync } = await loaded()
    server.record = NEWER()
    vi.setSystemTime(Date.now() - 3600000)
    sync.pageVisible()
    await tick(10)
    expect(server.gets).toBe(2)
    expect(sync.getState()).toEqual(NEWER())
  })

  // The listener is outside the tested block, so this only checks that the page
  // wires "online" to pageVisible(); what pageVisible() does is tested above.
  it("the page listens for the signal coming back", () => {
    expect(html).toMatch(
      /window\.addEventListener\("online",\s*function\(\)\{\s*sync\.pageVisible\(\)/,
    )
  })
})
