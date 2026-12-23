import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  decodeCover,
  MAX_COVER_BYTES,
  sanitizeListening,
  toResponse,
} from "./listening.js"

const data = new Map()
const store = {
  get: vi.fn(async (key, opts) => {
    if (!data.has(key)) return null
    const value = data.get(key)
    return opts?.type === "json" ? JSON.parse(value) : value
  }),
  set: vi.fn(async (key, value) => {
    data.set(key, value instanceof Blob ? await value.arrayBuffer() : value)
  }),
  setJSON: vi.fn(async (key, value) => {
    data.set(key, JSON.stringify(value))
  }),
  delete: vi.fn(async key => {
    data.delete(key)
  }),
  list: vi.fn(async ({ prefix }) => ({
    blobs: [...data.keys()]
      .filter(k => k.startsWith(prefix))
      .map(key => ({ key })),
  })),
}
vi.mock("@netlify/blobs", () => ({ getStore: vi.fn(() => store) }))

const { getStore } = await import("@netlify/blobs")
const handler = (await import("../listening.js")).default

const jpeg = (size = 64, fill = 1) =>
  Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
    Buffer.alloc(size, fill),
  ])
const b64 = bytes => bytes.toString("base64")
const ID_A = "a".repeat(40)
const ID_B = "b".repeat(40)

const body = (over = {}) => ({
  recentTracks: [
    {
      name: "Doomsday",
      artist: "MF DOOM",
      album: "Operation: Doomsday",
      timestamp: 1797000000000,
      cover: ID_A,
    },
    {
      name: "Red and Gold",
      artist: "MF DOOM",
      album: "Operation: Doomsday",
      timestamp: 1796990000000,
      cover: ID_A,
    },
  ],
  topTracks: [
    {
      name: "Doomsday",
      artist: "MF DOOM",
      album: "Operation: Doomsday",
      playcount: 2,
      cover: ID_A,
    },
  ],
  covers: { [ID_A]: b64(jpeg()) },
  ...over,
})

describe("decodeCover", () => {
  it("accepts a small JPEG", () => {
    expect(decodeCover(b64(jpeg()))?.length).toBe(68)
  })
  it.each([
    ["a PNG", b64(Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4]))],
    ["not base64", "<script>alert(1)</script>"],
    ["an empty string", ""],
    ["a number", 5],
    ["a JPEG over the size limit", b64(jpeg(MAX_COVER_BYTES))],
  ])("refuses %s", (_name, value) => {
    expect(decodeCover(value)).toBeNull()
  })
})

describe("sanitizeListening", () => {
  it("keeps known fields only and cuts long strings", () => {
    const { summary } = sanitizeListening(
      body({
        recentTracks: [
          {
            name: "x".repeat(500),
            artist: " A ",
            album: "",
            timestamp: "1797000000000",
            url: "javascript:alert(1)",
            image: "http://evil.example/x.gif",
            extra: 1,
          },
        ],
      }),
    )
    expect(summary.recentTracks).toEqual([
      {
        name: "x".repeat(200),
        artist: "A",
        album: null,
        cover: null,
        timestamp: 1797000000000,
      },
    ])
  })

  it("drops tracks with no name or artist, and anything that is not a track", () => {
    const { summary } = sanitizeListening(
      body({
        recentTracks: [
          { name: "No artist" },
          { artist: "No name" },
          null,
          "x",
          3,
        ],
        topTracks: "nope",
      }),
    )
    expect(summary).toEqual({ recentTracks: [], topTracks: [] })
  })

  it("caps the lists at 10 recent and 5 top", () => {
    const many = Array.from({ length: 30 }, (_, i) => ({
      name: `T${i}`,
      artist: "A",
    }))
    const { summary } = sanitizeListening({
      recentTracks: many,
      topTracks: many,
    })
    expect(summary.recentTracks).toHaveLength(10)
    expect(summary.topTracks).toHaveLength(5)
  })

  it("keeps a cover only when its JPEG came in the same request", () => {
    const { summary, covers } = sanitizeListening(
      body({
        recentTracks: [
          { name: "Has art", artist: "A", cover: ID_A },
          { name: "Art not sent", artist: "A", cover: ID_B },
          { name: "Bad id", artist: "A", cover: "../../etc/passwd" },
        ],
        topTracks: [],
        covers: {
          [ID_A]: b64(jpeg()),
          "not-an-id": b64(jpeg()),
          ["c".repeat(40)]: b64(jpeg()),
        },
      }),
    )
    expect(summary.recentTracks.map(t => t.cover)).toEqual([ID_A, null, null])
    expect([...covers.keys()]).toEqual([ID_A]) // the unused and the badly named ones are dropped
  })

  it("uses a play count of at least 1 and a null time for a bad one", () => {
    const { summary } = sanitizeListening({
      recentTracks: [{ name: "T", artist: "A", timestamp: "yesterday" }],
      topTracks: [
        { name: "T", artist: "A", playcount: -4 },
        { name: "U", artist: "A", playcount: 7 },
      ],
    })
    expect(summary.recentTracks[0].timestamp).toBeNull()
    expect(summary.topTracks.map(t => t.playcount)).toEqual([1, 7])
  })

  it.each([null, undefined, "x", 4, []])("gives empty lists for %s", input => {
    expect(sanitizeListening(input).summary).toEqual({
      recentTracks: [],
      topTracks: [],
    })
  })
})

describe("toResponse", () => {
  it("gives the card the shape the Last.fm function gave", () => {
    const { summary } = sanitizeListening(body())
    const out = toResponse({
      ...summary,
      updatedAt: "2026-12-15T20:00:00.000Z",
    })
    expect(out.recentTracks[0]).toEqual({
      name: "Doomsday",
      artist: "MF DOOM",
      album: "Operation: Doomsday",
      url: null,
      image: `/api/listening?cover=${ID_A}`,
      isNowPlaying: false,
      timestamp: 1797000000000,
    })
    expect(out.topTracks[0]).toMatchObject({
      playcount: 2,
      image: `/api/listening?cover=${ID_A}`,
    })
    expect(out.updatedAt).toBe("2026-12-15T20:00:00.000Z")
  })
  it("uses a null image for a track with no cover", () => {
    const out = toResponse({
      recentTracks: [{ name: "T", artist: "A", cover: null }],
      topTracks: [],
    })
    expect(out.recentTracks[0].image).toBeNull()
  })
})

describe("handler", () => {
  const URL_ = "https://x.test/.netlify/functions/listening"
  const post = (payload, key = "secret") =>
    handler(
      new Request(URL_, {
        method: "POST",
        headers: key === null ? {} : { "X-Tracker-Key": key },
        body: typeof payload === "string" ? payload : JSON.stringify(payload),
      }),
    )
  const get = (query = "") => handler(new Request(URL_ + query))

  beforeEach(() => {
    data.clear()
    vi.clearAllMocks()
    vi.stubEnv("TRACKER_KEY", "secret")
    vi.stubEnv("LISTENING_KEY", "")
    vi.spyOn(console, "error").mockImplementation(() => {})
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it("answers 404 before anything was pushed", async () => {
    const res = await get()
    expect(res.status).toBe(404)
    expect(getStore).toHaveBeenCalledWith({
      name: "now-cache",
      consistency: "strong",
    })
  })

  it("stores a push and serves it with cover addresses", async () => {
    expect((await post(body())).status).toBe(204)
    const res = await get()
    expect(res.status).toBe(200)
    const out = await res.json()
    expect(out.recentTracks.map(t => t.name)).toEqual([
      "Doomsday",
      "Red and Gold",
    ])
    expect(out.recentTracks[0].image).toBe(`/api/listening?cover=${ID_A}`)
    expect(out.topTracks[0].playcount).toBe(2)
    expect(Date.parse(out.updatedAt)).not.toBeNaN()
  })

  it("serves a stored cover as a JPEG and nothing else", async () => {
    await post(body())
    const res = await get(`?cover=${ID_A}`)
    expect(res.status).toBe(200)
    expect(res.headers.get("Content-Type")).toBe("image/jpeg")
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff")
    expect(Buffer.from(await res.arrayBuffer()).equals(jpeg())).toBe(true)
    expect((await get(`?cover=${ID_B}`)).status).toBe(404)
    expect((await get("?cover=../listening")).status).toBe(400)
    expect((await get("?cover=")).status).toBe(400)
  })

  it("removes covers the next push no longer uses", async () => {
    await post(body())
    await post(
      body({
        recentTracks: [{ name: "New", artist: "B", cover: ID_B }],
        topTracks: [],
        covers: { [ID_B]: b64(jpeg(32, 2)) },
      }),
    )
    expect((await get(`?cover=${ID_A}`)).status).toBe(404)
    expect((await get(`?cover=${ID_B}`)).status).toBe(200)
  })

  it.each([
    ["an empty object", {}],
    ["empty lists", { recentTracks: [], topTracks: [] }],
    ["an error object", { error: "plex down" }],
    ["null", null],
  ])("refuses %s with 422 and keeps what is stored", async (_name, payload) => {
    await post(body())
    expect((await post(payload)).status).toBe(422)
    const out = await (await get()).json()
    expect(out.recentTracks).toHaveLength(2)
    expect((await get(`?cover=${ID_A}`)).status).toBe(200)
  })

  it("keeps a cover the stored summary uses even if this push did not send it", async () => {
    // Two pushes overlap: the other one's summary and cover are already stored
    // when this one gets to its clean-up.
    data.set(`listening-cover:${ID_B}`, jpeg(32, 2).buffer)
    store.setJSON.mockImplementationOnce(async key => {
      data.set(
        key,
        JSON.stringify({
          recentTracks: [{ name: "Other", artist: "B", cover: ID_B }],
          topTracks: [],
        }),
      )
    })
    expect((await post(body())).status).toBe(204)
    expect((await get(`?cover=${ID_B}`)).status).toBe(200)
    expect((await get(`?cover=${ID_A}`)).status).toBe(404)
  })

  it("still accepts the push when removing old covers fails", async () => {
    store.list.mockRejectedValueOnce(new Error("blobs down"))
    expect((await post(body())).status).toBe(204)
    expect((await get()).status).toBe(200)
  })

  it.each([
    ["a wrong key", "nope"],
    ["no key", null],
  ])("refuses a push with %s and stores nothing", async (_name, key) => {
    expect((await post(body(), key)).status).toBe(401)
    expect(data.size).toBe(0)
  })

  it("answers 503 when no key is configured", async () => {
    vi.stubEnv("TRACKER_KEY", "")
    expect((await post(body())).status).toBe(503)
  })

  it("uses LISTENING_KEY instead of TRACKER_KEY when it is set", async () => {
    vi.stubEnv("LISTENING_KEY", "music-only")
    expect((await post(body(), "secret")).status).toBe(401)
    expect((await post(body(), "music-only")).status).toBe(204)
  })

  it("refuses a body that is too large or not JSON", async () => {
    expect((await post("x".repeat(1500 * 1024))).status).toBe(413)
    expect((await post("{not json")).status).toBe(400)
    expect(data.size).toBe(0)
  })

  it.each([
    ["the right key, 400", "secret", 400, { error: "Bad request" }],
    ["a wrong key, 401", "nope", 401, { error: "Unauthorized" }],
  ])(
    "with a body stream that fails and %s",
    async (_name, key, status, expected) => {
      const res = await handler(
        new Request(URL_, {
          method: "POST",
          headers: { "X-Tracker-Key": key },
          body: new ReadableStream({
            start(controller) {
              controller.error(new Error("boom"))
            },
          }),
          duplex: "half",
        }),
      )
      expect(res.status).toBe(status)
      expect(await res.json()).toEqual(expected)
      expect(store.set).not.toHaveBeenCalled()
      expect(store.setJSON).not.toHaveBeenCalled()
      expect(data.size).toBe(0)
    },
  )

  it("answers 405 for other methods and 500 when the store fails", async () => {
    expect(
      (await handler(new Request(URL_, { method: "DELETE" }))).status,
    ).toBe(405)
    store.get.mockRejectedValueOnce(new Error("blobs down"))
    expect((await get()).status).toBe(500)
  })
})
