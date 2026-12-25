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

// ---- Request/response behaviour (token refresh path, TMDB, errors) ----

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  })

const EPISODES = [
  { id: 1, show: { title: "Show A", ids: { tmdb: 111 } } },
  { id: 2, show: { title: "Show B", ids: {} } },
]
const MOVIES = [{ id: 3, movie: { title: "Movie C", ids: { tmdb: 333 } } }]

// Route fetch by URL: Trakt history, TMDB posters.
function routeFetch({
  episodes = () => json(EPISODES),
  movies = () => json(MOVIES),
  tmdb,
} = {}) {
  fetchMock.mockImplementation(async (url, init) => {
    const u = String(url)
    if (u.includes("/history/episodes")) return episodes(init)
    if (u.includes("/history/movies")) return movies(init)
    if (u.includes("themoviedb.org")) {
      return tmdb ? tmdb(u, init) : json({ poster_path: "/p.jpg" })
    }
    throw new Error(`unexpected fetch ${u}`)
  })
}
const traktCalls = () =>
  fetchMock.mock.calls.filter(([url]) => String(url).includes("api.trakt.tv"))
const tmdbCalls = () =>
  fetchMock.mock.calls.filter(([url]) => String(url).includes("themoviedb"))

describe("history basics", () => {
  beforeEach(() => {
    vi.stubEnv("TRAKT_CLIENT_ID", "cid")
    vi.stubEnv("TMDB_API_KEY", "")
    vi.stubEnv("GATSBY_TMDB_API_KEY", "")
    routeFetch()
  })
  afterEach(() => vi.unstubAllEnvs())

  it("rejects non-GET with 405", async () => {
    const res = await handler(
      new Request("https://example.test/api/history", { method: "POST" }),
    )
    expect(res.status).toBe(405)
    expect(getTokens).not.toHaveBeenCalled()
  })

  it("answers 500 JSON when no tokens are configured", async () => {
    getTokens.mockResolvedValue(null)
    const res = await handler(get())
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ message: "No Trakt tokens configured" })
  })

  it("answers 500 JSON when reading tokens fails", async () => {
    getTokens.mockRejectedValue(new Error("blobs down"))
    const res = await handler(get())
    expect(res.status).toBe(500)
    expect(res.headers.get("Content-Type")).toBe("application/json")
    expect(await res.json()).toEqual({ message: "Internal server error" })
  })

  it("fetches episodes and movies with the Trakt headers", async () => {
    const res = await handler(get())
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ tv: EPISODES, movies: MOVIES })
    const calls = traktCalls()
    expect(calls).toHaveLength(2)
    expect(calls.map(([u]) => String(u)).sort()).toEqual([
      "https://api.trakt.tv/users/me/history/episodes?limit=3&extended=full",
      "https://api.trakt.tv/users/me/history/movies?limit=3&extended=full",
    ])
    for (const [, init] of calls) {
      expect(init.headers.Authorization).toBe("Bearer old")
      expect(init.headers["trakt-api-version"]).toBe("2")
      expect(init.headers["trakt-api-key"]).toBe("cid")
      expect(init.headers["User-Agent"]).toBeTruthy()
    }
  })
})

describe("history TMDB posters", () => {
  beforeEach(() => {
    vi.stubEnv("TRAKT_CLIENT_ID", "cid")
    vi.stubEnv("TMDB_API_KEY", "")
    vi.stubEnv("GATSBY_TMDB_API_KEY", "")
  })
  afterEach(() => vi.unstubAllEnvs())

  it("makes no TMDB request and adds no image without a key", async () => {
    routeFetch()
    const body = await (await handler(get())).json()
    expect(tmdbCalls()).toHaveLength(0)
    expect(body.tv[0]).not.toHaveProperty("image")
    expect(body.movies[0]).not.toHaveProperty("image")
  })

  it("requests one poster per item that has a TMDB id", async () => {
    vi.stubEnv("TMDB_API_KEY", "tk")
    routeFetch()
    const body = await (await handler(get())).json()
    const urls = tmdbCalls()
      .map(([u]) => String(u))
      .sort()
    expect(urls).toEqual([
      "https://api.themoviedb.org/3/movie/333?api_key=tk",
      "https://api.themoviedb.org/3/tv/111?api_key=tk",
    ])
    expect(body.tv[0].image).toBe("https://image.tmdb.org/t/p/w300/p.jpg")
    expect(body.tv[1].image).toBeNull() // no tmdb id
    expect(body.movies[0].image).toBe("https://image.tmdb.org/t/p/w300/p.jpg")
  })

  it("reads the key at call time and accepts the GATSBY_ fallback", async () => {
    vi.stubEnv("GATSBY_TMDB_API_KEY", "gk")
    routeFetch()
    await handler(get())
    expect(tmdbCalls().map(([u]) => String(u))).toContain(
      "https://api.themoviedb.org/3/tv/111?api_key=gk",
    )
  })

  it("prefers TMDB_API_KEY over the GATSBY_ one", async () => {
    vi.stubEnv("TMDB_API_KEY", "tk")
    vi.stubEnv("GATSBY_TMDB_API_KEY", "gk")
    routeFetch()
    await handler(get())
    const urls = tmdbCalls().map(([u]) => String(u))
    expect(urls).toHaveLength(2)
    expect(urls.every(u => u.includes("api_key=tk"))).toBe(true)
  })

  it("uses image: null when the poster is missing or TMDB fails", async () => {
    vi.stubEnv("TMDB_API_KEY", "tk")
    routeFetch({
      tmdb: u =>
        u.includes("/tv/") ? json({ poster_path: null }) : json({}, 500),
    })
    const res = await handler(get())
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.tv[0].image).toBeNull()
    expect(body.movies[0].image).toBeNull()
  })

  it("uses image: null when the TMDB request throws", async () => {
    vi.stubEnv("TMDB_API_KEY", "tk")
    routeFetch({
      tmdb: () => {
        throw new Error("tmdb down")
      },
    })
    const res = await handler(get())
    expect(res.status).toBe(200)
    expect((await res.json()).tv[0].image).toBeNull()
  })
})

describe("history 401 and refresh", () => {
  beforeEach(() => {
    vi.stubEnv("TMDB_API_KEY", "")
    vi.stubEnv("GATSBY_TMDB_API_KEY", "")
  })
  afterEach(() => vi.unstubAllEnvs())

  const expired = () => new Response("", { status: 401 })
  const onlyFreshToken = fresh => init =>
    init.headers.Authorization === "Bearer old" ? expired() : fresh()

  it.each(["episodes", "movies"])(
    "refreshes once and retries when %s answers 401",
    async which => {
      routeFetch({
        [which]: onlyFreshToken(() =>
          json(which === "episodes" ? EPISODES : MOVIES),
        ),
      })
      const res = await handler(get())
      expect(res.status).toBe(200)
      expect(await res.json()).toEqual({ tv: EPISODES, movies: MOVIES })
      expect(refreshTokens).toHaveBeenCalledTimes(1)
      expect(refreshTokens).toHaveBeenCalledWith("r-old")
      const retry = traktCalls().filter(
        ([, init]) => init.headers.Authorization === "Bearer new",
      )
      expect(retry).toHaveLength(2)
    },
  )

  it("answers 401 authRequired when auth still fails after refresh", async () => {
    routeFetch({ episodes: expired, movies: expired })
    const res = await handler(get())
    expect(res.status).toBe(401)
    const body = await res.json()
    expect(body.authRequired).toBe(true)
    expect(refreshTokens).toHaveBeenCalledTimes(1) // retries once, not forever
  })

  it("answers 401 authRequired when the refresh throws", async () => {
    routeFetch({ episodes: expired, movies: expired })
    refreshTokens.mockRejectedValue(new Error("refresh exploded"))
    const res = await handler(get())
    expect(res.status).toBe(401)
    const body = await res.json()
    expect(body.authRequired).toBe(true)
    expect(body.message).toMatch(/re-auth/i)
    expect(console.error).toHaveBeenCalled()
  })

  describe("when the refresh fails (another request may have saved a pair)", () => {
    const OTHER = { access_token: "other", refresh_token: "r-other" }
    // Trakt: 401 for the "old" token, fresh data for anything else.
    const oldExpired = () => {
      const only = init =>
        init.headers.Authorization === "Bearer old" ? expired() : null
      routeFetch({
        episodes: init => only(init) ?? json(EPISODES),
        movies: init => only(init) ?? json(MOVIES),
      })
    }
    const expectReauth401 = async res => {
      expect(res.status).toBe(401)
      const body = await res.json()
      expect(body.authRequired).toBe(true)
      expect(body.message).toMatch(/Manual re-auth required/)
    }

    beforeEach(() => {
      refreshTokens.mockRejectedValue(new Error("invalid_grant-RAW"))
      getTokens.mockReset()
      getTokens.mockResolvedValueOnce({
        access_token: "old",
        refresh_token: "r-old",
      })
    })

    it("uses a newer pair another request saved", async () => {
      getTokens.mockResolvedValueOnce(OTHER)
      oldExpired()
      const res = await handler(get())
      expect(res.status).toBe(200)
      expect(await res.json()).toEqual({ tv: EPISODES, movies: MOVIES })
      expect(refreshTokens).toHaveBeenCalledTimes(1)
      expect(getTokens).toHaveBeenCalledTimes(2)
      const retry = traktCalls().filter(
        ([, init]) => init.headers.Authorization === "Bearer other",
      )
      expect(retry).toHaveLength(2)
    })

    it("answers 401 when the store still holds the same access token", async () => {
      getTokens.mockResolvedValueOnce({
        access_token: "old",
        refresh_token: "r-old",
      })
      oldExpired()
      await expectReauth401(await handler(get()))
      expect(getTokens).toHaveBeenCalledTimes(2)
      expect(traktCalls()).toHaveLength(2) // no retry fetch
    })

    it("answers 401 when the re-read returns null", async () => {
      getTokens.mockResolvedValueOnce(null)
      oldExpired()
      await expectReauth401(await handler(get()))
    })

    it("answers 401 when the re-read throws", async () => {
      getTokens.mockRejectedValueOnce(new Error("Blobs: down-RAW"))
      oldExpired()
      const res = await handler(get())
      await expectReauth401(res)
    })

    it("answers 401 without looping when the re-read pair is rejected too", async () => {
      getTokens.mockResolvedValueOnce(OTHER)
      routeFetch({ episodes: expired, movies: expired })
      await expectReauth401(await handler(get()))
      expect(refreshTokens).toHaveBeenCalledTimes(1)
      expect(getTokens).toHaveBeenCalledTimes(2)
      expect(traktCalls()).toHaveLength(4) // old x2, other x2
    })

    it("does not echo error text from the failed refresh or re-read", async () => {
      getTokens.mockRejectedValueOnce(new Error("Blobs: down-RAW"))
      oldExpired()
      const text = await (await handler(get())).text()
      expect(text).not.toContain("invalid_grant-RAW")
      expect(text).not.toContain("down-RAW")
    })
  })

  it("does not re-read the store when the refresh succeeds", async () => {
    routeFetch({
      episodes: init =>
        init.headers.Authorization === "Bearer old"
          ? expired()
          : json(EPISODES),
      movies: init =>
        init.headers.Authorization === "Bearer old" ? expired() : json(MOVIES),
    })
    const res = await handler(get())
    expect(res.status).toBe(200)
    expect(getTokens).toHaveBeenCalledTimes(1)
  })

  it("answers the fixed 500 when the fetch after a successful refresh throws", async () => {
    routeFetch({
      episodes: init => {
        if (init.headers.Authorization === "Bearer old") return expired()
        throw new Error("ECONNRESET host.internal")
      },
      movies: init =>
        init.headers.Authorization === "Bearer old" ? expired() : json(MOVIES),
    })
    const res = await handler(get())
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ message: "Internal server error" })
  })

  it("force-refresh (with the key) skips the first fetch", async () => {
    routeFetch()
    const res = await handler(get("?force-refresh=true", KEY))
    expect(res.status).toBe(200)
    expect(refreshTokens).toHaveBeenCalledTimes(1)
    expect(traktCalls()).toHaveLength(2) // only the post-refresh fetch
    for (const [, init] of traktCalls()) {
      expect(init.headers.Authorization).toBe("Bearer new")
    }
  })
})

describe("history Trakt errors", () => {
  beforeEach(() => {
    vi.stubEnv("TMDB_API_KEY", "")
    vi.stubEnv("GATSBY_TMDB_API_KEY", "")
  })
  afterEach(() => vi.unstubAllEnvs())

  it("names a possible Cloudflare challenge for an HTML 500", async () => {
    routeFetch({
      episodes: () =>
        new Response("<html>Just a moment</html>", {
          status: 500,
          headers: { "content-type": "text/html; charset=utf-8" },
        }),
    })
    const res = await handler(get())
    expect(res.status).toBe(500)
    expect((await res.json()).message).toMatch(/Cloudflare/)
  })

  it("reports the status, not the body, for a non-HTML 500", async () => {
    // The body is logged, never echoed to the public response (PR #319).
    routeFetch({
      movies: () =>
        new Response("upstream-detail-RAW", {
          status: 500,
          headers: { "content-type": "text/plain" },
        }),
    })
    const res = await handler(get())
    expect(res.status).toBe(500)
    const text = await res.text()
    expect(JSON.parse(text).message).toContain("500")
    expect(text).not.toContain("upstream-detail-RAW")
    expect(console.error.mock.calls.flat().join(" ")).toContain(
      "upstream-detail-RAW",
    )
  })
})

describe("history internal errors stay out of the public 500", () => {
  const SECRET_ACCESS = "ACCESS-SECRET-aaa111"
  const SECRET_REFRESH = "REFRESH-SECRET-bbb222"

  beforeEach(() => {
    vi.stubEnv("TMDB_API_KEY", "")
    vi.stubEnv("GATSBY_TMDB_API_KEY", "")
    getTokens.mockResolvedValue({
      access_token: SECRET_ACCESS,
      refresh_token: SECRET_REFRESH,
    })
  })
  afterEach(() => vi.unstubAllEnvs())

  const loggedText = () =>
    [console.log, console.error]
      .flatMap(spy => spy.mock.calls.flat())
      .map(arg => (arg instanceof Error ? `${arg.message}\n${arg.stack}` : arg))
      .join(" ")

  async function expectGeneric500(res) {
    expect(res.status).toBe(500)
    expect(res.headers.get("Content-Type")).toBe("application/json")
    const text = await res.text()
    expect(JSON.parse(text)).toEqual({ message: "Internal server error" })
    expect(text).not.toContain(SECRET_ACCESS)
    expect(text).not.toContain(SECRET_REFRESH)
    return text
  }

  it("hides a Blobs failure from getTokens()", async () => {
    getTokens.mockRejectedValue(new Error("Blobs: store unavailable at X"))
    const text = await expectGeneric500(await handler(get()))
    expect(text).not.toContain("Blobs")
    expect(text).not.toContain("store unavailable")
    expect(loggedText()).toContain("Blobs: store unavailable at X")
    expect(loggedText()).not.toContain(SECRET_ACCESS)
  })

  it("hides a network error from the Trakt fetch", async () => {
    fetchMock.mockRejectedValue(new Error("ECONNRESET host.internal"))
    const text = await expectGeneric500(await handler(get()))
    expect(text).not.toContain("ECONNRESET")
    expect(text).not.toContain("host.internal")
    expect(loggedText()).toContain("ECONNRESET host.internal")
    expect(loggedText()).not.toContain(SECRET_ACCESS)
    expect(loggedText()).not.toContain(SECRET_REFRESH)
  })

  it("hides the parse error when Trakt answers 200 with invalid JSON", async () => {
    routeFetch({
      episodes: () => new Response("not json {", { status: 200 }),
    })
    const text = await expectGeneric500(await handler(get()))
    expect(text).not.toMatch(/JSON|token|Unexpected/i)
    expect(console.error).toHaveBeenCalled()
    expect(loggedText()).not.toContain(SECRET_ACCESS)
    expect(loggedText()).not.toContain(SECRET_REFRESH)
  })

  it("still shows the public Cloudflare message and logs it", async () => {
    routeFetch({
      movies: () =>
        new Response("<html></html>", {
          status: 503,
          headers: { "content-type": "text/html" },
        }),
    })
    const res = await handler(get())
    expect(res.status).toBe(500)
    expect((await res.json()).message).toBe(
      "Trakt API blocked (status 503) \u2014 possible Cloudflare challenge",
    )
    expect(console.error).toHaveBeenCalled()
  })

  it("still shows the status for a non-HTML Trakt failure", async () => {
    routeFetch({
      episodes: () =>
        new Response("detail", {
          status: 502,
          headers: { "content-type": "application/json" },
        }),
    })
    const res = await handler(get())
    expect(res.status).toBe(500)
    expect((await res.json()).message).toBe("Failed to fetch history (502)")
    expect(console.error).toHaveBeenCalled()
  })
})

// ---- Time limits on upstream calls ----

// AbortSignal.timeout is not driven by fake timers, so replace it with signals
// the test aborts itself, the way a real timeout would.
function controlTimeouts() {
  const made = []
  const controllers = new Map()
  vi.spyOn(AbortSignal, "timeout").mockImplementation(ms => {
    const controller = new AbortController()
    made.push(ms)
    controllers.set(controller.signal, controller)
    return controller.signal
  })
  return {
    made,
    timeOut: signal =>
      controllers
        .get(signal)
        .abort(new DOMException("timed out", "TimeoutError")),
  }
}

// A reply that never comes: rejects only when its signal aborts.
const hang = signal =>
  new Promise((_, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason), {
      once: true,
    })
  })

describe("history time limits", () => {
  let timeouts
  beforeEach(() => {
    vi.stubEnv("TRAKT_CLIENT_ID", "cid")
    vi.stubEnv("TMDB_API_KEY", "tk")
    vi.stubEnv("GATSBY_TMDB_API_KEY", "")
    timeouts = controlTimeouts()
  })
  afterEach(() => vi.unstubAllEnvs())

  const callFor = (calls, part) => calls.find(([u]) => String(u).includes(part))

  it("gives each Trakt call 8 s and each TMDB call 3 s", async () => {
    routeFetch()
    await handler(get())
    expect(timeouts.made.sort()).toEqual([3000, 3000, 8000, 8000])
    for (const [, init] of traktCalls()) expect(init.signal).toBeDefined()
    for (const [, init] of tmdbCalls()) expect(init.signal).toBeDefined()
  })

  it("answers 200 with image: null for a poster that never answers", async () => {
    routeFetch({
      tmdb: (u, init) =>
        u.includes("/tv/")
          ? hang(init.signal)
          : json({ poster_path: "/m.jpg" }),
    })
    const pending = handler(get())
    await vi.waitFor(() => expect(tmdbCalls()).toHaveLength(2))
    timeouts.timeOut(callFor(tmdbCalls(), "/tv/")[1].signal)
    const res = await pending
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.tv[0].image).toBeNull()
    expect(body.movies[0].image).toBe("https://image.tmdb.org/t/p/w300/m.jpg")
    expect(console.error).toHaveBeenCalled()
  })

  it("covers reading the poster body, not just the headers", async () => {
    routeFetch({
      tmdb: (u, init) =>
        u.includes("/tv/")
          ? { ok: true, json: () => hang(init.signal) }
          : json({ poster_path: "/m.jpg" }),
    })
    const pending = handler(get())
    await vi.waitFor(() => expect(tmdbCalls()).toHaveLength(2))
    timeouts.timeOut(callFor(tmdbCalls(), "/tv/")[1].signal)
    const res = await pending
    expect(res.status).toBe(200)
    expect((await res.json()).tv[0].image).toBeNull()
  })

  it.each(["episodes", "movies"])(
    "answers 504 with a fixed message when the Trakt %s call never answers",
    async which => {
      routeFetch({ [which]: init => hang(init.signal) })
      const pending = handler(get())
      await vi.waitFor(() => expect(traktCalls()).toHaveLength(2))
      timeouts.timeOut(callFor(traktCalls(), `/history/${which}`)[1].signal)
      const res = await pending
      expect(res.status).toBe(504)
      expect(res.headers.get("Content-Type")).toBe("application/json")
      expect(await res.json()).toEqual({
        message: "Trakt did not answer in time",
      })
      expect(refreshTokens).not.toHaveBeenCalled()
      expect(tmdbCalls()).toHaveLength(0)
    },
  )

  it("covers reading the Trakt body, not just the headers", async () => {
    routeFetch({
      episodes: init => ({
        ok: true,
        status: 200,
        json: () => hang(init.signal),
      }),
    })
    const pending = handler(get())
    await vi.waitFor(() => expect(traktCalls()).toHaveLength(2))
    timeouts.timeOut(callFor(traktCalls(), "/history/episodes")[1].signal)
    const res = await pending
    expect(res.status).toBe(504)
    expect((await res.json()).message).toBe("Trakt did not answer in time")
  })

  it("covers reading the body of a failed Trakt reply", async () => {
    routeFetch({
      movies: init => ({
        ok: false,
        status: 500,
        headers: new Headers({ "content-type": "text/plain" }),
        text: () => hang(init.signal),
      }),
    })
    const pending = handler(get())
    await vi.waitFor(() => expect(traktCalls()).toHaveLength(2))
    timeouts.timeOut(callFor(traktCalls(), "/history/movies")[1].signal)
    expect((await pending).status).toBe(504)
  })

  it("answers 504 when the retry after a refresh never answers", async () => {
    routeFetch({
      episodes: init =>
        init.headers.Authorization === "Bearer old"
          ? new Response("", { status: 401 })
          : hang(init.signal),
      movies: init =>
        init.headers.Authorization === "Bearer old"
          ? new Response("", { status: 401 })
          : json(MOVIES),
    })
    const pending = handler(get())
    await vi.waitFor(() => expect(traktCalls()).toHaveLength(4))
    const retry = traktCalls().find(
      ([u, init]) =>
        String(u).includes("/history/episodes") &&
        init.headers.Authorization === "Bearer new",
    )
    timeouts.timeOut(retry[1].signal)
    const res = await pending
    expect(res.status).toBe(504)
    expect(refreshTokens).toHaveBeenCalledTimes(1)
  })

  it("keeps a non-timeout failure as the generic 500", async () => {
    routeFetch({
      episodes: () => {
        throw new DOMException("gone", "AbortError")
      },
    })
    const res = await handler(get())
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ message: "Internal server error" })
  })
})
