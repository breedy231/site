import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const store = {
  get: vi.fn(),
  setJSON: vi.fn(),
}

vi.mock("@netlify/blobs", () => ({
  getStore: vi.fn(() => store),
}))

const { getStore } = await import("@netlify/blobs")
const { getTokens, refreshTokens, saveTokens } =
  await import("./trakt-tokens.js")

const ENV_NAMES = [
  "TRAKT_ACCESS_TOKEN",
  "TRAKT_REFRESH_TOKEN",
  "TRAKT_CLIENT_ID",
  "TRAKT_CLIENT_SECRET",
  "GATSBY_TRAKT_ACCESS_TOKEN",
  "GATSBY_TRAKT_REFRESH_TOKEN",
  "GATSBY_TRAKT_CLIENT_ID",
  "GATSBY_TRAKT_CLIENT_SECRET",
]

let fetchMock

beforeEach(() => {
  store.get.mockReset()
  store.setJSON.mockReset()
  getStore.mockClear()
  for (const name of ENV_NAMES) vi.stubEnv(name, "")
  fetchMock = vi.fn()
  vi.stubGlobal("fetch", fetchMock)
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe("getTokens", () => {
  it("returns stored tokens without writing", async () => {
    const stored = { access_token: "a", refresh_token: "r" }
    store.get.mockResolvedValue(stored)
    vi.stubEnv("TRAKT_ACCESS_TOKEN", "env-a")
    vi.stubEnv("TRAKT_REFRESH_TOKEN", "env-r")
    expect(await getTokens()).toEqual(stored)
    expect(store.setJSON).not.toHaveBeenCalled()
    expect(getStore).toHaveBeenCalledWith("trakt-auth", {
      consistency: "strong",
    })
    expect(store.get).toHaveBeenCalledWith("tokens", { type: "json" })
  })

  it("seeds from env when nothing is stored", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-12-06T00:00:00Z"))
    store.get.mockResolvedValue(null)
    vi.stubEnv("TRAKT_ACCESS_TOKEN", "env-a")
    vi.stubEnv("TRAKT_REFRESH_TOKEN", "env-r")
    const tokens = await getTokens()
    expect(tokens).toEqual({
      access_token: "env-a",
      refresh_token: "env-r",
      seeded_from_env: true,
      created_at: Math.floor(Date.parse("2026-12-06T00:00:00Z") / 1000),
    })
    expect(store.setJSON).toHaveBeenCalledTimes(1)
    expect(store.setJSON).toHaveBeenCalledWith("tokens", tokens)
  })

  it("treats a stored record without access_token as missing", async () => {
    store.get.mockResolvedValue({ refresh_token: "r" })
    vi.stubEnv("TRAKT_ACCESS_TOKEN", "env-a")
    vi.stubEnv("TRAKT_REFRESH_TOKEN", "env-r")
    const tokens = await getTokens()
    expect(tokens.access_token).toBe("env-a")
    expect(store.setJSON).toHaveBeenCalledTimes(1)
  })

  it("falls back to the GATSBY_-prefixed names", async () => {
    store.get.mockResolvedValue(null)
    vi.stubEnv("GATSBY_TRAKT_ACCESS_TOKEN", "g-a")
    vi.stubEnv("GATSBY_TRAKT_REFRESH_TOKEN", "g-r")
    const tokens = await getTokens()
    expect(tokens).toMatchObject({
      access_token: "g-a",
      refresh_token: "g-r",
      seeded_from_env: true,
    })
    expect(store.setJSON).toHaveBeenCalledWith("tokens", tokens)
  })

  it("prefers the unprefixed names", async () => {
    store.get.mockResolvedValue(null)
    vi.stubEnv("TRAKT_ACCESS_TOKEN", "a")
    vi.stubEnv("TRAKT_REFRESH_TOKEN", "r")
    vi.stubEnv("GATSBY_TRAKT_ACCESS_TOKEN", "g-a")
    vi.stubEnv("GATSBY_TRAKT_REFRESH_TOKEN", "g-r")
    expect(await getTokens()).toMatchObject({
      access_token: "a",
      refresh_token: "r",
    })
  })

  it.each([
    ["no env at all", {}],
    ["only an access token", { TRAKT_ACCESS_TOKEN: "a" }],
    ["only a refresh token", { TRAKT_REFRESH_TOKEN: "r" }],
  ])("returns null and writes nothing with %s", async (_name, env) => {
    store.get.mockResolvedValue(null)
    for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v)
    expect(await getTokens()).toBeNull()
    expect(store.setJSON).not.toHaveBeenCalled()
  })
})

describe("refreshTokens", () => {
  const trakt = (body, status = 200) =>
    new Response(typeof body === "string" ? body : JSON.stringify(body), {
      status,
    })

  beforeEach(() => {
    vi.stubEnv("TRAKT_CLIENT_ID", "cid")
    vi.stubEnv("TRAKT_CLIENT_SECRET", "csecret")
  })

  it("posts the refresh grant to Trakt", async () => {
    fetchMock.mockResolvedValue(
      trakt({ access_token: "na", refresh_token: "nr" }),
    )
    await refreshTokens("old-refresh")
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe("https://api.trakt.tv/oauth/token")
    expect(init.method).toBe("POST")
    expect(init.headers["User-Agent"]).toBeTruthy()
    expect(init.headers["Content-Type"]).toBe("application/json")
    expect(JSON.parse(init.body)).toMatchObject({
      grant_type: "refresh_token",
      refresh_token: "old-refresh",
      client_id: "cid",
      client_secret: "csecret",
    })
  })

  it("uses the GATSBY_-prefixed client credentials as a fallback", async () => {
    vi.stubEnv("TRAKT_CLIENT_ID", "")
    vi.stubEnv("TRAKT_CLIENT_SECRET", "")
    vi.stubEnv("GATSBY_TRAKT_CLIENT_ID", "gcid")
    vi.stubEnv("GATSBY_TRAKT_CLIENT_SECRET", "gsecret")
    fetchMock.mockResolvedValue(
      trakt({ access_token: "na", refresh_token: "nr" }),
    )
    await refreshTokens("old")
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({
      client_id: "gcid",
      client_secret: "gsecret",
    })
  })

  it("saves the new tokens before returning them", async () => {
    fetchMock.mockResolvedValue(
      trakt({
        access_token: "new-a",
        refresh_token: "new-r",
        expires_in: 7776000,
        created_at: 1700000000,
        ignored: "x",
      }),
    )
    let savedBeforeReturn = false
    store.setJSON.mockImplementation(async () => {
      savedBeforeReturn = true
    })
    const result = await refreshTokens("old")
    expect(savedBeforeReturn).toBe(true)
    expect(result).toMatchObject({
      access_token: "new-a",
      refresh_token: "new-r",
      expires_in: 7776000,
      created_at: 1700000000,
    })
    expect(store.setJSON).toHaveBeenCalledTimes(1)
    expect(store.setJSON).toHaveBeenCalledWith("tokens", result)
    expect(result).not.toHaveProperty("ignored")
  })

  it("throws with the status and writes nothing on a non-OK answer", async () => {
    fetchMock.mockResolvedValue(trakt("invalid_grant", 400))
    await expect(refreshTokens("old")).rejects.toThrow(/400/)
    expect(store.setJSON).not.toHaveBeenCalled()
  })

  it("does not return tokens if the save fails", async () => {
    fetchMock.mockResolvedValue(
      trakt({ access_token: "na", refresh_token: "nr" }),
    )
    store.setJSON.mockRejectedValue(new Error("blobs down"))
    await expect(refreshTokens("old")).rejects.toThrow("blobs down")
  })
})

describe("saveTokens", () => {
  it("writes only the five documented fields", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-12-06T00:00:00Z"))
    await saveTokens({
      access_token: "a",
      refresh_token: "r",
      expires_in: 1,
      created_at: 2,
      scope: "public",
      token_type: "bearer",
    })
    expect(store.setJSON).toHaveBeenCalledTimes(1)
    const [key, value] = store.setJSON.mock.calls[0]
    expect(key).toBe("tokens")
    expect(value).toEqual({
      access_token: "a",
      refresh_token: "r",
      expires_in: 1,
      created_at: 2,
      saved_at: "2026-12-06T00:00:00.000Z",
    })
  })
})
