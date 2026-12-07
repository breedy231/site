import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("./trakt-tokens.js", () => ({
  getTokens: vi.fn(),
  refreshTokens: vi.fn(),
}))

const { getTokens, refreshTokens } = await import("./trakt-tokens.js")
const handler = (await import("../history.js")).default

const KEY = "correct horse battery staple"

function get(query = "", key) {
  return new Request(`https://example.test/api/history${query}`, {
    headers: key === undefined ? {} : { "X-Tracker-Key": key },
  })
}

const ok = () =>
  new Response("[]", {
    status: 200,
    headers: { "Content-Type": "application/json" },
  })

let fetchMock

beforeEach(() => {
  process.env.TRACKER_KEY = KEY
  getTokens.mockReset()
  refreshTokens.mockReset()
  getTokens.mockResolvedValue({ access_token: "old", refresh_token: "r-old" })
  refreshTokens.mockResolvedValue({ access_token: "new", refresh_token: "r" })
  fetchMock = vi.fn(async () => ok())
  vi.stubGlobal("fetch", fetchMock)
  vi.spyOn(console, "log").mockImplementation(() => {})
  vi.spyOn(console, "error").mockImplementation(() => {})
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  delete process.env.TRACKER_KEY
})

describe("history force-refresh", () => {
  it("ignores force-refresh without the key and serves the page normally", async () => {
    const res = await handler(get("?force-refresh=true"))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ tv: [], movies: [] })
    expect(refreshTokens).not.toHaveBeenCalled()
  })

  it("ignores force-refresh with a wrong key", async () => {
    const res = await handler(get("?force-refresh=true", "nope"))
    expect(res.status).toBe(200)
    expect(refreshTokens).not.toHaveBeenCalled()
  })

  it("ignores force-refresh when TRACKER_KEY is not set", async () => {
    delete process.env.TRACKER_KEY
    const res = await handler(get("?force-refresh=true", ""))
    expect(res.status).toBe(200)
    expect(refreshTokens).not.toHaveBeenCalled()
  })

  it("refreshes with the right key", async () => {
    const res = await handler(get("?force-refresh=true", KEY))
    expect(res.status).toBe(200)
    expect(refreshTokens).toHaveBeenCalledWith("r-old")
  })

  it("does not refresh on a normal request", async () => {
    await handler(get())
    expect(refreshTokens).not.toHaveBeenCalled()
  })
})

describe("history refresh failure", () => {
  it("still auto-refreshes on a Trakt 401, without any key", async () => {
    fetchMock.mockImplementation(async (url, init) =>
      init.headers.Authorization === "Bearer old"
        ? new Response("", { status: 401 })
        : ok(),
    )
    const res = await handler(get())
    expect(res.status).toBe(200)
    expect(refreshTokens).toHaveBeenCalledTimes(1)
  })

  it("does not echo Trakt's refresh error body to the public response", async () => {
    fetchMock.mockResolvedValue(new Response("", { status: 401 }))
    refreshTokens.mockRejectedValue(
      new Error('Token refresh failed (400): {"error":"invalid_grant-RAW"}'),
    )
    const res = await handler(get())
    const text = await res.text()
    expect(res.status).toBe(401)
    expect(JSON.parse(text).authRequired).toBe(true)
    expect(text).not.toContain("invalid_grant-RAW")
    expect(text).not.toContain("400")
    expect(console.error).toHaveBeenCalled()
  })
})
