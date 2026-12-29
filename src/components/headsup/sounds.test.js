import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

// sounds.js keeps its buffers and load promise at module level, so every
// test imports a fresh copy.
async function freshSounds() {
  vi.resetModules()
  return (await import("./sounds.js")).sounds
}

function okReply() {
  return {
    ok: true,
    arrayBuffer: async () => new ArrayBuffer(8),
  }
}

// fetch fake: `plan` is a function (path, callNumberForPath) -> a reply, or
// throws to simulate a network failure.
function stubFetch(plan) {
  const calls = []
  const perPath = {}
  const fake = vi.fn(async path => {
    calls.push(path)
    perPath[path] = (perPath[path] ?? 0) + 1
    return plan(path, perPath[path])
  })
  vi.stubGlobal("fetch", fake)
  return { fake, calls }
}

describe("sounds.load", () => {
  let decode

  beforeEach(() => {
    decode = vi.fn(async () => ({ decoded: true }))
    class FakeAudioContext {
      constructor() {
        this.state = "running"
        this.destination = {}
      }
      resume() {
        return Promise.resolve()
      }
      decodeAudioData(data) {
        return decode(data)
      }
    }
    vi.stubGlobal("window", { AudioContext: FakeAudioContext })
    vi.stubGlobal("document", {
      addEventListener() {},
      visibilityState: "visible",
    })
    vi.stubGlobal("localStorage", {
      getItem: () => null,
      setItem() {},
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("tries again on the next call when every file failed", async () => {
    const { fake } = stubFetch((path, n) => {
      if (n === 1) throw new Error("offline")
      return okReply()
    })
    const sounds = await freshSounds()

    await sounds.load()
    expect(sounds.getAudioDebug().buffersLoaded).toBe(0)
    expect(fake).toHaveBeenCalledTimes(5)

    await sounds.load()
    expect(sounds.getAudioDebug().buffersLoaded).toBe(5)
    expect(fake).toHaveBeenCalledTimes(10)
  })

  it("fetches only the missing file on the second call", async () => {
    const { calls } = stubFetch((path, n) => {
      if (path.includes("game-sound-wrong") && n === 1) {
        throw new Error("blip")
      }
      return okReply()
    })
    const sounds = await freshSounds()

    await sounds.load()
    expect(sounds.getAudioDebug().buffersLoaded).toBe(4)
    expect(calls).toHaveLength(5)

    await sounds.load()
    expect(sounds.getAudioDebug().buffersLoaded).toBe(5)
    expect(calls).toHaveLength(6)
    expect(calls[5]).toContain("game-sound-wrong")
  })

  it("does not decode a reply that is not ok", async () => {
    stubFetch(path => {
      if (path.includes("game-sound-correct")) {
        return {
          ok: false,
          status: 404,
          arrayBuffer: async () => new ArrayBuffer(8),
        }
      }
      return okReply()
    })
    const sounds = await freshSounds()

    await sounds.load()
    expect(decode).toHaveBeenCalledTimes(4)
    expect(sounds.getAudioDebug().buffersLoaded).toBe(4)
  })

  it("never rejects when decoding fails, and play stays silent", async () => {
    stubFetch(() => okReply())
    decode.mockRejectedValue(new Error("bad audio"))
    const sounds = await freshSounds()

    await sounds.load()
    expect(sounds.getAudioDebug().buffersLoaded).toBe(0)
    expect(() => sounds.play("correct")).not.toThrow()
  })

  it("fetches each file once for two calls during one load", async () => {
    const { fake } = stubFetch(() => okReply())
    const sounds = await freshSounds()

    const a = sounds.load()
    const b = sounds.load()
    expect(b).toBe(a)
    await Promise.all([a, b])

    expect(fake).toHaveBeenCalledTimes(5)
    expect(sounds.getAudioDebug().buffersLoaded).toBe(5)
  })

  it("does not fetch again once all five are loaded", async () => {
    const { fake } = stubFetch(() => okReply())
    const sounds = await freshSounds()

    await sounds.load()
    await sounds.load()
    await sounds.load()

    expect(fake).toHaveBeenCalledTimes(5)
  })
})
