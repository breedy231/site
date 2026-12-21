import { describe, expect, it } from "vitest"
import { buildLink, queryName } from "./links.js"

// Templates copied from `links:` in src/content/games/*.yaml.
const ELDEN_MAP =
  "https://mapgenie.io/elden-ring/maps/the-lands-between?search={q}"
const ELDEN_WIKI = "https://eldenring.wiki.fextralife.com/{q+}"
const METROID_WIKI = "https://metroid.fandom.com/wiki/{q}"

describe("queryName", () => {
  it("leaves a plain name unchanged", () => {
    expect(queryName("Second Glintstone Key")).toBe("Second Glintstone Key")
  })

  it("cuts at each separator", () => {
    expect(queryName("Memory Stone — Oridys's Rise")).toBe("Memory Stone")
    expect(queryName("Glintstone Key (crab)")).toBe("Glintstone Key")
    expect(queryName("Academy Scroll → Sellen")).toBe("Academy Scroll")
    expect(queryName("Meteorite Staff + Rock Sling")).toBe("Meteorite Staff")
  })

  it("cuts at the earliest separator when several are present", () => {
    expect(queryName("Dectus Medallion (left) — Fort Haight")).toBe(
      "Dectus Medallion",
    )
    expect(queryName("Magma Wyrm — Gael Tunnel (Moonveil)")).toBe("Magma Wyrm")
    expect(queryName("A + B → C — D (e)")).toBe("A")
  })

  it("trims surrounding whitespace", () => {
    expect(queryName("  Comet  ")).toBe("Comet")
    expect(queryName("  Comet (spell) — Academy")).toBe("Comet")
  })

  it("does not cut when a separator is at index 0", () => {
    expect(queryName(" (odd) name")).toBe("(odd) name")
    expect(queryName(" — Lead")).toBe("— Lead")
  })

  it("returns an empty string for a missing or non-string name", () => {
    expect(queryName(undefined)).toBe("")
    expect(queryName(null)).toBe("")
    expect(queryName(42)).toBe("")
  })
})

describe("buildLink", () => {
  it("returns null for a missing or empty template", () => {
    expect(buildLink(null, "Comet")).toBeNull()
    expect(buildLink(undefined, "Comet")).toBeNull()
    expect(buildLink("", "Comet")).toBeNull()
  })

  it("percent-encodes {q}", () => {
    expect(buildLink("x/{q}", "Rock Sling")).toBe("x/Rock%20Sling")
    expect(buildLink("x/{q}", "Tom & Jerry")).toBe("x/Tom%20%26%20Jerry")
    expect(buildLink("x/{q}", "Oridys's Rise")).toBe("x/Oridys's%20Rise")
    expect(buildLink("x/{q}", "Café")).toBe("x/Caf%C3%A9")
  })

  it("joins words with + for {q+}", () => {
    expect(buildLink("x/{q+}", "Rock Sling")).toBe("x/Rock+Sling")
    expect(buildLink("x/{q+}", "A   B")).toBe("x/A+B")
    expect(buildLink("x/{q+}", "Tom & Jerry")).toBe("x/Tom+%26+Jerry")
    expect(buildLink("x/{q+}", "Café Au Lait")).toBe("x/Caf%C3%A9+Au+Lait")
  })

  it("keeps a literal + in the name as + for {q+}", () => {
    expect(buildLink("x/{q+}", "C+C Music")).toBe("x/C+C+Music")
  })

  it("returns a template with no placeholder unchanged", () => {
    expect(buildLink("https://example.com/static", "Comet")).toBe(
      "https://example.com/static",
    )
  })

  it("trims the name before building the link", () => {
    expect(buildLink("x/{q}", "Comet (spell) — Academy")).toBe("x/Comet")
  })

  it("builds the Elden Ring map and wiki links", () => {
    const name = "Memory Stone — Oridys's Rise"
    expect(buildLink(ELDEN_MAP, name)).toBe(
      "https://mapgenie.io/elden-ring/maps/the-lands-between?search=Memory%20Stone",
    )
    expect(buildLink(ELDEN_WIKI, "Second Glintstone Key → Thops")).toBe(
      "https://eldenring.wiki.fextralife.com/Second+Glintstone+Key",
    )
  })

  it("builds the Metroid Prime wiki link", () => {
    expect(buildLink(METROID_WIKI, "Varia Suit")).toBe(
      "https://metroid.fandom.com/wiki/Varia%20Suit",
    )
  })

  it("replaces every occurrence of a repeated placeholder", () => {
    expect(buildLink("a/{q}/b/{q}", "Rock Sling")).toBe(
      "a/Rock%20Sling/b/Rock%20Sling",
    )
    expect(buildLink("a/{q+}/b/{q+}", "Rock Sling")).toBe(
      "a/Rock+Sling/b/Rock+Sling",
    )
    expect(buildLink("a/{q}/b/{q+}/c/{q}", "Rock Sling")).toBe(
      "a/Rock%20Sling/b/Rock+Sling/c/Rock%20Sling",
    )
  })

  it("builds from an empty query when the name is missing", () => {
    expect(buildLink("x/{q}", undefined)).toBe("x/")
    expect(buildLink("x/{q+}", null)).toBe("x/")
    expect(buildLink("x/{q}", "")).toBe("x/")
  })
})
