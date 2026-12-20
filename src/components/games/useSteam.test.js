import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { formatPlaytimeLine, formatUnlockDate } from "./useSteam"

const NOW = new Date("2026-12-19T12:00:00Z")
const unixSecondsAgo = days => (NOW.getTime() - days * 86400000) / 1000

const weekdayOf = unix =>
  new Date(unix * 1000).toLocaleDateString(undefined, { weekday: "short" })
const monthDayOf = unix =>
  new Date(unix * 1000).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  })

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
})

afterEach(() => {
  vi.useRealTimers()
})

describe("formatUnlockDate", () => {
  it("returns null for 0, null and undefined", () => {
    expect(formatUnlockDate(0)).toBeNull()
    expect(formatUnlockDate(null)).toBeNull()
    expect(formatUnlockDate(undefined)).toBeNull()
  })

  it("formats a real timestamp with the year", () => {
    // Mid-year, mid-day UTC: same calendar year in every timezone.
    const unix = Date.UTC(2025, 5, 15, 12) / 1000
    const out = formatUnlockDate(unix)
    expect(typeof out).toBe("string")
    expect(out).toContain("2025")
    expect(out).not.toMatch(/Invalid|NaN/)
  })

  it("matches the documented locale call", () => {
    const unix = Date.UTC(2025, 5, 15, 12) / 1000
    expect(formatUnlockDate(unix)).toBe(
      new Date(unix * 1000).toLocaleDateString(undefined, {
        year: "numeric",
        month: "short",
        day: "numeric",
      }),
    )
  })
})

describe("formatPlaytimeLine", () => {
  it("returns null when nothing is known", () => {
    expect(formatPlaytimeLine({})).toBeNull()
    expect(
      formatPlaytimeLine({ playtime2w: null, lastPlayed: null }),
    ).toBeNull()
  })

  it("shows recent playtime in hours with one decimal", () => {
    const line = formatPlaytimeLine({ playtime2w: 192 })
    expect(line).toContain("3.2h this week")
    expect(line).not.toContain("last played")
  })

  it("omits the playtime half for 0 or null", () => {
    const lastPlayed = unixSecondsAgo(2)
    for (const playtime2w of [0, null]) {
      const line = formatPlaytimeLine({ playtime2w, lastPlayed })
      expect(line).not.toContain("this week")
      expect(line).toContain("last played")
    }
  })

  it("uses a short weekday when played within the last week", () => {
    const lastPlayed = unixSecondsAgo(2)
    const line = formatPlaytimeLine({ lastPlayed })
    expect(line).toBe(`last played ${weekdayOf(lastPlayed)}`)
  })

  it("uses month and day when played a week or more ago", () => {
    const lastPlayed = unixSecondsAgo(30)
    const line = formatPlaytimeLine({ lastPlayed })
    expect(line).toBe(`last played ${monthDayOf(lastPlayed)}`)
    expect(monthDayOf(lastPlayed)).not.toBe(weekdayOf(lastPlayed))
    expect(line).not.toMatch(/Invalid|NaN/)
  })

  it("switches from weekday to date at exactly 7 days", () => {
    const justUnder = unixSecondsAgo(7) + 60
    const exactly = unixSecondsAgo(7)
    expect(formatPlaytimeLine({ lastPlayed: justUnder })).toBe(
      `last played ${weekdayOf(justUnder)}`,
    )
    expect(formatPlaytimeLine({ lastPlayed: exactly })).toBe(
      `last played ${monthDayOf(exactly)}`,
    )
  })

  it("joins both halves with a middle dot", () => {
    const lastPlayed = unixSecondsAgo(2)
    expect(formatPlaytimeLine({ playtime2w: 192, lastPlayed })).toBe(
      `3.2h this week · last played ${weekdayOf(lastPlayed)}`,
    )
  })
})
