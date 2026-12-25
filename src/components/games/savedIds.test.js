import { readFileSync, readdirSync } from "node:fs"
import { describe, expect, it } from "vitest"

// Progress is saved by item id. If an id disappears from a game file, its
// saved tick, note and pin silently stop showing. saved-ids.json is the list
// of ids that have ever shipped; this test makes a change to it deliberate.

const dir = new URL("../../content/games/", import.meta.url)
const saved = JSON.parse(readFileSync(new URL("saved-ids.json", dir), "utf8"))

// Item ids sit at six spaces of indent (`      - id: x`); region ids at two.
const ITEM_ID = /^ {6}- id: (\S+)\s*$/gm

const idsInYaml = text => [...text.matchAll(ITEM_ID)].map(m => m[1])

const slugs = readdirSync(dir)
  .filter(f => f.endsWith(".yaml"))
  .map(f => f.replace(/\.yaml$/, ""))

describe("saved item ids", () => {
  it("lists every game file and nothing else", () => {
    expect(Object.keys(saved).sort()).toEqual([...slugs].sort())
  })

  for (const slug of slugs) {
    describe(slug, () => {
      const text = readFileSync(new URL(`${slug}.yaml`, dir), "utf8")
      const ids = idsInYaml(text)
      const listed = saved[slug] || []

      it("reads every item line in the file", () => {
        // An id the regex cannot read (comment, quotes) would otherwise be
        // skipped without a word.
        const lines = text.match(/^ {6}- id:/gm) || []
        expect(ids.length).toBeGreaterThan(0)
        expect(ids).toHaveLength(lines.length)
      })

      it("has no saved id missing from the game file", () => {
        const gone = listed.filter(id => !ids.includes(id))
        expect(
          gone.map(
            id =>
              `Item id ${id} is gone from ${slug}. Saved ticks and notes for it will not show. Put the id back, or remove it from saved-ids.json if that is intended.`,
          ),
        ).toEqual([])
      })

      it("has every game file id in saved-ids.json", () => {
        const added = ids.filter(id => !listed.includes(id))
        expect(added.map(id => `Add ${id} to saved-ids.json.`)).toEqual([])
      })
    })
  }
})
