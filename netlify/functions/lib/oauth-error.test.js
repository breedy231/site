import { describe, expect, it } from "vitest"
import { oauthErrorCode, tokenFailureMessage } from "./oauth-error.js"

describe("oauthErrorCode", () => {
  it("returns a good code", () => {
    expect(oauthErrorCode('{"error":"invalid_grant"}')).toBe("invalid_grant")
    expect(
      oauthErrorCode(
        '{"error":"invalid_grant","error_description":"secret-text"}',
      ),
    ).toBe("invalid_grant")
  })

  it.each([
    ["HTML", "<html><body>Bad gateway</body></html>"],
    ["plain text", "invalid_grant"],
    ["an empty string", ""],
    ["null", "null"],
    ["an array", '[{"error":"invalid_grant"}]'],
    ["a number", "42"],
    ["no error field", '{"message":"nope"}'],
    ["an object error", '{"error":{"a":1}}'],
    ["a number error", '{"error":400}'],
    ["spaces", '{"error":"invalid grant"}'],
    ["capitals", '{"error":"Invalid_Grant"}'],
    ["an empty code", '{"error":""}'],
    ["41 characters", `{"error":"${"a".repeat(41)}"}`],
  ])("returns null for %s", (_name, text) => {
    expect(oauthErrorCode(text)).toBeNull()
  })

  it("accepts exactly 40 characters", () => {
    const code = "a".repeat(40)
    expect(oauthErrorCode(`{"error":"${code}"}`)).toBe(code)
  })

  it("never throws on non-string input", () => {
    expect(oauthErrorCode(undefined)).toBeNull()
    expect(oauthErrorCode(null)).toBeNull()
    expect(oauthErrorCode({})).toBeNull()
  })
})

describe("tokenFailureMessage", () => {
  it("adds the code when there is one", async () => {
    const res = new Response('{"error":"invalid_grant","x":"secret-text"}', {
      status: 400,
    })
    expect(await tokenFailureMessage("Failed", res)).toBe(
      "Failed (400): invalid_grant",
    )
  })

  it("gives the status alone for an HTML page", async () => {
    const res = new Response("<html>secret-text</html>", { status: 502 })
    expect(await tokenFailureMessage("Failed", res)).toBe("Failed (502)")
  })

  it("gives the status alone when the reply cannot be read", async () => {
    const res = {
      status: 500,
      text: () => Promise.reject(new Error("secret-text")),
    }
    expect(await tokenFailureMessage("Failed", res)).toBe("Failed (500)")
  })
})
