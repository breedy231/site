import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  store: { get: vi.fn(), setJSON: vi.fn(), getMetadata: vi.fn() },
  accessToken: vi.fn(),
  buildTracklist: vi.fn(),
  upsertPlaylist: vi.fn(),
  spotifyCtor: vi.fn(),
  bookInfo: vi.fn(),
  pickAlbums: vi.fn(),
}))

vi.mock("./spotify.js", () => ({
  store: () => mocks.store,
  accessToken: (...args) => mocks.accessToken(...args),
  Spotify: class {
    constructor(token) {
      mocks.spotifyCtor(token)
    }
    buildTracklist(...args) {
      return mocks.buildTracklist(...args)
    }
    upsertPlaylist(...args) {
      return mocks.upsertPlaylist(...args)
    }
  },
}))

vi.mock("./soundtrack.js", async () => {
  const actual = await vi.importActual("./soundtrack.js")
  return {
    ...actual,
    bookInfo: (...args) => mocks.bookInfo(...args),
    pickAlbums: (...args) => mocks.pickAlbums(...args),
  }
})

const { soundtrackKey } = await vi.importActual("./soundtrack.js")
const handler = (await import("../reading-soundtrack.js")).default

const NOW = new Date("2026-12-13T12:00:00Z")
const ENDPOINT = "https://site.example/api/reading-soundtrack"
const KEY = "tracker-secret"

const ENV_NAMES = ["TRACKER_KEY", "ANTHROPIC_API_KEY"]
const savedEnv = {}

const get = (query = "") => handler(new Request(`${ENDPOINT}${query}`))

// POST with the right key unless `key` is given (null = no header).
const post = (step, body, { key = KEY, raw } = {}) =>
  handler(
    new Request(`${ENDPOINT}${step ? `?step=${step}` : ""}`, {
      method: "POST",
      headers: key === null ? {} : { "x-tracker-key": key },
      body: raw ?? JSON.stringify(body),
    }),
  )

const pick = (n, extra = {}) => ({
  artist: `Artist ${n}`,
  album: `Album ${n}`,
  why: `why ${n}`,
  ...extra,
})

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
  for (const n of ENV_NAMES) savedEnv[n] = process.env[n]
  process.env.TRACKER_KEY = KEY
  process.env.ANTHROPIC_API_KEY = "anthropic-key"
  for (const m of [
    mocks.store.get,
    mocks.store.setJSON,
    mocks.store.getMetadata,
    mocks.accessToken,
    mocks.buildTracklist,
    mocks.upsertPlaylist,
    mocks.spotifyCtor,
    mocks.bookInfo,
    mocks.pickAlbums,
  ]) {
    m.mockReset()
  }
  mocks.store.get.mockResolvedValue(null)
  mocks.store.getMetadata.mockResolvedValue(null)
  mocks.accessToken.mockResolvedValue("spotify-token")
  mocks.bookInfo.mockResolvedValue("About the book.")
  mocks.pickAlbums.mockResolvedValue({
    summary: "s",
    mood_tags: [],
    picks: [pick(1)],
  })
  mocks.buildTracklist.mockResolvedValue({
    uris: ["u1", "u2"],
    durationMs: 170_000,
    albums: [{ artist: "Artist 1", album: "Album 1", found: true }],
  })
  mocks.upsertPlaylist.mockResolvedValue({
    id: "pl1",
    url: "https://open.spotify.com/playlist/pl1",
  })
  vi.spyOn(console, "error").mockImplementation(() => {})
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  for (const n of ENV_NAMES) {
    if (savedEnv[n] === undefined) delete process.env[n]
    else process.env[n] = savedEnv[n]
  }
})

describe("GET", () => {
  it("with no title reports only whether Spotify is connected", async () => {
    mocks.store.getMetadata.mockResolvedValue({ etag: "x" })
    const res = await get()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ result: null, spotifyConnected: true })
    expect(mocks.store.get).not.toHaveBeenCalled()
    expect(mocks.store.getMetadata).toHaveBeenCalledWith("spotify-tokens")
  })

  it("reports spotifyConnected false when there are no tokens", async () => {
    const res = await get()
    expect(await res.json()).toEqual({ result: null, spotifyConnected: false })
  })

  it("reads the stored result for the title and chapter", async () => {
    const stored = { playlistUrl: "https://open.spotify.com/playlist/x" }
    mocks.store.get.mockResolvedValue(stored)
    const res = await get("?title=Dune&chapter=3")
    expect(mocks.store.get).toHaveBeenCalledWith(
      `result:${soundtrackKey("Dune", "3")}`,
      { type: "json" },
    )
    expect(await res.json()).toEqual({
      result: stored,
      spotifyConnected: false,
    })
  })

  it("answers result null when nothing is stored for the title", async () => {
    const res = await get("?title=Dune")
    expect((await res.json()).result).toBeNull()
  })

  it("builds the key from the first 200 characters of a long title", async () => {
    const title = "t".repeat(300)
    await get(`?title=${title}`)
    expect(mocks.store.get).toHaveBeenCalledWith(
      `result:${soundtrackKey("t".repeat(200), null)}`,
      { type: "json" },
    )
  })

  it("treats a blank title as no title", async () => {
    await get("?title=%20%20")
    expect(mocks.store.get).not.toHaveBeenCalled()
  })

  it.each([
    ["store().get", () => mocks.store.get],
    ["store().getMetadata", () => mocks.store.getMetadata],
  ])(
    "answers a fixed JSON 500 and logs when %s rejects",
    async (_label, target) => {
      target().mockRejectedValue(new Error("blobs-secret-detail"))
      const res = await get("?title=Dune")
      expect(res.status).toBe(500)
      expect(res.headers.get("Content-Type")).toBe("application/json")
      const text = await res.text()
      expect(JSON.parse(text)).toEqual({ error: "Failed to load soundtrack" })
      expect(text).not.toContain("blobs-secret-detail")
      expect(console.error).toHaveBeenCalledTimes(1)
      expect(console.error).toHaveBeenCalledWith(
        "reading-soundtrack GET failed:",
        expect.objectContaining({ message: "blobs-secret-detail" }),
      )
    },
  )

  it("answers a JSON 500 when getMetadata rejects without a title", async () => {
    mocks.store.getMetadata.mockRejectedValue(new Error("boom"))
    const res = await get()
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: "Failed to load soundtrack" })
  })

  it("answers a JSON 500 when store().get throws synchronously", async () => {
    mocks.store.get.mockImplementation(() => {
      throw new Error("sync boom")
    })
    const res = await get("?title=Dune")
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: "Failed to load soundtrack" })
  })
})

describe("method and auth", () => {
  it("answers 405 for PUT", async () => {
    const res = await handler(
      new Request(ENDPOINT, {
        method: "PUT",
        headers: { "x-tracker-key": KEY },
      }),
    )
    expect(res.status).toBe(405)
  })

  it("answers 503 when TRACKER_KEY is unset", async () => {
    delete process.env.TRACKER_KEY
    const res = await post("picks", { title: "Dune" })
    expect(res.status).toBe(503)
    expect(mocks.pickAlbums).not.toHaveBeenCalled()
  })

  it.each([
    ["no key", null],
    ["a wrong key", "wrong"],
  ])("answers 401 with %s", async (_label, key) => {
    const res = await post("picks", { title: "Dune" }, { key })
    expect(res.status).toBe(401)
    expect(mocks.bookInfo).not.toHaveBeenCalled()
    expect(mocks.pickAlbums).not.toHaveBeenCalled()
    expect(mocks.accessToken).not.toHaveBeenCalled()
  })
})

describe("POST body", () => {
  it("answers 400 for a body over 32 KiB", async () => {
    const res = await post("picks", null, {
      raw: JSON.stringify({ title: "Dune", pad: "x".repeat(32 * 1024) }),
    })
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: "Bad request" })
  })

  it("answers 400 for a body that is not JSON", async () => {
    const res = await post("picks", null, { raw: "not json" })
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: "Bad request" })
  })

  it.each([
    ["an empty object", {}],
    ["an empty title", { title: "" }],
    ["a title of spaces", { title: "   " }],
  ])("answers 400 title required for %s", async (_label, body) => {
    const res = await post("picks", body)
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: "title required" })
  })

  it.each([
    ["an unknown step", "other"],
    ["no step", undefined],
  ])("answers 400 for %s", async (_label, step) => {
    const res = await post(step, { title: "Dune" })
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: "step must be picks or build" })
  })

  it.each([
    ["null", null],
    ["array", [{ title: "Dune" }]],
    ["string", "Dune"],
    ["number", 42],
  ])("answers 400 Bad request for a %s body", async (_label, body) => {
    const res = await post("picks", body)
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: "Bad request" })
  })
})

describe("step=picks", () => {
  it("answers 503 without ANTHROPIC_API_KEY and calls nothing", async () => {
    delete process.env.ANTHROPIC_API_KEY
    const res = await post("picks", { title: "Dune" })
    expect(res.status).toBe(503)
    expect(await res.json()).toEqual({
      error: "ANTHROPIC_API_KEY not configured",
    })
    expect(mocks.bookInfo).not.toHaveBeenCalled()
    expect(mocks.pickAlbums).not.toHaveBeenCalled()
  })

  it("passes the trimmed book and its description to the model", async () => {
    await post("picks", {
      title: " Dune ",
      author: "Frank Herbert",
      chapter: "3",
    })
    expect(mocks.bookInfo).toHaveBeenCalledWith("Dune", "Frank Herbert")
    expect(mocks.pickAlbums).toHaveBeenCalledWith({
      title: "Dune",
      author: "Frank Herbert",
      chapter: "3",
      about: "About the book.",
    })
  })

  it("cleans the model's picks and cuts about to 300", async () => {
    mocks.bookInfo.mockResolvedValue("a".repeat(400))
    const picks = [
      ...Array.from({ length: 18 }, (_, i) => pick(i)),
      pick(99, { artist: undefined }),
    ]
    picks.splice(1, 0, pick(50, { artist: "" }), pick(51, { album: "  " }))
    picks.splice(4, 0, null, "junk")
    picks[0] = pick(0, { why: "w".repeat(400) })
    mocks.pickAlbums.mockResolvedValue({
      summary: "s",
      mood_tags: ["calm"],
      picks,
    })

    const res = await post("picks", { title: "Dune" })
    expect(res.status).toBe(200)
    const data = await res.json()
    expect(data.picks).toHaveLength(15)
    expect(data.picks[0].why).toBe("w".repeat(300))
    expect(data.picks.every(p => p.artist && p.album)).toBe(true)
    expect(data.picks.map(p => p.artist)).not.toContain("")
    expect(data.picks[1].artist).toBe("Artist 1")
    expect(data.about).toBe("a".repeat(300))
    expect(data.summary).toBe("s")
    expect(data.mood_tags).toEqual(["calm"])
  })

  it("answers about null when there is no description", async () => {
    mocks.bookInfo.mockResolvedValue(null)
    const res = await post("picks", { title: "Dune" })
    expect((await res.json()).about).toBeNull()
  })
})

describe("step=build", () => {
  const build = (extra = {}, title = "Dune") =>
    post("build", { title, picks: [pick(1)], ...extra })

  it.each([
    ["missing", {}],
    ["empty", { picks: [] }],
    ["not an array", { picks: "nope" }],
    ["all invalid", { picks: [{ artist: "", album: "x" }] }],
  ])("answers 400 No picks when picks are %s", async (_label, extra) => {
    const res = await post("build", { title: "Dune", ...extra })
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: "No picks" })
    expect(mocks.accessToken).not.toHaveBeenCalled()
  })

  it("answers 409 when Spotify is not connected", async () => {
    mocks.accessToken.mockResolvedValue(null)
    const res = await build()
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: "spotify_not_connected" })
    expect(mocks.buildTracklist).not.toHaveBeenCalled()
  })

  it("answers 422 with the albums and stores nothing when none were found", async () => {
    const albums = [{ artist: "A", album: "B", found: false }]
    mocks.buildTracklist.mockResolvedValue({
      uris: [],
      durationMs: 0,
      albums,
    })
    const res = await build()
    expect(res.status).toBe(422)
    const data = await res.json()
    expect(data.albums).toEqual(albums)
    expect(data.error).toBeTruthy()
    expect(mocks.upsertPlaylist).not.toHaveBeenCalled()
    expect(mocks.store.setJSON).not.toHaveBeenCalled()
  })

  it("builds, saves and answers the result", async () => {
    const chapter = "c".repeat(60)
    const res = await build({ chapter, summary: "A summary." })
    expect(res.status).toBe(200)
    const data = await res.json()

    const name = `Reading: Dune (${"c".repeat(40)})`
    expect(mocks.spotifyCtor).toHaveBeenCalledWith("spotify-token")
    expect(mocks.buildTracklist).toHaveBeenCalledWith([pick(1)])
    expect(mocks.upsertPlaylist).toHaveBeenCalledWith(
      name,
      "Lyrics-free reading soundtrack. A summary.",
      ["u1", "u2"],
    )
    expect(data).toMatchObject({
      title: "Dune",
      chapter,
      name,
      summary: "A summary.",
      playlistUrl: "https://open.spotify.com/playlist/pl1",
      trackCount: 2,
      durationMin: 3,
      builtAt: NOW.toISOString(),
    })
    expect(data.albums).toHaveLength(1)

    expect(mocks.store.setJSON).toHaveBeenCalledTimes(1)
    const [key, saved] = mocks.store.setJSON.mock.calls[0]
    expect(key).toBe(`result:${soundtrackKey("Dune", chapter)}`)
    expect(saved).toEqual(data)
  })

  it.each([
    [144_000, 2],
    [150_000, 3],
    [170_000, 3],
  ])("rounds %i ms to %i minutes", async (durationMs, minutes) => {
    mocks.buildTracklist.mockResolvedValue({
      uris: ["u1"],
      durationMs,
      albums: [],
    })
    const res = await build()
    expect((await res.json()).durationMin).toBe(minutes)
  })

  it("names the playlist without brackets when there is no chapter", async () => {
    await build()
    expect(mocks.upsertPlaylist.mock.calls[0][0]).toBe("Reading: Dune")
    expect(mocks.store.setJSON.mock.calls[0][0]).toBe(
      `result:${soundtrackKey("Dune", null)}`,
    )
  })

  it("keeps at most 8 string mood tags, each cut to 30", async () => {
    const mood_tags = [
      "one",
      42,
      "t".repeat(50),
      "four",
      "five",
      "six",
      "seven",
      "eight",
      "nine",
      "ten",
    ]
    const res = await build({ mood_tags })
    const data = await res.json()
    expect(data.mood_tags).toEqual([
      "one",
      "t".repeat(30),
      "four",
      "five",
      "six",
      "seven",
      "eight",
      "nine",
    ])
  })

  it("answers no mood tags when mood_tags is not an array", async () => {
    const res = await build({ mood_tags: "calm" })
    expect((await res.json()).mood_tags).toEqual([])
  })

  it("cuts a 300-character summary to 250", async () => {
    const res = await build({ summary: "s".repeat(300) })
    expect((await res.json()).summary).toBe("s".repeat(250))
    expect(mocks.upsertPlaylist.mock.calls[0][1]).toBe(
      `Lyrics-free reading soundtrack. ${"s".repeat(250)}`,
    )
  })
})

describe("failures inside a step", () => {
  it("answers 502 with the message and logs a failed build", async () => {
    mocks.buildTracklist.mockRejectedValue(new Error("boom"))
    const res = await post("build", { title: "Dune", picks: [pick(1)] })
    expect(res.status).toBe(502)
    expect(await res.json()).toEqual({ error: "boom" })
    expect(console.error).toHaveBeenCalledTimes(1)
    expect(mocks.store.setJSON).not.toHaveBeenCalled()
  })

  it("answers 502 with the message and logs a failed picks step", async () => {
    mocks.pickAlbums.mockRejectedValue(new Error("boom"))
    const res = await post("picks", { title: "Dune" })
    expect(res.status).toBe(502)
    expect(await res.json()).toEqual({ error: "boom" })
    expect(console.error).toHaveBeenCalledTimes(1)
  })

  it("answers 'Failed' when the error has no message", async () => {
    mocks.pickAlbums.mockRejectedValue(new Error(""))
    const res = await post("picks", { title: "Dune" })
    expect(res.status).toBe(502)
    expect(await res.json()).toEqual({ error: "Failed" })
  })
})
