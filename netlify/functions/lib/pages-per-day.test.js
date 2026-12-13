import { readFileSync } from "node:fs"
import { afterEach, describe, expect, it } from "vitest"

// The mini-app is plain HTML served as-is, so the date helpers are pulled
// out of the page between `// ppd:begin` and `// ppd:end` markers.
const html = readFileSync(
  new URL("../../../public/pages-per-day/index.html", import.meta.url),
  "utf8",
)

function load() {
  const start = html.indexOf("// ppd:begin")
  const end = html.indexOf("// ppd:end")
  expect(start).toBeGreaterThan(-1)
  expect(end).toBeGreaterThan(start)
  const code = html.slice(start, end)
  return new Function(`${code}; return { ymdLocal, daysLeftUntil }`)()
}

const originalTZ = process.env.TZ
afterEach(() => {
  if (originalTZ === undefined) delete process.env.TZ
  else process.env.TZ = originalTZ
})

describe("ymdLocal", () => {
  it("uses the local date east of UTC", () => {
    process.env.TZ = "Asia/Tokyo"
    const { ymdLocal } = load()
    // 00:30 and 08:00 in Tokyo are still the 11th in UTC (toISOString's date).
    expect(ymdLocal(new Date(2026, 11, 12, 0, 30))).toBe("2026-12-12")
    expect(ymdLocal(new Date(2026, 11, 12, 8, 0))).toBe("2026-12-12")
    expect(ymdLocal(new Date(2026, 11, 12, 10, 0))).toBe("2026-12-12")
  })

  it("uses the local date late in the evening west of UTC", () => {
    process.env.TZ = "America/Chicago"
    const { ymdLocal } = load()
    expect(ymdLocal(new Date(2026, 11, 12, 23, 30))).toBe("2026-12-12")
  })

  it("zero pads month and day", () => {
    process.env.TZ = "America/Chicago"
    const { ymdLocal } = load()
    expect(ymdLocal(new Date(2026, 0, 5, 8, 0))).toBe("2026-01-05")
  })
})

describe("daysLeftUntil", () => {
  it("counts 7 days across the fall clock change", () => {
    process.env.TZ = "America/Chicago"
    const { daysLeftUntil } = load()
    expect(daysLeftUntil(new Date(2026, 9, 30, 10, 0), "2026-11-06")).toBe(7)
  })

  it("counts 7 days across the spring clock change", () => {
    process.env.TZ = "America/Chicago"
    const { daysLeftUntil } = load()
    expect(daysLeftUntil(new Date(2026, 2, 4, 10, 0), "2026-03-11")).toBe(7)
  })

  it("counts tomorrow as 1, today as 0, yesterday as -1", () => {
    process.env.TZ = "America/Chicago"
    const { daysLeftUntil } = load()
    const now = new Date(2026, 11, 12, 23, 30)
    expect(daysLeftUntil(now, "2026-12-13")).toBe(1)
    expect(daysLeftUntil(now, "2026-12-12")).toBe(0)
    expect(daysLeftUntil(now, "2026-12-11")).toBe(-1)
  })

  it("ignores the time of day", () => {
    process.env.TZ = "America/Chicago"
    const { daysLeftUntil } = load()
    expect(daysLeftUntil(new Date(2026, 11, 12, 0, 0), "2026-12-14")).toBe(2)
    expect(daysLeftUntil(new Date(2026, 11, 12, 23, 59), "2026-12-14")).toBe(2)
  })

  it("works across a year end", () => {
    process.env.TZ = "Asia/Tokyo"
    const { daysLeftUntil } = load()
    expect(daysLeftUntil(new Date(2026, 11, 30, 9, 0), "2027-01-02")).toBe(3)
  })
})
