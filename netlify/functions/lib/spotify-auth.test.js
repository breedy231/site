import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const store = {
  get: vi.fn(),
  setJSON: vi.fn(),
  delete: vi.fn(),
}
const exchangeCode = vi.fn()

vi.mock("./spotify.js", () => ({
  store: vi.fn(() => store),
  authorizeUrl: vi.fn(
    (_req, state) => `https://accounts.spotify.test/authorize?state=${state}`,
  ),
  exchangeCode: (...args) => exchangeCode(...args),
}))

const handler = (await import("../spotify-auth.js")).default

const NOW = new Date("2026-12-13T12:00:00Z")
const ORIGIN = "https://site.example"
const ENDPOINT = `${ORIGIN}/api/spotify-auth`
const KEY = "tracker-secret"
const STATE = "0123456789abcdef0123456789abcdef"
const CODE = "auth-code-123"
const CLIENT_SECRET = "client-secret-xyz"

const ENV_NAMES = ["SPOTIFY_CLIENT_ID", "SPOTIFY_CLIENT_SECRET", "TRACKER_KEY"]
const savedEnv = {}
let consoleSpies

// post() sends the right key; post(null) sends no key header at all.
const post = (key = KEY) =>
  handler(
    new Request(ENDPOINT, {
      method: "POST",
      headers: key === null ? {} : { "x-tracker-key": key },
    }),
  )
const get = (query = "") =>
  handler(new Request(`${ENDPOINT}${query}`, { method: "GET" }))

const expectRedirect = (res, result) => {
  expect(res.status).toBe(302)
  expect(res.headers.get("Location")).toBe(
    `${ORIGIN}/pages-per-day/?spotify=${result}`,
  )
}

const storeUntouched = () => {
  expect(store.get).not.toHaveBeenCalled()
  expect(store.setJSON).not.toHaveBeenCalled()
  expect(store.delete).not.toHaveBeenCalled()
}

const savedState = (overrides = {}) =>
  store.get.mockResolvedValue({
    state: STATE,
    expires_at: NOW.getTime() + 5 * 60_000,
    ...overrides,
  })

// No code, state, key or client secret may reach the log.
function expectNothingSensitiveLogged() {
  const logged = JSON.stringify(
    consoleSpies.flatMap(spy => spy.mock.calls.map(c => c.map(String))),
  )
  for (const secret of [CODE, STATE, KEY, CLIENT_SECRET]) {
    expect(logged).not.toContain(secret)
  }
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
  for (const n of ENV_NAMES) savedEnv[n] = process.env[n]
  process.env.SPOTIFY_CLIENT_ID = "client-id-123"
  process.env.SPOTIFY_CLIENT_SECRET = CLIENT_SECRET
  process.env.TRACKER_KEY = KEY
  store.get.mockReset()
  store.setJSON.mockReset()
  store.delete.mockReset()
  exchangeCode.mockReset()
  exchangeCode.mockResolvedValue({})
  consoleSpies = ["log", "info", "warn", "error", "debug"].map(m =>
    vi.spyOn(console, m).mockImplementation(() => {}),
  )
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  for (const n of ENV_NAMES) {
    if (savedEnv[n] === undefined) delete process.env[n]
    else process.env[n] = savedEnv[n]
  }
})

describe("missing Spotify app credentials", () => {
  it.each(["SPOTIFY_CLIENT_ID", "SPOTIFY_CLIENT_SECRET"])(
    "answers 503 for every method when %s is missing",
    async name => {
      delete process.env[name]
      for (const method of ["GET", "POST", "PUT", "DELETE"]) {
        const res = await handler(
          new Request(`${ENDPOINT}?code=${CODE}&state=${STATE}`, {
            method,
            headers: { "x-tracker-key": KEY },
          }),
        )
        expect(res.status).toBe(503)
        expect((await res.json()).error).toMatch(/not configured/)
      }
      storeUntouched()
      expect(exchangeCode).not.toHaveBeenCalled()
    },
  )
})

describe("POST (start the connect)", () => {
  it("answers 503 when TRACKER_KEY is unset", async () => {
    delete process.env.TRACKER_KEY
    const res = await post("anything")
    expect(res.status).toBe(503)
    expect(await res.json()).toEqual({ error: "TRACKER_KEY not configured" })
    storeUntouched()
  })

  it("answers 401 with no key header", async () => {
    const res = await post(null)
    expect(res.status).toBe(401)
    storeUntouched()
  })

  it("answers 401 with a wrong key", async () => {
    const res = await post("wrong")
    expect(res.status).toBe(401)
    storeUntouched()
  })

  it("saves a fresh state and answers the authorize URL", async () => {
    const res = await post()
    expect(res.status).toBe(200)
    const { url } = await res.json()

    expect(store.setJSON).toHaveBeenCalledTimes(1)
    const [key, saved] = store.setJSON.mock.calls[0]
    expect(key).toBe("oauth-state")
    expect(saved).toEqual({
      state: expect.stringMatching(/^[0-9a-f]{32}$/),
      expires_at: NOW.getTime() + 10 * 60_000,
    })
    expect(url).toContain(`state=${saved.state}`)
    expectNothingSensitiveLogged()
  })

  it("makes a different state for every POST", async () => {
    await post()
    await post()
    const [a, b] = store.setJSON.mock.calls.map(c => c[1].state)
    expect(a).not.toBe(b)
  })

  it("answers a JSON 500 when the state cannot be saved", async () => {
    store.setJSON.mockRejectedValue(new Error("blobs down"))
    const res = await post()
    expect(res.status).toBe(500)
    expect(res.headers.get("Content-Type")).toBe("application/json")
    const text = await res.text()
    expect(JSON.parse(text)).toEqual({
      error: "Could not start the Spotify connect",
    })
    const [, saved] = store.setJSON.mock.calls[0]
    expect(text).not.toContain(saved.state)
    expect(console.error).toHaveBeenCalledTimes(1)
    expectNothingSensitiveLogged()
  })
})

describe("other methods", () => {
  it.each(["PUT", "DELETE"])("answers 405 for %s", async method => {
    const res = await handler(
      new Request(ENDPOINT, { method, headers: { "x-tracker-key": KEY } }),
    )
    expect(res.status).toBe(405)
    storeUntouched()
  })
})

describe("GET (Spotify's redirect)", () => {
  it("redirects to ?spotify=denied on an error, without reading the store", async () => {
    const res = await get("?error=access_denied")
    expectRedirect(res, "denied")
    storeUntouched()
    expect(exchangeCode).not.toHaveBeenCalled()
  })

  it("rejects when nothing is stored", async () => {
    store.get.mockResolvedValue(null)
    const res = await get(`?code=${CODE}&state=${STATE}`)
    expectRedirect(res, "bad-state")
    expect(exchangeCode).not.toHaveBeenCalled()
    expect(store.delete).not.toHaveBeenCalled()
  })

  it.each([
    ["same length", "f".repeat(32)],
    ["different length", "short"],
    ["empty", ""],
  ])(
    "rejects a wrong state (%s) and keeps the saved state",
    async (_label, wrong) => {
      savedState()
      const res = await get(`?code=${CODE}&state=${wrong}`)
      expectRedirect(res, "bad-state")
      expect(exchangeCode).not.toHaveBeenCalled()
      expect(store.delete).not.toHaveBeenCalled()
      expectNothingSensitiveLogged()
    },
  )

  it("rejects a missing state parameter", async () => {
    savedState()
    const res = await get(`?code=${CODE}`)
    expectRedirect(res, "bad-state")
    expect(exchangeCode).not.toHaveBeenCalled()
  })

  it("rejects a request with no code", async () => {
    savedState()
    const res = await get(`?state=${STATE}`)
    expectRedirect(res, "bad-state")
    expect(exchangeCode).not.toHaveBeenCalled()
    expect(store.delete).not.toHaveBeenCalled()
  })

  it("rejects the right state once it has expired", async () => {
    savedState({ expires_at: NOW.getTime() - 1 })
    const res = await get(`?code=${CODE}&state=${STATE}`)
    expectRedirect(res, "bad-state")
    expect(exchangeCode).not.toHaveBeenCalled()
  })

  it("deletes the state, exchanges the code once and redirects connected", async () => {
    savedState()
    const order = []
    store.delete.mockImplementation(async () => order.push("delete"))
    exchangeCode.mockImplementation(async () => order.push("exchange"))

    const req = new Request(`${ENDPOINT}?code=${CODE}&state=${STATE}`)
    const res = await handler(req)

    expectRedirect(res, "connected")
    expect(order).toEqual(["delete", "exchange"])
    expect(store.delete).toHaveBeenCalledWith("oauth-state")
    expect(store.get).toHaveBeenCalledWith("oauth-state", { type: "json" })
    expect(exchangeCode).toHaveBeenCalledTimes(1)
    expect(exchangeCode).toHaveBeenCalledWith(req, CODE)
    expectNothingSensitiveLogged()
  })

  it("rejects a replay of the same redirect", async () => {
    // First call sees the saved state; delete() empties the fake store.
    let current = { state: STATE, expires_at: NOW.getTime() + 60_000 }
    store.get.mockImplementation(async () => current)
    store.delete.mockImplementation(async () => {
      current = null
    })
    const query = `?code=${CODE}&state=${STATE}`

    expectRedirect(await get(query), "connected")
    expectRedirect(await get(query), "bad-state")
    expect(exchangeCode).toHaveBeenCalledTimes(1)
  })

  it("redirects failed when the exchange rejects, state already deleted", async () => {
    savedState()
    exchangeCode.mockRejectedValue(
      new Error("Spotify token request failed (400): invalid_grant"),
    )
    const res = await get(`?code=${CODE}&state=${STATE}`)
    expectRedirect(res, "failed")
    expect(store.delete).toHaveBeenCalledTimes(1)
    expect(console.error).toHaveBeenCalledTimes(1)
    expectNothingSensitiveLogged()
  })

  it("redirects failed when the saved state cannot be read", async () => {
    store.get.mockRejectedValue(new Error("blobs down"))
    const res = await get(`?code=${CODE}&state=${STATE}`)
    expectRedirect(res, "failed")
    expect(exchangeCode).not.toHaveBeenCalled()
    expect(store.delete).not.toHaveBeenCalled()
    expect(console.error).toHaveBeenCalledTimes(1)
    expectNothingSensitiveLogged()
  })

  it.each([
    ["state is a number", { state: 12345 }],
    ["state is missing", { state: undefined }],
    ["expires_at is a string", { expires_at: "soon" }],
    ["expires_at is missing", { expires_at: undefined }],
  ])(
    "redirects bad-state, without throwing, when the saved %s",
    async (_label, overrides) => {
      savedState(overrides)
      const res = await get(`?code=${CODE}&state=${STATE}`)
      expectRedirect(res, "bad-state")
      expect(exchangeCode).not.toHaveBeenCalled()
      expect(store.delete).not.toHaveBeenCalled()
    },
  )

  it("redirects bad-state when the saved blob is not an object", async () => {
    store.get.mockResolvedValue("garbage")
    const res = await get(`?code=${CODE}&state=${STATE}`)
    expectRedirect(res, "bad-state")
    expect(exchangeCode).not.toHaveBeenCalled()
  })

  it("redirects failed, without exchanging, when the state cannot be deleted", async () => {
    savedState()
    store.delete.mockRejectedValue(new Error("blobs down"))
    const res = await get(`?code=${CODE}&state=${STATE}`)
    expectRedirect(res, "failed")
    expect(exchangeCode).not.toHaveBeenCalled()
    expect(console.error).toHaveBeenCalledTimes(1)
    expectNothingSensitiveLogged()
  })

  it("redirects to the origin of the request", async () => {
    const res = await handler(
      new Request("https://branch--site.netlify.app/api/spotify-auth?error=x"),
    )
    expect(res.headers.get("Location")).toBe(
      "https://branch--site.netlify.app/pages-per-day/?spotify=denied",
    )
  })
})
