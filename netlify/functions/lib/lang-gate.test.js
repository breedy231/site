import { readFileSync } from "node:fs"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

// The Spanish tracker is plain HTML served as-is, so its on-load login check is
// pulled out of the page between `// gate:begin` and `// gate:end` markers.
const html = readFileSync(
  new URL("../../../public/lang/index.html", import.meta.url),
  "utf8",
)

function load() {
  const start = html.indexOf("// gate:begin")
  const end = html.indexOf("// gate:end")
  expect(start).toBeGreaterThan(-1)
  expect(end).toBeGreaterThan(start)
  const code = html.slice(start, end)
  return new Function(`${code}; return runLangGate`)()
}

const KEY = "spanish-plan-v1"
const SAVED = JSON.stringify({ checked: { "w1a-d0": 1 }, start: "2026-11-09" })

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

// An /api/auth answer. `body` may be an object, or a function that throws.
function answer(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => {
      if (typeof body === "function") return body()
      return body
    },
  }
}
const notJson = () => {
  throw new SyntaxError("Unexpected token <")
}

function run({ storage = memoryStorage({ [KEY]: SAVED }), fetchFn }) {
  const calls = []
  const showGate = vi.fn(() => calls.push("showGate"))
  const hideGate = vi.fn(() => calls.push("hideGate"))
  const start = vi.fn(() => calls.push("start"))
  load()({ fetchFn, storage, showGate, hideGate, start })
  return { showGate, hideGate, start, calls, storage }
}

// A fetch whose answer is given later by calling `settle`.
function deferred() {
  let settle, fail
  const p = new Promise((res, rej) => {
    settle = res
    fail = rej
  })
  const fetchFn = vi.fn(() => p)
  return { fetchFn, settle, fail }
}

const tick = ms => vi.advanceTimersByTimeAsync(ms)

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe("the request", () => {
  it("asks /api/auth with the cookie", async () => {
    const fetchFn = vi.fn(async () => answer(200, { authed: true }))
    run({ fetchFn })
    await tick(0)
    expect(fetchFn).toHaveBeenCalledTimes(1)
    expect(fetchFn.mock.calls[0][0]).toBe("/api/auth")
    expect(fetchFn.mock.calls[0][1]).toMatchObject({
      credentials: "same-origin",
    })
  })

  it("does not write either storage key", async () => {
    const storage = memoryStorage({ [KEY]: SAVED })
    const setItem = vi.spyOn(storage, "setItem")
    const removeItem = vi.spyOn(storage, "removeItem")
    run({
      storage,
      fetchFn: async () => {
        throw new Error("offline")
      },
    })
    await tick(10000)
    expect(setItem).not.toHaveBeenCalled()
    expect(removeItem).not.toHaveBeenCalled()
  })
})

describe.each([
  ["with a saved copy", memoryStorage({ [KEY]: SAVED })],
  ["without a saved copy", memoryStorage()],
])("clear answers, %s", (_name, storage) => {
  it("200 authed: true hides the gate and starts", async () => {
    const t = run({
      storage,
      fetchFn: async () => answer(200, { authed: true }),
    })
    await tick(0)
    expect(t.calls).toEqual(["hideGate", "start"])
  })

  it("200 authed: false shows the gate", async () => {
    const t = run({
      storage,
      fetchFn: async () => answer(200, { authed: false }),
    })
    await tick(0)
    expect(t.calls).toEqual(["showGate"])
  })

  it("401 shows the gate", async () => {
    const t = run({
      storage,
      fetchFn: async () => answer(401, { authed: false }),
    })
    await tick(0)
    expect(t.calls).toEqual(["showGate"])
  })

  it("403 shows the gate", async () => {
    const t = run({ storage, fetchFn: async () => answer(403, notJson) })
    await tick(0)
    expect(t.calls).toEqual(["showGate"])
  })
})

describe("anything else", () => {
  const cases = {
    "a rejected fetch": () => Promise.reject(new Error("offline")),
    "a fetch that throws": () => {
      throw new Error("offline")
    },
    "a 500": async () => answer(500, { error: "x" }),
    "a 404": async () => answer(404, notJson),
    "a 429": async () => answer(429, { authed: false }),
    "a body that is not JSON": async () => answer(200, notJson),
    "a body with no authed": async () => answer(200, {}),
    "a body that is null": async () => answer(200, null),
    "a string authed": async () => answer(200, { authed: "true" }),
    "a numeric authed": async () => answer(200, { authed: 1 }),
  }
  for (const [name, fetchFn] of Object.entries(cases)) {
    it(`${name}: with a saved copy shows the plan`, async () => {
      const t = run({ fetchFn })
      await tick(0)
      expect(t.calls).toEqual(["hideGate", "start"])
    })
    it(`${name}: without a saved copy shows the gate`, async () => {
      const t = run({ storage: memoryStorage(), fetchFn })
      await tick(0)
      expect(t.calls).toEqual(["showGate"])
    })
  }
})

describe("what counts as a saved copy", () => {
  const offline = () => Promise.reject(new Error("offline"))
  const shows = async raw => {
    const t = run({ storage: memoryStorage({ [KEY]: raw }), fetchFn: offline })
    await tick(0)
    return t.calls
  }

  it("an object with a plain checked object counts", async () => {
    expect(await shows(JSON.stringify({ checked: {} }))).toEqual([
      "hideGate",
      "start",
    ])
  })

  for (const [name, raw] of Object.entries({
    "damaged text": "{not json",
    "a number": "5",
    null: "null",
    "an array": "[]",
    "an object with no checked": JSON.stringify({ start: "2026-11-09" }),
    "checked null": JSON.stringify({ checked: null }),
    "checked an array": JSON.stringify({ checked: [1] }),
    "checked a string": JSON.stringify({ checked: "x" }),
    "empty text": "",
  })) {
    it(`${name} counts as none`, async () => {
      expect(await shows(raw)).toEqual(["showGate"])
    })
  }

  it("nothing saved counts as none", async () => {
    const t = run({ storage: memoryStorage(), fetchFn: offline })
    await tick(0)
    expect(t.calls).toEqual(["showGate"])
  })

  it("storage that throws counts as none", async () => {
    const storage = {
      getItem: () => {
        throw new Error("blocked")
      },
    }
    const t = run({ storage, fetchFn: offline })
    await tick(0)
    expect(t.calls).toEqual(["showGate"])
  })

  it("no storage at all counts as none", async () => {
    const t = run({ storage: null, fetchFn: offline })
    await tick(0)
    expect(t.calls).toEqual(["showGate"])
  })

  it("the saved copy is read when the answer comes, not before", async () => {
    const storage = memoryStorage()
    const d = deferred()
    const t = run({ storage, fetchFn: d.fetchFn })
    storage.data[KEY] = SAVED
    d.fail(new Error("offline"))
    await tick(0)
    expect(t.calls).toEqual(["hideGate", "start"])
  })
})

describe("no answer for 5 s", () => {
  it("with a saved copy shows the plan after 5 s, not before", async () => {
    const d = deferred()
    const t = run({ fetchFn: d.fetchFn })
    await tick(4999)
    expect(t.calls).toEqual([])
    await tick(1)
    expect(t.calls).toEqual(["hideGate", "start"])
  })

  it("showing the plan after 5 s writes neither storage key", async () => {
    const storage = memoryStorage({ [KEY]: SAVED })
    const setItem = vi.spyOn(storage, "setItem")
    const removeItem = vi.spyOn(storage, "removeItem")
    const d = deferred()
    const t = run({ storage, fetchFn: d.fetchFn })
    await tick(5000)
    expect(t.calls).toEqual(["hideGate", "start"])
    expect(setItem).not.toHaveBeenCalled()
    expect(removeItem).not.toHaveBeenCalled()
  })

  it("without a saved copy does nothing, however long", async () => {
    const d = deferred()
    const t = run({ storage: memoryStorage(), fetchFn: d.fetchFn })
    await tick(60000)
    expect(t.calls).toEqual([])
  })

  it("an answer before 5 s clears the timer: nothing runs twice", async () => {
    const d = deferred()
    const t = run({ fetchFn: d.fetchFn })
    await tick(2000)
    d.settle(answer(200, { authed: true }))
    await tick(0)
    expect(t.calls).toEqual(["hideGate", "start"])
    await tick(10000)
    expect(t.calls).toEqual(["hideGate", "start"])
    expect(vi.getTimerCount()).toBe(0)
  })

  it("a failure before 5 s clears the timer too", async () => {
    const d = deferred()
    const t = run({ fetchFn: d.fetchFn })
    await tick(1000)
    d.fail(new Error("offline"))
    await tick(0)
    expect(t.calls).toEqual(["hideGate", "start"])
    await tick(10000)
    expect(t.calls).toEqual(["hideGate", "start"])
  })

  it("a late authed: true starts again (the page turns that into a resume)", async () => {
    const d = deferred()
    const t = run({ fetchFn: d.fetchFn })
    await tick(5000)
    d.settle(answer(200, { authed: true }))
    await tick(0)
    expect(t.calls).toEqual(["hideGate", "start", "hideGate", "start"])
  })

  it("a late authed: false shows the gate", async () => {
    const d = deferred()
    const t = run({ fetchFn: d.fetchFn })
    await tick(5000)
    d.settle(answer(200, { authed: false }))
    await tick(0)
    expect(t.calls).toEqual(["hideGate", "start", "showGate"])
  })

  it("a late 401 shows the gate", async () => {
    const d = deferred()
    const t = run({ fetchFn: d.fetchFn })
    await tick(5000)
    d.settle(answer(401, {}))
    await tick(0)
    expect(t.calls).toEqual(["hideGate", "start", "showGate"])
  })

  it("a late 403 shows the gate", async () => {
    const d = deferred()
    const t = run({ fetchFn: d.fetchFn })
    await tick(5000)
    d.settle(answer(403, {}))
    await tick(0)
    expect(t.calls).toEqual(["hideGate", "start", "showGate"])
  })

  for (const [name, settle] of Object.entries({
    "a late failure": d => d.fail(new Error("offline")),
    "a late 500": d => d.settle(answer(500, { error: "x" })),
    "a late body that is not JSON": d => d.settle(answer(200, notJson)),
    "a late body with no authed": d => d.settle(answer(200, {})),
  })) {
    it(`${name} calls neither hideGate nor start again`, async () => {
      const d = deferred()
      const t = run({ fetchFn: d.fetchFn })
      await tick(5000)
      expect(t.calls).toEqual(["hideGate", "start"])
      t.hideGate.mockClear()
      t.start.mockClear()
      settle(d)
      await tick(0)
      expect(t.hideGate).not.toHaveBeenCalled()
      expect(t.start).not.toHaveBeenCalled()
      expect(t.showGate).not.toHaveBeenCalled()
    })
  }
})

describe("with no saved copy only authed: true starts", () => {
  const storage = () => memoryStorage()
  for (const [name, fetchFn] of Object.entries({
    "authed: false": async () => answer(200, { authed: false }),
    "a 401": async () => answer(401, {}),
    "a 500": async () => answer(500, {}),
    "a rejected fetch": () => Promise.reject(new Error("offline")),
    "not JSON": async () => answer(200, notJson),
  })) {
    it(`${name} never calls start or hideGate`, async () => {
      const t = run({ storage: storage(), fetchFn })
      await tick(60000)
      expect(t.start).not.toHaveBeenCalled()
      expect(t.hideGate).not.toHaveBeenCalled()
    })
  }
})
