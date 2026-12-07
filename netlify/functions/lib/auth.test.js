import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const handler = (await import("../auth.js")).default

const URL = "https://x.test/.netlify/functions/auth"

function post(body, { raw } = {}) {
  return handler(
    new Request(URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: raw !== undefined ? raw : JSON.stringify(body),
    }),
  )
}

function get(cookie) {
  return handler(new Request(URL, { headers: cookie ? { cookie } : undefined }))
}

beforeEach(() => {
  vi.stubEnv("SITE_PASSWORD", "hunter2")
  vi.stubEnv("SITE_AUTH_SECRET", "test-secret")
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.useRealTimers()
})

describe("GET", () => {
  it("is not authed without a cookie", async () => {
    const res = await get()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ authed: false })
  })

  it("is authed with the cookie from a successful POST", async () => {
    const login = await post({ password: "hunter2" })
    const cookie = login.headers.get("Set-Cookie").split(";")[0]
    const res = await get(cookie)
    expect(await res.json()).toEqual({ authed: true })
  })

  it("is { authed: false } when no secret is set", async () => {
    const login = await post({ password: "hunter2" })
    const cookie = login.headers.get("Set-Cookie").split(";")[0]
    vi.stubEnv("SITE_AUTH_SECRET", "")
    const res = await get(cookie)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ authed: false })
  })
})

describe("POST", () => {
  it("sets the auth cookie on the right password", async () => {
    const res = await post({ password: "hunter2" })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ authed: true })
    const cookie = res.headers.get("Set-Cookie")
    expect(cookie).toMatch(/^lang_auth=/)
    for (const attr of [
      "HttpOnly",
      "Secure",
      "SameSite=Strict",
      "Path=/",
      "Max-Age=2592000",
    ]) {
      expect(cookie).toContain(attr)
    }
  })

  it.each([
    ["wrong password", { password: "nope" }],
    ["shorter password", { password: "h" }],
    ["longer password", { password: "hunter2hunter2" }],
    ["empty password", { password: "" }],
    ["number", { password: 1234 }],
    ["object", { password: { a: 1 } }],
    ["null", { password: null }],
    ["missing field", {}],
  ])("rejects %s with 401 and no cookie", async (_name, body) => {
    const res = await post(body)
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ error: "Incorrect password" })
    expect(res.headers.get("Set-Cookie")).toBeNull()
  })

  it("answers 400 for invalid JSON", async () => {
    const res = await post(undefined, { raw: "{not json" })
    expect(res.status).toBe(400)
    expect(res.headers.get("Set-Cookie")).toBeNull()
  })

  it("answers 500 JSON when SITE_PASSWORD is missing", async () => {
    vi.stubEnv("SITE_PASSWORD", "")
    const res = await post({ password: "" })
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: "Server not configured" })
    expect(res.headers.get("Set-Cookie")).toBeNull()
  })

  it("answers 500 JSON when SITE_AUTH_SECRET is missing, even for the right password", async () => {
    vi.stubEnv("SITE_AUTH_SECRET", "")
    const res = await post({ password: "hunter2" })
    expect(res.status).toBe(500)
    expect(res.headers.get("Content-Type")).toBe("application/json")
    expect(await res.json()).toEqual({ error: "Server not configured" })
    expect(res.headers.get("Set-Cookie")).toBeNull()
  })

  it("checks configuration before the password", async () => {
    vi.stubEnv("SITE_AUTH_SECRET", "")
    const res = await post({ password: "wrong" })
    expect(res.status).toBe(500)
  })
})

describe("other methods", () => {
  it("answers 405 for PUT", async () => {
    const res = await handler(new Request(URL, { method: "PUT" }))
    expect(res.status).toBe(405)
  })
})
