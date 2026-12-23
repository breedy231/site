import { describe, expect, it } from "vitest"
import { isRealDate } from "./real-date.js"

describe("isRealDate", () => {
  it.each(["2026-11-09", "2028-02-29", "2026-12-31", "2026-01-01"])(
    "accepts %s",
    value => expect(isRealDate(value)).toBe(true),
  )

  it.each([
    "garbage",
    "",
    "2026-02-31",
    "2027-02-29",
    "2026-13-01",
    "2026-00-10",
    "2026-04-31",
    "2026-1-5",
    "2026-11-09T00:00:00",
    " 2026-11-09",
    "0050-01-01",
    5,
    null,
    undefined,
    {},
    ["2026-11-09"],
  ])("refuses %j", value => expect(isRealDate(value)).toBe(false))
})
