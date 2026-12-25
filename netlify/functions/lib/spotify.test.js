import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const store = {
  get: vi.fn(),
  setJSON: vi.fn(),
}

vi.mock("@netlify/blobs", () => ({
  getStore: vi.fn(() => store),
}))

const { Spotify, accessToken, authorizeUrl, exchangeCode, redirectUri } =
  await import("./spotify.js")

const NOW = new Date("2026-12-13T12:00:00Z")
const TOKEN_URL = "https://accounts.spotify.com/api/token"
const API = "https://api.spotify.com/v1"
const CLIENT_ID = "client-id-123"
const CLIENT_SECRET = "client-secret-xyz"
const BASIC = Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString("base64")

const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  })
const status = (code, text = "", headers = {}) =>
  new Response(text, { status: code, headers })

const savedEnv = {}
const ENV_NAMES = [
  "SPOTIFY_CLIENT_ID",
  "SPOTIFY_CLIENT_SECRET",
  "SPOTIFY_REDIRECT_URI",
]

let fetchMock
let consoleSpies

const bodyOf = call => call[1]?.body
const tokenCalls = () => fetchMock.mock.calls.filter(c => c[0] === TOKEN_URL)
const apiCalls = () => fetchMock.mock.calls.filter(c => c[0] !== TOKEN_URL)
const tokenBodies = () =>
  tokenCalls().map(c => Object.fromEntries(new URLSearchParams(bodyOf(c))))

function storedTokens(overrides = {}) {
  store.get.mockResolvedValue({
    access_token: "stored-access",
    refresh_token: "stored-refresh",
    expires_at: NOW.getTime() + 10 * 60_000,
    ...overrides,
  })
}

const tokenAnswer = (overrides = {}) =>
  json({
    access_token: "new-access",
    refresh_token: "new-refresh",
    expires_in: 3600,
    ...overrides,
  })

// No token or secret may reach the log.
function expectNothingSensitiveLogged() {
  const logged = JSON.stringify(
    consoleSpies.flatMap(spy => spy.mock.calls.map(c => c.map(String))),
  )
  for (const secret of [
    CLIENT_SECRET,
    BASIC,
    "stored-access",
    "stored-refresh",
    "new-access",
    "new-refresh",
  ]) {
    expect(logged).not.toContain(secret)
  }
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
  for (const n of ENV_NAMES) savedEnv[n] = process.env[n]
  process.env.SPOTIFY_CLIENT_ID = CLIENT_ID
  process.env.SPOTIFY_CLIENT_SECRET = CLIENT_SECRET
  delete process.env.SPOTIFY_REDIRECT_URI
  store.get.mockReset()
  store.setJSON.mockReset()
  fetchMock = vi.fn()
  vi.stubGlobal("fetch", fetchMock)
  consoleSpies = ["log", "info", "warn", "error", "debug"].map(m =>
    vi.spyOn(console, m).mockImplementation(() => {}),
  )
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  for (const n of ENV_NAMES) {
    if (savedEnv[n] === undefined) delete process.env[n]
    else process.env[n] = savedEnv[n]
  }
})

describe("accessToken", () => {
  it("returns null with no stored tokens, without fetching", async () => {
    store.get.mockResolvedValue(null)
    expect(await accessToken()).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("returns null when the stored tokens have no refresh token", async () => {
    store.get.mockResolvedValue({
      access_token: "a",
      expires_at: NOW.getTime() + 60_000,
    })
    expect(await accessToken()).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("reads the spotify-tokens key as JSON", async () => {
    storedTokens()
    await accessToken()
    expect(store.get).toHaveBeenCalledWith("spotify-tokens", { type: "json" })
  })

  it("returns the stored token while it has not expired", async () => {
    storedTokens()
    expect(await accessToken()).toBe("stored-access")
    expect(fetchMock).not.toHaveBeenCalled()
    expect(store.setJSON).not.toHaveBeenCalled()
  })

  it("refreshes an expired token with a Basic-authenticated POST", async () => {
    storedTokens({ expires_at: NOW.getTime() - 1 })
    fetchMock.mockResolvedValue(tokenAnswer())
    expect(await accessToken()).toBe("new-access")

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe(TOKEN_URL)
    expect(init.method).toBe("POST")
    expect(init.headers.Authorization).toBe(`Basic ${BASIC}`)
    expect(tokenBodies()[0]).toEqual({
      grant_type: "refresh_token",
      refresh_token: "stored-refresh",
    })
    expect(store.setJSON).toHaveBeenCalledTimes(1)
    expect(store.setJSON.mock.calls[0][0]).toBe("spotify-tokens")
    expect(store.setJSON.mock.calls[0][1]).toMatchObject({
      access_token: "new-access",
      refresh_token: "new-refresh",
    })
    expectNothingSensitiveLogged()
  })

  it("treats a token that expires exactly now as expired", async () => {
    storedTokens({ expires_at: NOW.getTime() })
    fetchMock.mockResolvedValue(tokenAnswer())
    expect(await accessToken()).toBe("new-access")
  })

  it("keeps the old refresh token when the answer has none", async () => {
    storedTokens({ expires_at: 0 })
    fetchMock.mockResolvedValue(tokenAnswer({ refresh_token: undefined }))
    await accessToken()
    expect(store.setJSON.mock.calls[0][1].refresh_token).toBe("stored-refresh")
  })

  it("saves expires_at as now + expires_in - 60 s", async () => {
    storedTokens({ expires_at: 0 })
    fetchMock.mockResolvedValue(tokenAnswer({ expires_in: 3600 }))
    await accessToken()
    const saved = store.setJSON.mock.calls[0][1]
    expect(saved.expires_at).toBe(NOW.getTime() + 3600_000 - 60_000)
    expect(saved.saved_at).toBe(NOW.toISOString())
  })

  it("defaults to one hour when expires_in is missing", async () => {
    storedTokens({ expires_at: 0 })
    fetchMock.mockResolvedValue(tokenAnswer({ expires_in: undefined }))
    await accessToken()
    expect(store.setJSON.mock.calls[0][1].expires_at).toBe(
      NOW.getTime() + 3600_000 - 60_000,
    )
  })

  it("refreshes an unexpired token when forced", async () => {
    storedTokens()
    fetchMock.mockResolvedValue(tokenAnswer())
    expect(await accessToken({ force: true })).toBe("new-access")
    expect(tokenCalls()).toHaveLength(1)
  })

  it("rejects with the status when the token request fails", async () => {
    storedTokens({ expires_at: 0 })
    fetchMock.mockResolvedValue(status(400, "invalid_grant"))
    await expect(accessToken()).rejects.toThrow(
      /^Spotify token request failed \(400\)/,
    )
    expect(store.setJSON).not.toHaveBeenCalled()
    expectNothingSensitiveLogged()
  })
})

describe("token failures never carry the reply text", () => {
  const refused = () =>
    status(
      400,
      JSON.stringify({
        error: "invalid_grant",
        error_description: "secret-text",
      }),
    )

  it("keeps the status and code on a refresh", async () => {
    storedTokens({ expires_at: 0 })
    fetchMock.mockResolvedValue(refused())
    const err = await accessToken().catch(e => e)
    expect(err.message).toBe(
      "Spotify token request failed (400): invalid_grant",
    )
    expect(err.message).not.toContain("secret-text")
  })

  it("keeps the status and code on a code exchange", async () => {
    fetchMock.mockResolvedValue(refused())
    const err = await exchangeCode(
      new Request("https://site.example/api/spotify-auth?code=abc"),
      "abc",
    ).catch(e => e)
    expect(err.message).toBe(
      "Spotify token request failed (400): invalid_grant",
    )
    expect(err.message).not.toContain("secret-text")
  })

  it("gives the status alone for an HTML page", async () => {
    storedTokens({ expires_at: 0 })
    fetchMock.mockResolvedValue(status(502, "<html>secret-text</html>"))
    const err = await accessToken().catch(e => e)
    expect(err.message).toBe("Spotify token request failed (502)")
  })
})

describe("exchangeCode / redirectUri / authorizeUrl", () => {
  const req = new Request("https://site.example/api/spotify-auth?code=abc")

  it("posts the authorization code and saves the tokens", async () => {
    fetchMock.mockResolvedValue(tokenAnswer())
    const tokens = await exchangeCode(req, "abc")

    expect(fetchMock.mock.calls[0][0]).toBe(TOKEN_URL)
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe(
      `Basic ${BASIC}`,
    )
    expect(tokenBodies()[0]).toEqual({
      grant_type: "authorization_code",
      code: "abc",
      redirect_uri: redirectUri(req),
    })
    expect(store.setJSON).toHaveBeenCalledTimes(1)
    expect(store.setJSON.mock.calls[0][0]).toBe("spotify-tokens")
    expect(store.setJSON.mock.calls[0][1]).toMatchObject({
      access_token: "new-access",
      refresh_token: "new-refresh",
    })
    expect(tokens.access_token).toBe("new-access")
    expectNothingSensitiveLogged()
  })

  it("rejects without saving when the code is refused", async () => {
    fetchMock.mockResolvedValue(status(400, "invalid_grant"))
    await expect(exchangeCode(req, "bad")).rejects.toThrow(
      /^Spotify token request failed \(400\)/,
    )
    expect(store.setJSON).not.toHaveBeenCalled()
  })

  it("derives the redirect URI from the request origin", () => {
    expect(redirectUri(req)).toBe("https://site.example/api/spotify-auth")
  })

  it("prefers SPOTIFY_REDIRECT_URI", () => {
    process.env.SPOTIFY_REDIRECT_URI = "https://branch.example/cb"
    expect(redirectUri(req)).toBe("https://branch.example/cb")
  })

  it("builds the authorize URL with the client id, redirect and state", () => {
    const url = new URL(authorizeUrl(req, "st8"))
    expect(url.origin + url.pathname).toBe(
      "https://accounts.spotify.com/authorize",
    )
    expect(url.searchParams.get("client_id")).toBe(CLIENT_ID)
    expect(url.searchParams.get("redirect_uri")).toBe(redirectUri(req))
    expect(url.searchParams.get("state")).toBe("st8")
  })

  // Without a refresh_token, accessToken() would read the saved tokens as
  // "never connected", so the exchange must fail and save nothing.
  it("rejects a code exchange that has no refresh token", async () => {
    fetchMock.mockResolvedValue(tokenAnswer({ refresh_token: undefined }))
    await expect(exchangeCode(req, "abc")).rejects.toThrow(
      "Spotify did not return a refresh token",
    )
    expect(store.setJSON).not.toHaveBeenCalled()
  })
})

describe("Spotify.call", () => {
  it("sends the bearer token and parses the JSON answer", async () => {
    fetchMock.mockResolvedValue(json({ ok: 1 }))
    const res = await new Spotify("tok").call("GET", "/me")
    expect(res).toEqual({ ok: 1 })
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe(`${API}/me`)
    expect(init.headers.Authorization).toBe("Bearer tok")
    expect(init.headers["Content-Type"]).toBeUndefined()
  })

  it("sends a JSON body with a content type", async () => {
    fetchMock.mockResolvedValue(json({}))
    await new Spotify("tok").call("POST", "/x", { a: 1 })
    const [, init] = fetchMock.mock.calls[0]
    expect(init.headers["Content-Type"]).toBe("application/json")
    expect(init.body).toBe('{"a":1}')
  })

  it("resolves {} for a 200 with an empty body", async () => {
    fetchMock.mockResolvedValue(status(200, ""))
    expect(await new Spotify("tok").call("PUT", "/x", { a: 1 })).toEqual({})
  })

  it("refreshes once on a 401 and retries with the new token", async () => {
    storedTokens()
    fetchMock.mockImplementation(async (url, init) => {
      if (url === TOKEN_URL) return tokenAnswer({ access_token: "fresh" })
      return init.headers.Authorization === "Bearer fresh"
        ? json({ ok: true })
        : status(401, "expired")
    })
    const sp = new Spotify("stale")
    expect(await sp.call("GET", "/me")).toEqual({ ok: true })

    expect(tokenCalls()).toHaveLength(1)
    // Forced: the stored token was not expired but was refreshed anyway.
    expect(tokenBodies()[0].grant_type).toBe("refresh_token")
    const api = apiCalls()
    expect(api).toHaveLength(2)
    expect(api[0][1].headers.Authorization).toBe("Bearer stale")
    expect(api[1][1].headers.Authorization).toBe("Bearer fresh")
    expect(sp.token).toBe("fresh")
    expectNothingSensitiveLogged()
  })

  it("gives up after a second 401, with no third request", async () => {
    storedTokens()
    fetchMock.mockImplementation(async url =>
      url === TOKEN_URL ? tokenAnswer() : status(401, "nope"),
    )
    await expect(new Spotify("stale").call("GET", "/me")).rejects.toThrow(
      /failed \(401\)/,
    )
    expect(apiCalls()).toHaveLength(2)
    expect(tokenCalls()).toHaveLength(1)
  })

  it("waits retry-after seconds on a 429, then retries", async () => {
    fetchMock
      .mockResolvedValueOnce(status(429, "slow down", { "retry-after": "1" }))
      .mockResolvedValueOnce(json({ ok: true }))
    const p = new Spotify("tok").call("GET", "/me")
    await vi.advanceTimersByTimeAsync(0)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(999)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(await p).toEqual({ ok: true })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it("waits 1 s when a 429 has no usable retry-after", async () => {
    fetchMock
      .mockResolvedValueOnce(status(429))
      .mockResolvedValueOnce(json({ ok: true }))
    const p = new Spotify("tok").call("GET", "/me")
    await vi.advanceTimersByTimeAsync(1000)
    expect(await p).toEqual({ ok: true })
  })

  it("caps the wait at 3 s and rejects on the third 429", async () => {
    fetchMock.mockImplementation(async () =>
      status(429, "slow", { "retry-after": "99" }),
    )
    const p = expect(new Spotify("tok").call("GET", "/me")).rejects.toThrow(
      /failed \(429\)/,
    )
    await vi.advanceTimersByTimeAsync(0)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(2999)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(3000)
    expect(fetchMock).toHaveBeenCalledTimes(3)
    await p
    await vi.advanceTimersByTimeAsync(10_000)
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it("rejects a 500 naming method, path (no query) and status", async () => {
    fetchMock.mockResolvedValue(status(500, "boom"))
    const err = await new Spotify("tok")
      .call("GET", "/search?q=secret-query&type=album")
      .catch(e => e)
    expect(err).toBeInstanceOf(Error)
    expect(err.message).toBe("Spotify GET /search failed (500): boom")
    expect(err.message).not.toContain("secret-query")
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})

describe("Spotify.upsertPlaylist", () => {
  // Route fake Spotify API calls and record them as "METHOD path".
  function routePlaylists({ pages }) {
    const seen = []
    fetchMock.mockImplementation(async (url, init) => {
      const path = url.replace(API, "")
      const method = init.method
      seen.push({
        method,
        path,
        body: init.body ? JSON.parse(init.body) : undefined,
      })
      if (method === "GET" && path.startsWith("/me/playlists?")) {
        const offset = Number(new URL(url).searchParams.get("offset"))
        const page = pages[offset / 50]
        if (!page)
          throw new Error(`unexpected playlist page at offset ${offset}`)
        return json(page)
      }
      if (method === "POST" && path === "/me/playlists") {
        return json({ id: "created-id" })
      }
      return status(200, "")
    })
    return seen
  }

  const names = (...ns) => ns.map(name => ({ id: `id-${name}`, name }))

  it("finds the playlist on page 2 and replaces its tracks", async () => {
    const seen = routePlaylists({
      pages: [
        { items: names("Other", "Another"), next: "https://next" },
        { items: names("Reading: Dune", "Third") },
      ],
    })
    const result = await new Spotify("tok").upsertPlaylist(
      "Reading: Dune",
      "desc",
      ["u1", "u2"],
    )

    expect(result).toEqual({
      id: "id-Reading: Dune",
      url: "https://open.spotify.com/playlist/id-Reading: Dune",
    })
    const lists = seen.filter(s => s.method === "GET")
    expect(lists).toHaveLength(2)
    expect(new URL(API + lists[1].path).searchParams.get("offset")).toBe("50")
    expect(seen.some(s => s.method === "POST")).toBe(false)
    expect(seen.slice(2)).toEqual([
      {
        method: "PUT",
        path: "/playlists/id-Reading: Dune",
        body: { description: "desc" },
      },
      {
        method: "PUT",
        path: "/playlists/id-Reading: Dune/items",
        body: { uris: ["u1", "u2"] },
      },
    ])
  })

  it("stops paging once the playlist is found", async () => {
    const seen = routePlaylists({
      pages: [
        { items: names("Reading: Dune"), next: "https://next" },
        { items: [] },
      ],
    })
    await new Spotify("tok").upsertPlaylist("Reading: Dune", "d", ["u"])
    expect(seen.filter(s => s.method === "GET")).toHaveLength(1)
  })

  it("creates a private playlist when none matches", async () => {
    const seen = routePlaylists({ pages: [{ items: names("Other") }] })
    const result = await new Spotify("tok").upsertPlaylist(
      "Reading: Dune",
      "desc",
      ["u1"],
    )
    expect(result.id).toBe("created-id")
    expect(seen.filter(s => s.method === "GET")).toHaveLength(1)
    expect(seen).toContainEqual({
      method: "POST",
      path: "/me/playlists",
      body: { name: "Reading: Dune", description: "desc", public: false },
    })
    expect(
      seen.some(s => s.method === "PUT" && s.path === "/playlists/created-id"),
    ).toBe(false)
    expect(seen.at(-1)).toEqual({
      method: "PUT",
      path: "/playlists/created-id/items",
      body: { uris: ["u1"] },
    })
  })

  it("writes 250 uris as a PUT of 100 then POSTs of 100 and 50", async () => {
    const seen = routePlaylists({ pages: [{ items: [] }] })
    const uris = Array.from({ length: 250 }, (_, i) => `spotify:track:${i}`)
    await new Spotify("tok").upsertPlaylist("N", "d", uris)

    const writes = seen.filter(s => s.path === "/playlists/created-id/items")
    expect(writes.map(w => [w.method, w.body.uris.length])).toEqual([
      ["PUT", 100],
      ["POST", 100],
      ["POST", 50],
    ])
    expect(writes.flatMap(w => w.body.uris)).toEqual(uris)
  })

  it("makes no POST of items for exactly 100 uris", async () => {
    const seen = routePlaylists({ pages: [{ items: [] }] })
    const uris = Array.from({ length: 100 }, (_, i) => `u${i}`)
    await new Spotify("tok").upsertPlaylist("N", "d", uris)
    const writes = seen.filter(s => s.path === "/playlists/created-id/items")
    expect(writes.map(w => w.method)).toEqual(["PUT"])
  })

  it("cuts the description to 300 characters", async () => {
    const seen = routePlaylists({ pages: [{ items: [] }] })
    await new Spotify("tok").upsertPlaylist("N", "d".repeat(301), ["u"])
    const create = seen.find(s => s.method === "POST")
    expect(create.body.description).toBe("d".repeat(300))
  })

  it("cuts the description to 300 characters on an existing playlist", async () => {
    const seen = routePlaylists({ pages: [{ items: names("N") }] })
    await new Spotify("tok").upsertPlaylist("N", "d".repeat(500), ["u"])
    const update = seen.find(s => s.path === "/playlists/id-N")
    expect(update.body.description).toBe("d".repeat(300))
  })
})
