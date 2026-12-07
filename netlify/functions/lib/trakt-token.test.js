import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("./trakt-tokens.js", () => ({
  saveTokens: vi.fn(),
}))

const { saveTokens } = await import("./trakt-tokens.js")
const handler = (await import("../trakt-token.js")).default

const KEY = "correct horse battery staple"
const TOKENS = {
  access_token: "new-access",
  refresh_token: "new-refresh",
  expires_in: 7776000,
  created_at: 1700000000,
}

function post({ key, body = { code: "abc123def456ghi789" } } = {}) {
  const headers = { "Content-Type": "application/json" }
  if (key !== undefined) headers["X-Tracker-Key"] = key
  return new Request("https://example.test/api/trakt-token", {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  })
}

let fetchMock
let logSpy
let errorSpy

beforeEach(() => {
  process.env.TRACKER_KEY = KEY
  process.env.TRAKT_CLIENT_ID = "client-id-0123456789"
  process.env.TRAKT_CLIENT_SECRET = "client-secret"
  saveTokens.mockReset()
  fetchMock = vi.fn(
    async () =>
      new Response(JSON.stringify(TOKENS), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
  )
  vi.stubGlobal("fetch", fetchMock)
  logSpy = vi.spyOn(console, "log").mockImplementation(() => {})
  errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  delete process.env.TRACKER_KEY
  delete process.env.TRAKT_CLIENT_ID
  delete process.env.TRAKT_CLIENT_SECRET
})

async function expectRejected(res) {
  expect(res.status).toBe(401)
  expect(res.headers.get("content-type")).toContain("application/json")
  expect(await res.json()).toEqual({ error: "Unauthorized" })
  expect(fetchMock).not.toHaveBeenCalled()
  expect(saveTokens).not.toHaveBeenCalled()
}

describe("trakt-token write auth", () => {
  it("rejects a request with no key before calling Trakt or storage", async () => {
    await expectRejected(await handler(post()))
  })

  it("rejects a wrong key the same way", async () => {
    await expectRejected(await handler(post({ key: "not the passphrase" })))
  })

  it("rejects a wrong key of the same length", async () => {
    await expectRejected(await handler(post({ key: "x".repeat(KEY.length) })))
  })

  it("rejects everything when TRACKER_KEY is not configured", async () => {
    delete process.env.TRACKER_KEY
    await expectRejected(await handler(post({ key: KEY })))
    await expectRejected(await handler(post({ key: "" })))
    await expectRejected(await handler(post()))
    expect(errorSpy).toHaveBeenCalledWith(
      expect.stringContaining("TRACKER_KEY is not set"),
    )
  })

  it("rejects before reading the body (bad JSON still gets 401)", async () => {
    const req = new Request("https://example.test/api/trakt-token", {
      method: "POST",
      body: "{not json",
    })
    await expectRejected(await handler(req))
  })

  it("exchanges the code and saves tokens with the right key", async () => {
    const res = await handler(post({ key: KEY }))

    expect(res.status).toBe(200)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe("https://api.trakt.tv/oauth/token")
    expect(JSON.parse(init.body)).toMatchObject({
      code: "abc123def456ghi789",
      grant_type: "authorization_code",
      redirect_uri: "https://example.test/callback/oauth",
    })
    expect(saveTokens).toHaveBeenCalledWith(TOKENS)
  })

  it("returns 400 for a missing code when authorised, without calling Trakt", async () => {
    const res = await handler(post({ key: KEY, body: {} }))
    expect(res.status).toBe(400)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(saveTokens).not.toHaveBeenCalled()
  })
})

describe("trakt-token logging", () => {
  it("never logs the code, the client id, the key or the body", async () => {
    await handler(post({ key: KEY }))
    await handler(post({ key: KEY, body: { secret: "body-contents-xyz" } }))
    await handler(post({ key: "wrong-key-value" }))

    const logged = [...logSpy.mock.calls, ...errorSpy.mock.calls]
      .flat()
      .map(v => (typeof v === "string" ? v : JSON.stringify(v)))
      .join("\n")
    expect(logged).not.toContain("abc123def4")
    expect(logged).not.toContain("client-id-")
    expect(logged).not.toContain("body-contents-xyz")
    expect(logged).not.toContain("wrong-key-value")
    expect(logged).not.toContain(KEY)
  })
})
