import { describe, it, expect } from "vitest"
import { topTracksHeading } from "./listeningHeading"

const FRESH = "Top Tracks This Week"
const now = new Date("2026-12-28T12:00:00Z")

describe("topTracksHeading", () => {
  it("says this week for data pushed today", () => {
    expect(topTracksHeading("2026-12-28T11:00:00Z", now)).toBe(FRESH)
  })

  it("says this week at exactly 8 days old", () => {
    expect(topTracksHeading("2026-12-20T12:00:00Z", now)).toBe(FRESH)
  })

  it("names the date at 9 days old", () => {
    expect(topTracksHeading("2026-12-19T12:00:00Z", now)).toBe(
      "Top Tracks (week to Dec 19)",
    )
  })

  it("names the date for very old data", () => {
    expect(topTracksHeading("2026-12-03T12:00:00Z", now)).toBe(
      "Top Tracks (week to Dec 3)",
    )
  })

  it("says this week when updatedAt is missing", () => {
    expect(topTracksHeading(null, now)).toBe(FRESH)
    expect(topTracksHeading(undefined, now)).toBe(FRESH)
  })

  it("says this week when updatedAt is not a date", () => {
    expect(topTracksHeading("garbage", now)).toBe(FRESH)
    expect(topTracksHeading("", now)).toBe(FRESH)
  })

  it("says this week when updatedAt is in the future", () => {
    expect(topTracksHeading("2026-12-30T12:00:00Z", now)).toBe(FRESH)
  })
})
