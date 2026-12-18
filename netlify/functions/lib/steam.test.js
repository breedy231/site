import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const store = {
  get: vi.fn(),
  setJSON: vi.fn(),
}

vi.mock("@netlify/blobs", () => ({
  getStore: vi.fn(() => store),
}))

const { getStore } = await import("@netlify/blobs")
const handler = (await import("../steam.js")).default

const NOW = new Date("2026-12-06T12:00:00Z")
const MINUTE = 60 * 1000
const APPID = "1245620"
const CACHE_KEY = `steam:${APPID}`

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  })
const status = code => new Response("", { status: code })

// NOTE: steam.js says real recently-played entries never carry
// rtime_last_played; the default fixture includes it so one test can cover the
// "recently-played is complete, skip owned-games" branch. The realistic path
// (field absent, filled from owned-games) is tested separately below.
// Default upstream: two achievements (one unlocked), game in recently-played
// with every field present, so the owned-games request is not needed.
const defaults = {
  GetPlayerAchievements: () =>
    json({
      playerstats: {
        success: true,
        achievements: [
          { apiname: "A", achieved: 1, unlocktime: 1700000000 },
          { apiname: "B", achieved: 0, unlocktime: 0 },
        ],
      },
    }),
  GetRecentlyPlayedGames: () =>
    json({
      response: {
        games: [
          {
            appid: Number(APPID),
            playtime_2weeks: 120,
            playtime_forever: 3000,
            rtime_last_played: 1700001000,
          },
        ],
      },
    }),
  GetOwnedGames: () =>
    json({
      response: {
        games: [
          {
            appid: Number(APPID),
            playtime_forever: 4000,
            rtime_last_played: 1700002000,
          },
        ],
      },
    }),
}

let fetchMock

function route(overrides = {}) {
  const handlers = { ...defaults, ...overrides }
  fetchMock.mockImplementation(async url => {
    const u = String(url)
    for (const [name, fn] of Object.entries(handlers)) {
      if (u.includes(name)) {
        const out = typeof fn === "function" ? fn(u) : fn
        if (out instanceof Error) throw out
        return out
      }
    }
    throw new Error(`unexpected fetch ${u}`)
  })
}
const callsTo = name =>
  fetchMock.mock.calls.filter(([u]) => String(u).includes(name))

function req(query = `?appid=${APPID}`, method = "GET") {
  return new Request(`https://x.test/api/steam${query}`, { method })
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
  store.get.mockReset()
  store.setJSON.mockReset()
  store.get.mockResolvedValue(null)
  store.setJSON.mockResolvedValue(undefined)
  getStore.mockClear()
  vi.stubEnv("STEAM_API_KEY", "key123")
  vi.stubEnv("STEAM_ID", "76561190000000000")
  fetchMock = vi.fn()
  vi.stubGlobal("fetch", fetchMock)
  route()
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe("request handling", () => {
  it("answers OPTIONS with an empty 204", async () => {
    const res = await handler(req("", "OPTIONS"))
    expect(res.status).toBe(204)
    expect(await res.text()).toBe("")
    expect(res.headers.get("Cache-Control")).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("answers POST with 405", async () => {
    const res = await handler(req(`?appid=${APPID}`, "POST"))
    expect(res.status).toBe(405)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it.each([
    ["missing", ""],
    ["empty", "?appid="],
    ["non-numeric", "?appid=abc"],
    ["mixed", "?appid=12ab"],
    ["11 digits", "?appid=12345678901"],
    ["negative", "?appid=-5"],
  ])("answers 400 for a %s appid", async (_name, query) => {
    const res = await handler(req(query))
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: "Bad appid" })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("accepts a 10-digit appid", async () => {
    const res = await handler(req("?appid=1234567890"))
    expect(res.status).toBe(200)
  })

  it.each(["STEAM_API_KEY", "STEAM_ID"])(
    "answers 503 without %s",
    async name => {
      vi.stubEnv(name, "")
      const res = await handler(req())
      expect(res.status).toBe(503)
      expect(await res.json()).toEqual({ error: "Steam not configured" })
      expect(fetchMock).not.toHaveBeenCalled()
    },
  )

  it("sends no-store on every JSON response", async () => {
    const ok = await handler(req())
    const bad = await handler(req("?appid=x"))
    const method = await handler(req(`?appid=${APPID}`, "POST"))
    vi.stubEnv("STEAM_API_KEY", "")
    const unconfigured = await handler(req())
    for (const res of [ok, bad, method, unconfigured]) {
      expect(res.headers.get("Content-Type")).toBe("application/json")
      expect(res.headers.get("Cache-Control")).toBe("no-store")
    }
  })
})

describe("cache", () => {
  const cachedPayload = ageMs => ({
    achievements: { CACHED: 1 },
    playtime2w: 1,
    playtimeForever: 2,
    lastPlayed: 3,
    fetchedAt: NOW.getTime() - ageMs,
  })

  it("opens the game-tracker store", async () => {
    await handler(req())
    expect(getStore).toHaveBeenCalledWith(
      expect.objectContaining({ name: "game-tracker" }),
    )
    expect(store.get).toHaveBeenCalledWith(CACHE_KEY, { type: "json" })
  })

  it("returns a payload younger than 10 minutes as is, without fetching", async () => {
    const cached = cachedPayload(9 * MINUTE)
    store.get.mockResolvedValue(cached)
    const res = await handler(req())
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual(cached)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(store.setJSON).not.toHaveBeenCalled()
  })

  it("fetches live and rewrites the cache once the payload is 10 minutes old", async () => {
    store.get.mockResolvedValue(cachedPayload(10 * MINUTE))
    const res = await handler(req())
    const body = await res.json()
    expect(fetchMock).toHaveBeenCalled()
    expect(body.achievements).toEqual({ A: 1700000000 })
    expect(store.setJSON).toHaveBeenCalledTimes(1)
    expect(store.setJSON).toHaveBeenCalledWith(CACHE_KEY, body)
  })

  it("fetches live when the cached payload is much older", async () => {
    store.get.mockResolvedValue(cachedPayload(3 * 60 * MINUTE))
    await handler(req())
    expect(fetchMock).toHaveBeenCalled()
  })

  it("fetches live for a cached value without fetchedAt", async () => {
    store.get.mockResolvedValue({ achievements: { X: 1 } })
    await handler(req())
    expect(fetchMock).toHaveBeenCalled()
  })

  it("?refresh=1 bypasses a fresh cache", async () => {
    store.get.mockResolvedValue(cachedPayload(1 * MINUTE))
    const res = await handler(req(`?appid=${APPID}&refresh=1`))
    expect(fetchMock).toHaveBeenCalled()
    expect((await res.json()).achievements).toEqual({ A: 1700000000 })
    expect(store.setJSON).toHaveBeenCalledTimes(1)
  })

  // Only the exact value "1" bypasses the cache; "true" is ignored.
  it("other refresh values do not bypass the cache", async () => {
    store.get.mockResolvedValue(cachedPayload(1 * MINUTE))
    await handler(req(`?appid=${APPID}&refresh=true`))
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("still fetches live when store.get throws", async () => {
    store.get.mockRejectedValue(new Error("blobs down"))
    const res = await handler(req())
    expect(res.status).toBe(200)
    expect(fetchMock).toHaveBeenCalled()
  })

  it("still returns the fresh payload when store.setJSON throws", async () => {
    store.setJSON.mockRejectedValue(new Error("blobs down"))
    const res = await handler(req())
    expect(res.status).toBe(200)
    expect((await res.json()).achievements).toEqual({ A: 1700000000 })
  })
})

describe("live fetch", () => {
  it("returns only unlocked achievements as { apiname: unlocktime }", async () => {
    route({
      GetPlayerAchievements: () =>
        json({
          playerstats: {
            success: true,
            achievements: [
              { apiname: "A", achieved: 1, unlocktime: 111 },
              { apiname: "B", achieved: 0, unlocktime: 0 },
              { apiname: "C", achieved: 1 }, // no unlocktime
              { achieved: 1, unlocktime: 5 }, // no apiname
            ],
          },
        }),
    })
    const body = await (await handler(req())).json()
    expect(body.achievements).toEqual({ A: 111, C: 0 })
  })

  it("sends the key, steam id and appid, with a User-Agent", async () => {
    await handler(req())
    const [url, init] = callsTo("GetPlayerAchievements")[0]
    expect(String(url)).toContain("key=key123")
    expect(String(url)).toContain("steamid=76561190000000000")
    expect(String(url)).toContain(`appid=${APPID}`)
    expect(init.headers["User-Agent"]).toBeTruthy()
  })

  // Achievements alone refused (401 or 403) while playtime answers 200 is a
  // private profile: a quiet warning. A 403 on every call is a key error
  // (see "key error" below).
  it.each([401, 403])(
    "treats achievements %i alone as a private profile",
    async code => {
      route({ GetPlayerAchievements: () => status(code) })
      const res = await handler(req())
      expect(res.status).toBe(200)
      const body = await res.json()
      expect(body.achievements).toEqual({})
      expect(body.warning).toMatch(/private/i)
      expect(body.playtime2w).toBe(120) // playtime still fetched
    },
  )

  it("uses Steam's error text when playerstats.success is false", async () => {
    route({
      GetPlayerAchievements: () =>
        json({
          playerstats: { success: false, error: "Requested app has no stats" },
        }),
    })
    const body = await (await handler(req())).json()
    expect(body.achievements).toEqual({})
    expect(body.warning).toBe("Requested app has no stats")
  })

  it("warns generically when playerstats is missing", async () => {
    route({ GetPlayerAchievements: () => json({}) })
    const body = await (await handler(req())).json()
    expect(body.warning).toBe("Steam returned no achievement data")
  })

  it("takes playtime from recently-played and skips owned-games when complete", async () => {
    const body = await (await handler(req())).json()
    expect(body).toMatchObject({
      playtime2w: 120,
      playtimeForever: 3000,
      lastPlayed: 1700001000,
    })
    expect(callsTo("GetOwnedGames")).toHaveLength(0)
  })

  it("asks owned-games for lastPlayed when recently-played lacks it", async () => {
    route({
      GetRecentlyPlayedGames: () =>
        json({
          response: {
            games: [
              {
                appid: Number(APPID),
                playtime_2weeks: 10,
                playtime_forever: 20,
              },
            ],
          },
        }),
    })
    const body = await (await handler(req())).json()
    expect(callsTo("GetOwnedGames")).toHaveLength(1)
    expect(body).toMatchObject({
      playtime2w: 10,
      playtimeForever: 20, // recently-played wins
      lastPlayed: 1700002000, // filled from owned-games
    })
  })

  it("uses owned-games with playtime2w null when the game is not recent", async () => {
    route({
      GetRecentlyPlayedGames: () => json({ response: { total_count: 0 } }),
    })
    const body = await (await handler(req())).json()
    expect(body).toMatchObject({
      playtime2w: null,
      playtimeForever: 4000,
      lastPlayed: 1700002000,
    })
    expect(body).not.toHaveProperty("warning")
  })

  it("gives nulls when the game is in neither list", async () => {
    route({
      GetRecentlyPlayedGames: () => json({ response: { games: [] } }),
      GetOwnedGames: () => json({ response: { games: [{ appid: 1 }] } }),
    })
    const body = await (await handler(req())).json()
    expect(body).toMatchObject({
      playtime2w: null,
      playtimeForever: null,
      lastPlayed: null,
    })
  })

  it("warns about a private profile when owned-games is an empty response", async () => {
    route({
      GetRecentlyPlayedGames: () => json({ response: {} }),
      GetOwnedGames: () => json({ response: {} }),
    })
    const body = await (await handler(req())).json()
    expect(body.warning).toMatch(/private/i)
    expect(body.playtimeForever).toBeNull()
  })

  it("reports the same warning from both calls once", async () => {
    route({
      GetPlayerAchievements: () => status(403),
      GetRecentlyPlayedGames: () => json({ response: {} }),
      GetOwnedGames: () => json({ response: {} }),
    })
    const body = await (await handler(req())).json()
    expect(body.warning).toBe("Steam profile game details are private")
  })

  it("joins different warnings with '; '", async () => {
    route({
      GetPlayerAchievements: () =>
        json({ playerstats: { success: false, error: "No stats" } }),
      GetRecentlyPlayedGames: () => json({ response: {} }),
      GetOwnedGames: () => json({ response: {} }),
    })
    const body = await (await handler(req())).json()
    expect(body.warning).toBe(
      "No stats; Steam profile game details are private",
    )
  })

  // Defensive branch: real Steam omits rtime_last_played from recently-played.
  it("maps rtime_last_played 0 to null", async () => {
    route({
      GetRecentlyPlayedGames: () =>
        json({
          response: {
            games: [
              {
                appid: Number(APPID),
                playtime_2weeks: 1,
                playtime_forever: 2,
                rtime_last_played: 0,
              },
            ],
          },
        }),
    })
    const body = await (await handler(req())).json()
    expect(body.lastPlayed).toBeNull()
  })

  it("sets fetchedAt to the current time and omits warning when clean", async () => {
    const body = await (await handler(req())).json()
    expect(body.fetchedAt).toBe(NOW.getTime())
    expect(body).not.toHaveProperty("warning")
    expect(body).not.toHaveProperty("stale")
  })
})

describe("upstream failure", () => {
  it("treats a 403 from recently-played alone as a private profile", async () => {
    route({ GetRecentlyPlayedGames: () => status(403) })
    const res = await handler(req())
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.warning).toBe("Steam profile game details are private")
    expect(body).toMatchObject({
      playtime2w: null,
      playtimeForever: 4000,
      lastPlayed: 1700002000,
    })
  })

  const cached = {
    achievements: { CACHED: 7 },
    playtime2w: 1,
    playtimeForever: 2,
    lastPlayed: 3,
    fetchedAt: NOW.getTime() - 60 * MINUTE,
  }

  it("serves a stale cache of any age on an upstream 500", async () => {
    store.get.mockResolvedValue(cached)
    route({ GetPlayerAchievements: () => status(500) })
    const res = await handler(req())
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ...cached, stale: true })
    expect(store.setJSON).not.toHaveBeenCalled()
  })

  it("serves a stale cache when fetch rejects", async () => {
    store.get.mockResolvedValue({
      ...cached,
      fetchedAt: NOW.getTime() - 5 * 24 * 60 * MINUTE,
    })
    fetchMock.mockRejectedValue(new Error("timeout"))
    const res = await handler(req())
    expect(res.status).toBe(200)
    expect((await res.json()).stale).toBe(true)
  })

  it("serves a stale cache when a playtime call fails", async () => {
    store.get.mockResolvedValue(cached)
    route({ GetRecentlyPlayedGames: () => status(503) })
    const body = await (await handler(req())).json()
    expect(body.stale).toBe(true)
    expect(body.achievements).toEqual({ CACHED: 7 })
  })

  it("answers 502 with the failure reason when there is no cache", async () => {
    route({ GetPlayerAchievements: () => status(500) })
    const res = await handler(req())
    expect(res.status).toBe(502)
    const body = await res.json()
    expect(body.error).toContain("Steam request failed")
    expect(body.error).toContain("500")
    expect(res.headers.get("Cache-Control")).toBe("no-store")
  })

  it("answers 502 when fetch rejects and there is no cache", async () => {
    fetchMock.mockRejectedValue(new Error("network down"))
    const res = await handler(req())
    expect(res.status).toBe(502)
    expect((await res.json()).error).toContain("Steam request failed")
  })

  it("keeps ?refresh=1 behaviour on failure: stale cache is still served", async () => {
    store.get.mockResolvedValue({
      ...cached,
      fetchedAt: NOW.getTime() - MINUTE,
    })
    route({ GetPlayerAchievements: () => status(500) })
    const res = await handler(req(`?appid=${APPID}&refresh=1`))
    expect(res.status).toBe(200)
    expect((await res.json()).stale).toBe(true)
  })
})

describe("key error (403 on every call)", () => {
  const STEAM_ID = "76561190000000000"
  const ERROR = "Steam rejected the API key (HTTP 403 on every call)"
  const all403 = {
    GetPlayerAchievements: () => status(403),
    GetRecentlyPlayedGames: () => status(403),
    GetOwnedGames: () => status(403),
  }
  let errorSpy

  beforeEach(() => {
    errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
  })
  afterEach(() => {
    errorSpy.mockRestore()
  })

  it("answers 502 with the key error, logs once, and never caches", async () => {
    route(all403)
    const res = await handler(req())
    expect(res.status).toBe(502)
    expect(res.headers.get("Cache-Control")).toBe("no-store")
    const text = await res.text()
    expect(JSON.parse(text)).toEqual({ error: ERROR })
    expect(store.setJSON).not.toHaveBeenCalled()
    expect(errorSpy).toHaveBeenCalledTimes(1)
    const logged = errorSpy.mock.calls[0].map(String).join(" ")
    for (const out of [text, logged]) {
      expect(out).not.toContain("key123")
      expect(out).not.toContain(STEAM_ID)
      expect(out).not.toContain("http")
    }
  })

  it("does not serve a stale cache for it", async () => {
    store.get.mockResolvedValue({
      achievements: { CACHED: 7 },
      playtime2w: 1,
      playtimeForever: 2,
      lastPlayed: 3,
      fetchedAt: NOW.getTime() - 60 * MINUTE,
    })
    route(all403)
    const res = await handler(req())
    expect(res.status).toBe(502)
    expect(await res.json()).toEqual({ error: ERROR })
    expect(store.setJSON).not.toHaveBeenCalled()
  })

  it("is still a private profile when owned-games answers 200", async () => {
    route({
      GetPlayerAchievements: () => status(403),
      GetRecentlyPlayedGames: () => status(403),
    })
    const res = await handler(req())
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.warning).toBe("Steam profile game details are private")
    expect(body.achievements).toEqual({})
    expect(body.playtimeForever).toBe(4000)
  })

  it("is a private profile when achievements 200 but both playtime calls 403", async () => {
    route({
      GetRecentlyPlayedGames: () => status(403),
      GetOwnedGames: () => status(403),
    })
    const res = await handler(req())
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.warning).toBe("Steam profile game details are private")
    expect(body).toMatchObject({
      playtime2w: null,
      playtimeForever: null,
      lastPlayed: null,
    })
    expect(body.achievements).toEqual({ A: 1700000000 })
  })

  it("is a private profile when recently-played is complete (owned-games not called)", async () => {
    route({ GetPlayerAchievements: () => status(403) })
    const res = await handler(req())
    expect(res.status).toBe(200)
    expect((await res.json()).warning).toMatch(/private/i)
    expect(callsTo("GetOwnedGames")).toHaveLength(0)
  })

  it("keeps the generic failure when owned-games answers 500", async () => {
    route({
      GetPlayerAchievements: () => status(403),
      GetRecentlyPlayedGames: () => status(403),
      GetOwnedGames: () => status(500),
    })
    const res = await handler(req())
    expect(res.status).toBe(502)
    const { error } = await res.json()
    expect(error).toContain("Steam request failed")
    expect(error).toContain("GetOwnedGames HTTP 500")
    expect(error).not.toContain("API key")
  })

  it("is not a key error when achievements answer 401 and playtime 403", async () => {
    route({ ...all403, GetPlayerAchievements: () => status(401) })
    const res = await handler(req())
    expect(res.status).toBe(200)
    expect((await res.json()).warning).toMatch(/private/i)
  })

  it("still throws on a 401 from recently-played", async () => {
    route({ GetRecentlyPlayedGames: () => status(401) })
    const res = await handler(req())
    expect(res.status).toBe(502)
    expect((await res.json()).error).toContain(
      "Steam request failed: GetRecentlyPlayedGames HTTP 401",
    )
  })
})
