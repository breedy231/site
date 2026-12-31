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
  vi.unstubAllEnvs()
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

  it("answers 503 Not configured to everything when TRACKER_KEY is not set", async () => {
    delete process.env.TRACKER_KEY
    for (const req of [post({ key: KEY }), post({ key: "" }), post()]) {
      const res = await handler(req)
      expect(res.status).toBe(503)
      expect(await res.json()).toEqual({ error: "Not configured" })
    }
    expect(fetchMock).not.toHaveBeenCalled()
    expect(saveTokens).not.toHaveBeenCalled()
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
    expect(init.headers["User-Agent"]).toBe("brendanreed-site/1.0")
    expect(JSON.parse(init.body)).toMatchObject({
      code: "abc123def456ghi789",
      grant_type: "authorization_code",
      redirect_uri: "https://example.test/callback/oauth",
    })
    expect(saveTokens).toHaveBeenCalledWith(TOKENS)
  })

  it("returns only { ok: true } in production, never the tokens", async () => {
    const res = await handler(post({ key: KEY }))
    const text = await res.text()
    expect(JSON.parse(text)).toEqual({ ok: true })
    expect(text).not.toContain("new-access")
    expect(text).not.toContain("new-refresh")
  })

  it("returns the tokens in local development only", async () => {
    vi.stubEnv("NODE_ENV", "development")
    const res = await handler(post({ key: KEY }))
    expect(await res.json()).toMatchObject({
      ok: true,
      access_token: "new-access",
      refresh_token: "new-refresh",
    })
  })

  it("returns 500 without tokens when saving fails", async () => {
    saveTokens.mockRejectedValue(new Error("blobs down"))
    const res = await handler(post({ key: KEY }))
    const text = await res.text()
    expect(res.status).toBe(500)
    expect(JSON.parse(text).error).toMatch(/not saved/i)
    expect(JSON.parse(text).error).toMatch(/re-authenticate/i)
    expect(text).not.toContain("new-access")
    expect(text).not.toContain("blobs down")
  })

  it("returns 502 and saves nothing when Trakt replies with non-JSON", async () => {
    fetchMock.mockResolvedValue(
      new Response("<html>Just a moment...</html>", {
        status: 403,
        headers: { "Content-Type": "text/html" },
      }),
    )
    const res = await handler(post({ key: KEY }))
    const body = await res.json()
    expect(res.status).toBe(502)
    expect(body.retry).toBe(true)
    expect(body.error).toMatch(/try again/i)
    expect(body.error).not.toContain("Just a moment")
    expect(saveTokens).not.toHaveBeenCalled()
  })

  it("returns 502 when Trakt replies 200 with non-JSON", async () => {
    fetchMock.mockResolvedValue(new Response("ok", { status: 200 }))
    const res = await handler(post({ key: KEY }))
    expect(res.status).toBe(502)
    expect(saveTokens).not.toHaveBeenCalled()
  })

  it("returns 502 with retry when Trakt's reply breaks off halfway", async () => {
    const reply = new Response("{}", { status: 200 })
    vi.spyOn(reply, "text").mockRejectedValue(new TypeError("terminated"))
    fetchMock.mockResolvedValue(reply)
    const res = await handler(post({ key: KEY }))
    const body = await res.json()
    expect(res.status).toBe(502)
    expect(body.retry).toBe(true)
    expect(body.error).not.toContain("terminated")
    expect(saveTokens).not.toHaveBeenCalled()
  })

  it("gives the Trakt request a time limit", async () => {
    await handler(post({ key: KEY }))
    const [, init] = fetchMock.mock.calls[0]
    expect(init.signal).toBeInstanceOf(AbortSignal)
  })

  it.each([
    ["a network error", new TypeError("fetch failed")],
    [
      "a timeout",
      new DOMException(
        "The operation was aborted due to timeout",
        "TimeoutError",
      ),
    ],
  ])(
    "answers 502 with retry and no raw text when Trakt cannot be reached (%s)",
    async (_name, failure) => {
      fetchMock.mockRejectedValue(failure)
      const res = await handler(post({ key: KEY }))
      const text = await res.text()
      expect(res.status).toBe(502)
      expect(JSON.parse(text)).toEqual({
        error: "Could not reach Trakt, so nothing was saved. Try again.",
        retry: true,
      })
      expect(text).not.toContain("fetch failed")
      expect(text).not.toContain("timeout")
      expect(saveTokens).not.toHaveBeenCalled()
      expect(errorSpy).toHaveBeenCalled()
    },
  )

  it("answers any other unexpected throw with the fixed 500 text", async () => {
    // A failure outside the fetch and the save branches: the reply object.
    const reply = new Response("{}", { status: 200 })
    Object.defineProperty(reply, "ok", {
      get() {
        throw new Error("secret internal detail")
      },
    })
    fetchMock.mockResolvedValue(reply)
    const res = await handler(post({ key: KEY }))
    const text = await res.text()
    expect(res.status).toBe(500)
    expect(JSON.parse(text)).toEqual({ error: "Token exchange failed" })
    expect(text).not.toContain("secret internal detail")
    expect(errorSpy).toHaveBeenCalled()
  })

  it("returns 502 and saves nothing when Trakt's JSON has no tokens", async () => {
    fetchMock.mockResolvedValue(
      new Response("{}", {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    )
    const res = await handler(post({ key: KEY }))
    expect(res.status).toBe(502)
    expect(saveTokens).not.toHaveBeenCalled()
  })

  it("answers a failed exchange with the status and the error code only", async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          error: "invalid_grant",
          error_description: "The provided authorization grant is invalid.",
        }),
        { status: 401, headers: { "Content-Type": "application/json" } },
      ),
    )
    const res = await handler(post({ key: KEY }))
    const text = await res.text()
    expect(res.status).toBe(500)
    expect(JSON.parse(text)).toEqual({
      error: "Failed to exchange token (401): invalid_grant",
    })
    expect(text).not.toContain("provided authorization grant")
    expect(saveTokens).not.toHaveBeenCalled()
    const logged = errorSpy.mock.calls.flat().join("\n")
    expect(logged).toContain("401")
    expect(logged).toContain("invalid_grant")
    expect(logged).not.toContain("provided authorization grant")
  })

  it("leaves out an error that is a sentence, from the answer and the log", async () => {
    const sentence = "Your account is locked, call 555-0100"
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({ error: sentence, error_description: "more words" }),
        { status: 403, headers: { "Content-Type": "application/json" } },
      ),
    )
    const res = await handler(post({ key: KEY }))
    const text = await res.text()
    expect(res.status).toBe(500)
    expect(JSON.parse(text)).toEqual({
      error: "Failed to exchange token (403)",
    })
    expect(text).not.toContain("locked")
    expect(text).not.toContain("more words")
    const logged = errorSpy.mock.calls
      .flat()
      .map(v => (typeof v === "string" ? v : JSON.stringify(v)))
      .join("\n")
    expect(logged).toContain("403")
    expect(logged).not.toContain("locked")
    expect(logged).not.toContain("555-0100")
    expect(logged).not.toContain("more words")
  })

  it("gives the status alone when a failed reply has no error field", async () => {
    fetchMock.mockResolvedValue(
      new Response("{}", {
        status: 429,
        headers: { "Content-Type": "application/json" },
      }),
    )
    const res = await handler(post({ key: KEY }))
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({
      error: "Failed to exchange token (429)",
    })
  })

  it("returns 400 for a missing code when authorised, without calling Trakt", async () => {
    const res = await handler(post({ key: KEY, body: {} }))
    expect(res.status).toBe(400)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(saveTokens).not.toHaveBeenCalled()
  })
})

describe("trakt-token bad request bodies", () => {
  function rawPost(text) {
    return new Request("https://example.test/api/trakt-token", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Tracker-Key": KEY },
      body: text,
    })
  }

  function expectNothingSent() {
    expect(fetchMock).not.toHaveBeenCalled()
    expect(saveTokens).not.toHaveBeenCalled()
  }

  it("answers 400 Bad request for invalid JSON, without the parser's message", async () => {
    const res = await handler(rawPost("{not json"))
    const text = await res.text()
    expect(res.status).toBe(400)
    expect(JSON.parse(text)).toEqual({ message: "Bad request" })
    expect(text).not.toContain("JSON")
    expect(text).not.toContain("Unexpected")
    expectNothingSent()
  })

  it("answers 400 Bad request for an empty body", async () => {
    const res = await handler(rawPost(""))
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ message: "Bad request" })
    expectNothingSent()
  })

  it.each([
    ["null", null],
    ["an array", []],
    ["a string", "abc123"],
    ["a number", 7],
  ])("answers 400 Bad request when the body is %s", async (_name, body) => {
    const res = await handler(post({ key: KEY, body }))
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ message: "Bad request" })
    expectNothingSent()
  })

  it.each([
    ["a number", { code: 123 }],
    ["an object", { code: {} }],
    ["an empty string", { code: "" }],
    ["a 600-character string", { code: "a".repeat(600) }],
  ])(
    "answers 400 Missing authorization code when code is %s",
    async (_n, body) => {
      const res = await handler(post({ key: KEY, body }))
      expect(res.status).toBe(400)
      expect(await res.json()).toEqual({
        message: "Missing authorization code",
      })
      expectNothingSent()
    },
  )

  it("still accepts a code of exactly 512 characters", async () => {
    const res = await handler(
      post({ key: KEY, body: { code: "a".repeat(512) } }),
    )
    expect(res.status).toBe(200)
    expect(fetchMock).toHaveBeenCalledTimes(1)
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
