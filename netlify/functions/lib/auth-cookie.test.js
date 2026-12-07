import crypto from "node:crypto"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  clearAuthCookie,
  COOKIE_NAME,
  isAuthed,
  makeAuthCookie,
} from "./auth-cookie.js"

const DAY = 24 * 60 * 60 * 1000
const NOW = new Date("2026-12-06T12:00:00Z")

const reqWith = cookie =>
  new Request("https://x.test/", { headers: cookie ? { cookie } : undefined })

// "lang_auth=<token>; HttpOnly; ..." -> "<token>"
const tokenOf = setCookie =>
  setCookie.split(";")[0].slice(COOKIE_NAME.length + 1)
const sign = (value, secret) =>
  crypto.createHmac("sha256", secret).update(value).digest("hex")

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
  vi.stubEnv("SITE_AUTH_SECRET", "test-secret")
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

describe("makeAuthCookie / clearAuthCookie", () => {
  it("has the expected attributes", () => {
    const c = makeAuthCookie()
    expect(c.startsWith("lang_auth=")).toBe(true)
    expect(c).toContain("HttpOnly; Secure; SameSite=Strict; Path=/")
    expect(c).toContain("Max-Age=2592000")
  })
  it("clear expires the cookie", () => {
    const c = clearAuthCookie()
    expect(c.startsWith("lang_auth=;")).toBe(true)
    expect(c).toContain("Max-Age=0")
  })
  it("throws without a secret", () => {
    vi.stubEnv("SITE_AUTH_SECRET", "")
    expect(() => makeAuthCookie()).toThrow()
  })
})

describe("isAuthed", () => {
  it("verifies a fresh cookie", () => {
    const token = tokenOf(makeAuthCookie())
    expect(isAuthed(reqWith(`lang_auth=${token}`))).toBe(true)
  })

  it("stops verifying once the clock passes the expiry", () => {
    const token = tokenOf(makeAuthCookie())
    vi.setSystemTime(new Date(NOW.getTime() + 30 * DAY - 1000))
    expect(isAuthed(reqWith(`lang_auth=${token}`))).toBe(true)
    vi.setSystemTime(new Date(NOW.getTime() + 30 * DAY + 1000))
    expect(isAuthed(reqWith(`lang_auth=${token}`))).toBe(false)
  })

  it("rejects a tampered expiry", () => {
    const [expiry, mac] = tokenOf(makeAuthCookie()).split(".")
    const later = String(Number(expiry) + DAY)
    expect(isAuthed(reqWith(`lang_auth=${later}.${mac}`))).toBe(false)
  })

  it("rejects a tampered MAC", () => {
    const [expiry, mac] = tokenOf(makeAuthCookie()).split(".")
    const flipped = (mac[0] === "a" ? "b" : "a") + mac.slice(1)
    expect(isAuthed(reqWith(`lang_auth=${expiry}.${flipped}`))).toBe(false)
  })

  it("rejects a MAC of another length", () => {
    const [expiry, mac] = tokenOf(makeAuthCookie()).split(".")
    expect(isAuthed(reqWith(`lang_auth=${expiry}.${mac.slice(1)}`))).toBe(false)
    expect(isAuthed(reqWith(`lang_auth=${expiry}.${mac}00`))).toBe(false)
    expect(isAuthed(reqWith(`lang_auth=${expiry}.`))).toBe(false)
  })

  it("rejects a value with no dot", () => {
    expect(isAuthed(reqWith("lang_auth=12345"))).toBe(false)
  })

  it("rejects an empty value and a missing cookie", () => {
    expect(isAuthed(reqWith("lang_auth="))).toBe(false)
    expect(isAuthed(reqWith())).toBe(false)
  })

  it("rejects a cookie signed with a different secret", () => {
    const expiry = String(NOW.getTime() + DAY)
    const forged = `${expiry}.${sign(expiry, "other-secret")}`
    expect(isAuthed(reqWith(`lang_auth=${forged}`))).toBe(false)
    const good = `${expiry}.${sign(expiry, "test-secret")}`
    expect(isAuthed(reqWith(`lang_auth=${good}`))).toBe(true)
  })

  it("ignores other cookies around lang_auth", () => {
    const token = tokenOf(makeAuthCookie())
    expect(isAuthed(reqWith(`a=1; lang_auth=${token}; b=2; c=x=y`))).toBe(true)
    expect(isAuthed(reqWith(`lang_auth=${token}`))).toBe(true)
    expect(isAuthed(reqWith(`a=1; b=lang_auth=${token}`))).toBe(false)
  })

  it("is false, without throwing, when no secret is set", () => {
    const token = tokenOf(makeAuthCookie())
    vi.stubEnv("SITE_AUTH_SECRET", "")
    expect(isAuthed(reqWith(`lang_auth=${token}`))).toBe(false)
  })
})
