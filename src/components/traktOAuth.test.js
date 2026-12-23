import { describe, expect, it } from "vitest"
import {
  EXCHANGE_FAILED,
  STATE_STORAGE,
  beginLogin,
  exchangeErrorMessage,
  exchangeSucceeded,
  readCallback,
} from "./traktOAuth"

function fakeStorage(initial = {}) {
  const data = new Map(Object.entries(initial))
  return {
    getItem: k => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: k => data.delete(k),
    data,
  }
}

const login = storage =>
  new URL(
    beginLogin(storage, {
      clientId: "client-123",
      redirectUri: "https://example.test/callback/oauth",
    }),
  )

describe("beginLogin", () => {
  it("stores a random state and puts it on the authorize URL", () => {
    const storage = fakeStorage()
    const url = login(storage)

    expect(url.origin + url.pathname).toBe("https://trakt.tv/oauth/authorize")
    expect(url.searchParams.get("response_type")).toBe("code")
    expect(url.searchParams.get("client_id")).toBe("client-123")
    expect(url.searchParams.get("redirect_uri")).toBe(
      "https://example.test/callback/oauth",
    )
    const state = url.searchParams.get("state")
    expect(state).toMatch(/^[0-9a-f]{32,}$/)
    expect(storage.getItem(STATE_STORAGE)).toBe(state)
  })

  it("makes a different state every time", () => {
    const seen = new Set()
    for (let i = 0; i < 20; i++) {
      seen.add(login(fakeStorage()).searchParams.get("state"))
    }
    expect(seen.size).toBe(20)
  })

  it("keeps nothing but the state in storage (no passphrase)", () => {
    const storage = fakeStorage()
    login(storage)
    expect([...storage.data.keys()]).toEqual([STATE_STORAGE])
  })
})

describe("readCallback", () => {
  it("accepts a code whose state matches the stored one", () => {
    const storage = fakeStorage()
    const state = login(storage).searchParams.get("state")
    expect(readCallback(`?code=abc&state=${state}`, storage)).toEqual({
      ok: true,
      code: "abc",
    })
  })

  it("refuses a mismatched state", () => {
    const storage = fakeStorage()
    login(storage)
    expect(readCallback("?code=abc&state=attacker", storage)).toEqual({
      ok: false,
      reason: "state",
    })
  })

  it("refuses when the URL has no state", () => {
    const storage = fakeStorage()
    login(storage)
    expect(readCallback("?code=abc", storage)).toEqual({
      ok: false,
      reason: "state",
    })
  })

  it("refuses when this browser never started a login", () => {
    const storage = fakeStorage()
    expect(readCallback("?code=abc&state=anything", storage).ok).toBe(false)
    expect(readCallback("?code=abc&state=", storage).ok).toBe(false)
    expect(readCallback("?code=abc", storage).ok).toBe(false)
    expect(readCallback("?code=abc&state=null", storage).ok).toBe(false)
  })

  it("refuses a second use of the same link", () => {
    const storage = fakeStorage()
    const state = login(storage).searchParams.get("state")
    expect(readCallback(`?code=abc&state=${state}`, storage).ok).toBe(true)
    expect(storage.getItem(STATE_STORAGE)).toBeNull()
    expect(readCallback(`?code=abc&state=${state}`, storage)).toEqual({
      ok: false,
      reason: "state",
    })
  })

  it("uses up the stored state on a failed attempt too", () => {
    const storage = fakeStorage()
    const state = login(storage).searchParams.get("state")
    readCallback("?code=abc&state=attacker", storage)
    expect(readCallback(`?code=abc&state=${state}`, storage).ok).toBe(false)
  })

  it("reports a missing code", () => {
    const storage = fakeStorage()
    const state = login(storage).searchParams.get("state")
    expect(readCallback(`?state=${state}`, storage)).toEqual({
      ok: false,
      reason: "no-code",
    })
  })

  it("treats broken storage as no login started", () => {
    const broken = {
      getItem: () => {
        throw new Error("blocked")
      },
      removeItem: () => {
        throw new Error("blocked")
      },
    }
    expect(readCallback("?code=abc&state=x", broken)).toEqual({
      ok: false,
      reason: "state",
    })
  })
})

describe("exchangeErrorMessage", () => {
  it("prefers error over message", () => {
    expect(exchangeErrorMessage({ error: "E", message: "M" })).toBe("E")
  })

  it("uses message when there is no error", () => {
    expect(
      exchangeErrorMessage({ message: "Missing authorization code" }),
    ).toBe("Missing authorization code")
  })

  it("skips empty or non-string values", () => {
    expect(exchangeErrorMessage({ error: "", message: "M" })).toBe("M")
    expect(exchangeErrorMessage({ error: 5, message: "M" })).toBe("M")
    expect(exchangeErrorMessage({ error: "", message: "" })).toBe(
      EXCHANGE_FAILED,
    )
  })

  it("gives the generic text for anything else", () => {
    expect(EXCHANGE_FAILED).toBe("Failed to exchange code for token")
    for (const data of [null, undefined, "oops", 42, {}, []]) {
      expect(exchangeErrorMessage(data)).toBe(EXCHANGE_FAILED)
    }
  })

  it("gives the generic text for a retry reply without a usable error", () => {
    expect(exchangeErrorMessage({ retry: true })).toBe(EXCHANGE_FAILED)
    expect(exchangeErrorMessage({ retry: true, error: "" })).toBe(
      EXCHANGE_FAILED,
    )
    expect(exchangeErrorMessage({ retry: true, error: "Trakt is slow" })).toBe(
      "Trakt is slow",
    )
  })
})

describe("exchangeSucceeded", () => {
  it("is true only for an object with ok: true", () => {
    expect(exchangeSucceeded({ ok: true })).toBe(true)
    expect(
      exchangeSucceeded({ ok: true, saved: false, access_token: "x" }),
    ).toBe(true)
  })

  it("is false for anything else", () => {
    for (const data of [
      null,
      undefined,
      "ok",
      42,
      [],
      {},
      { ok: false },
      { ok: "true" },
    ]) {
      expect(exchangeSucceeded(data)).toBe(false)
    }
  })
})
