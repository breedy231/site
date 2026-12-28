import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { createTrendingRequest } from "./trendingRequest.js"

const WORDS = ["Alpha", "Beta", "Gamma"]

function okResponse(body) {
  return { ok: true, json: async () => body }
}

// A fetch whose answer the test settles by hand. Records the abort signal.
function deferredFetch() {
  const calls = []
  const fetchFn = vi.fn((url, init) => {
    let resolve
    let reject
    const promise = new Promise((res, rej) => {
      resolve = res
      reject = rej
    })
    calls.push({ url, init, resolve, reject })
    return promise
  })
  return { fetchFn, calls }
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  // Every test must leave no pending timer.
  const pending = vi.getTimerCount()
  vi.useRealTimers()
  expect(pending).toBe(0)
})

describe("createTrendingRequest", () => {
  it("resolves to the word list on a good answer", async () => {
    const fetchFn = vi.fn(async () => okResponse({ words: WORDS }))
    const request = createTrendingRequest({ fetchFn })
    await expect(request.run()).resolves.toEqual(WORDS)
    expect(fetchFn).toHaveBeenCalledTimes(1)
    expect(fetchFn.mock.calls[0][0]).toBe("/.netlify/functions/trending")
  })

  it("rejects on an HTTP error", async () => {
    const fetchFn = vi.fn(async () => ({ ok: false, json: async () => ({}) }))
    const request = createTrendingRequest({ fetchFn })
    await expect(request.run()).rejects.toThrow()
  })

  it("rejects when fetch itself fails", async () => {
    const fetchFn = vi.fn(async () => {
      throw new TypeError("network down")
    })
    const request = createTrendingRequest({ fetchFn })
    await expect(request.run()).rejects.toThrow("network down")
  })

  it("rejects on an empty list", async () => {
    const fetchFn = vi.fn(async () => okResponse({ words: [] }))
    const request = createTrendingRequest({ fetchFn })
    await expect(request.run()).rejects.toThrow()
  })

  it("rejects when words is missing or not a list", async () => {
    for (const body of [{}, { words: "nope" }, null]) {
      const request = createTrendingRequest({
        fetchFn: async () => okResponse(body),
      })
      await expect(request.run()).rejects.toThrow()
    }
  })

  it("rejects when the body is not JSON", async () => {
    const request = createTrendingRequest({
      fetchFn: async () => ({
        ok: true,
        json: async () => {
          throw new SyntaxError("bad json")
        },
      }),
    })
    await expect(request.run()).rejects.toThrow()
  })

  it("calls the default fetch as a plain function, not as a method", async () => {
    const seen = []
    vi.stubGlobal("fetch", function () {
      seen.push(this)
      return Promise.resolve(okResponse({ words: WORDS }))
    })
    try {
      const request = createTrendingRequest()
      await expect(request.run()).resolves.toEqual(WORDS)
      expect(seen).toHaveLength(1)
      // A plain call: `this` is undefined, not the request object.
      expect(seen[0]).toBeUndefined()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it("gives null when cancelled before the answer", async () => {
    const { fetchFn, calls } = deferredFetch()
    const request = createTrendingRequest({ fetchFn })
    const result = request.run()
    request.cancel()
    calls[0].resolve(okResponse({ words: WORDS }))
    await expect(result).resolves.toBeNull()
  })

  it("gives null when cancelled before a failure", async () => {
    const { fetchFn, calls } = deferredFetch()
    const request = createTrendingRequest({ fetchFn })
    const result = request.run()
    request.cancel()
    calls[0].reject(new Error("boom"))
    await expect(result).resolves.toBeNull()
  })

  it("gives null on cancel even if the fetch never answers", async () => {
    const { fetchFn, calls } = deferredFetch()
    const request = createTrendingRequest({ fetchFn })
    const result = request.run()
    request.cancel()
    await expect(result).resolves.toBeNull()
    expect(calls[0].init.signal.aborted).toBe(true)
  })

  it("gives null when cancelled while the body is still being read", async () => {
    let finishBody
    const fetchFn = vi.fn(async () => ({
      ok: true,
      json: () =>
        new Promise(resolve => {
          finishBody = () => resolve({ words: WORDS })
        }),
    }))
    const request = createTrendingRequest({ fetchFn })
    const result = request.run()
    await vi.advanceTimersByTimeAsync(0)
    request.cancel()
    finishBody()
    await expect(result).resolves.toBeNull()
  })

  it("rejects and aborts when there is no answer in 15 s", async () => {
    const { fetchFn, calls } = deferredFetch()
    const request = createTrendingRequest({ fetchFn })
    const result = request.run()
    const outcome = result.then(
      () => "resolved",
      err => err,
    )
    await vi.advanceTimersByTimeAsync(14999)
    expect(calls[0].init.signal.aborted).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(await outcome).toBeInstanceOf(Error)
    expect(calls[0].init.signal.aborted).toBe(true)
  })

  it("times out even when fetch ignores the signal", async () => {
    const fetchFn = vi.fn(() => new Promise(() => {}))
    const request = createTrendingRequest({ fetchFn })
    const outcome = request.run().then(
      () => "resolved",
      err => err,
    )
    await vi.advanceTimersByTimeAsync(15000)
    expect(await outcome).toBeInstanceOf(Error)
  })

  it("covers reading the body in the 15 s limit", async () => {
    const fetchFn = vi.fn(async () => ({
      ok: true,
      json: () => new Promise(() => {}),
    }))
    const request = createTrendingRequest({ fetchFn })
    const outcome = request.run().then(
      () => "resolved",
      err => err,
    )
    await vi.advanceTimersByTimeAsync(15000)
    expect(await outcome).toBeInstanceOf(Error)
  })

  it("does not time out a run that answered in time", async () => {
    const fetchFn = vi.fn(async () => okResponse({ words: WORDS }))
    const request = createTrendingRequest({ fetchFn })
    await request.run()
    // afterEach asserts the timer is gone; nothing fires later either.
    await vi.advanceTimersByTimeAsync(20000)
  })

  it("run() after cancel() works, and the old answer still gives null", async () => {
    const { fetchFn, calls } = deferredFetch()
    const request = createTrendingRequest({ fetchFn })
    const first = request.run()
    request.cancel()
    const second = request.run()
    calls[1].resolve(okResponse({ words: ["New"] }))
    await expect(second).resolves.toEqual(["New"])
    // The first fetch answers last.
    calls[0].resolve(okResponse({ words: ["Old"] }))
    await expect(first).resolves.toBeNull()
  })

  it("a cancelled run's late failure does not hurt the later run", async () => {
    const { fetchFn, calls } = deferredFetch()
    const request = createTrendingRequest({ fetchFn })
    const first = request.run()
    request.cancel()
    const second = request.run()
    calls[0].reject(new Error("late"))
    calls[1].resolve(okResponse({ words: WORDS }))
    await expect(first).resolves.toBeNull()
    await expect(second).resolves.toEqual(WORDS)
  })

  it("cancel() with nothing running, or after an answer, does nothing", async () => {
    const fetchFn = vi.fn(async () => okResponse({ words: WORDS }))
    const request = createTrendingRequest({ fetchFn })
    request.cancel()
    await expect(request.run()).resolves.toEqual(WORDS)
    request.cancel()
    await expect(request.run()).resolves.toEqual(WORDS)
  })
})
