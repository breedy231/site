import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from "vitest"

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

  // Trakt swaps the refresh token as soon as it handles the call. Giving up
  // early could lose the new pair, so this call must have no time limit.
  it("makes the refresh call without a signal or a timeout", async () => {
    const timeoutSpy = vi.spyOn(AbortSignal, "timeout")
    onTestFinished(() => timeoutSpy.mockRestore())
    fetchMock.mockResolvedValue(
      trakt({ access_token: "na", refresh_token: "nr" }),
    )
    await refreshTokens("old-refresh")
    expect(fetchMock.mock.calls[0][1].signal).toBeUndefined()
    expect(timeoutSpy).not.toHaveBeenCalled()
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

  it("keeps the status and the OAuth code, not the reply text", async () => {
    fetchMock.mockResolvedValue(
      trakt({ error: "invalid_grant", error_description: "secret-text" }, 400),
    )
    const err = await refreshTokens("old").catch(e => e)
    expect(err.message).toBe("Token refresh failed (400): invalid_grant")
    expect(err.message).not.toContain("secret-text")
    expect(store.setJSON).not.toHaveBeenCalled()
  })

  it("gives the status alone for an HTML error page", async () => {
    fetchMock.mockResolvedValue(trakt("<html>secret-text</html>", 502))
    const err = await refreshTokens("old").catch(e => e)
    expect(err.message).toBe("Token refresh failed (502)")
    expect(store.setJSON).not.toHaveBeenCalled()
  })

  it.each([
    ["an empty object", {}],
    ["null", "null"],
    ["no refresh token", { access_token: "a" }],
    ["no access token", { refresh_token: "r" }],
    ["an empty access token", { access_token: "", refresh_token: "r" }],
    ["an empty refresh token", { access_token: "a", refresh_token: "" }],
    ["non-string tokens", { access_token: 1, refresh_token: 2 }],
    ["an error payload", { error: "invalid_grant", access_token: "leak-me" }],
  ])("rejects a 200 reply with %s and writes nothing", async (_name, body) => {
    fetchMock.mockResolvedValue(trakt(body))
    const err = await refreshTokens("old").catch(e => e)
    expect(err).toBeInstanceOf(Error)
    expect(err.message).toBe("Token refresh failed: reply had no tokens")
    expect(store.setJSON).not.toHaveBeenCalled()
    expect(getStore).not.toHaveBeenCalled()
  })

  it("rejects a 200 reply that is not JSON without quoting it", async () => {
    fetchMock.mockResolvedValue(trakt("<html>access_token secret-body</html>"))
    const err = await refreshTokens("old").catch(e => e)
    expect(err).toBeInstanceOf(Error)
    expect(err.message).toBe("Token refresh failed: reply had no tokens")
    expect(err.message).not.toContain("secret-body")
    expect(store.setJSON).not.toHaveBeenCalled()
    expect(getStore).not.toHaveBeenCalled()
  })

  describe("saving the rotated pair", () => {
    const NEW_ACCESS = "NEW-ACCESS-secret-111"
    const NEW_REFRESH = "NEW-REFRESH-secret-222"

    beforeEach(() => {
      vi.useFakeTimers()
      fetchMock.mockResolvedValue(
        trakt({ access_token: NEW_ACCESS, refresh_token: NEW_REFRESH }),
      )
      vi.spyOn(console, "log").mockImplementation(() => {})
      vi.spyOn(console, "warn").mockImplementation(() => {})
      vi.spyOn(console, "error").mockImplementation(() => {})
    })
    afterEach(() => vi.restoreAllMocks())

    const consoleText = () =>
      [console.log, console.warn, console.error]
        .flatMap(spy => spy.mock.calls.flat())
        .map(arg =>
          arg instanceof Error ? `${arg.message}\n${arg.stack}` : arg,
        )
        .map(arg => (typeof arg === "string" ? arg : JSON.stringify(arg)))
        .join(" ")

    function expectNoTokensLogged() {
      expect(consoleText()).not.toContain(NEW_ACCESS)
      expect(consoleText()).not.toContain(NEW_REFRESH)
      expect(consoleText()).not.toContain("old-refresh")
    }

    it("writes once, without waiting, when the save succeeds", async () => {
      const result = await refreshTokens("old-refresh")
      expect(store.setJSON).toHaveBeenCalledTimes(1)
      expect(result.access_token).toBe(NEW_ACCESS)
      expect(vi.getTimerCount()).toBe(0)
      expectNoTokensLogged()
    })

    it("retries once after 250 ms and returns the tokens", async () => {
      store.setJSON
        .mockRejectedValueOnce(new Error("blobs hiccup"))
        .mockResolvedValueOnce(undefined)
      const p = refreshTokens("old-refresh")
      await vi.advanceTimersByTimeAsync(249)
      expect(store.setJSON).toHaveBeenCalledTimes(1)
      await vi.advanceTimersByTimeAsync(1)
      const result = await p
      expect(store.setJSON).toHaveBeenCalledTimes(2)
      expect(store.setJSON.mock.calls[1]).toEqual(store.setJSON.mock.calls[0])
      expect(store.setJSON.mock.calls[1][1]).toBe(result)
      expect(result).toMatchObject({
        access_token: NEW_ACCESS,
        refresh_token: NEW_REFRESH,
      })
      expect(console.error).toHaveBeenCalledTimes(1)
      expectNoTokensLogged()
    })

    it("rejects with the second error and does not write a third time", async () => {
      store.setJSON
        .mockRejectedValueOnce(new Error("first failure"))
        .mockRejectedValueOnce(new Error("second failure"))
      const p = expect(refreshTokens("old-refresh")).rejects.toThrow(
        "second failure",
      )
      await vi.advanceTimersByTimeAsync(250)
      await p
      await vi.advanceTimersByTimeAsync(5000)
      expect(store.setJSON).toHaveBeenCalledTimes(2)
      expectNoTokensLogged()
    })

    it("does not return tokens if the save fails", async () => {
      store.setJSON.mockRejectedValue(new Error("blobs down"))
      const p = expect(refreshTokens("old-refresh")).rejects.toThrow(
        "blobs down",
      )
      await vi.advanceTimersByTimeAsync(250)
      await p
      expect(store.setJSON).toHaveBeenCalledTimes(2)
    })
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
