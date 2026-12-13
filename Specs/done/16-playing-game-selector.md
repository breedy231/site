# 16: Pure selector for the "Playing" card (no page change)

## Goal

Split out of `draft-now-playing-game-card.md`: the part that needs no owner
answer. Add a pure function that, given the games and their progress records,
picks the game that changed most recently within 30 days. Nothing calls it
yet, so a visitor sees no change. The draft then only has to wire it up.

Surface: pure helper in `src/components/games/selectors.js` (existing exports:
`steamNamesFor`, `steamUnlockAt`, `isItemDone`, `countDone`, `pickNextUp`,
`flattenItems`, `pickWaypoints`). Prove it offline with vitest in the existing
`src/components/games/selectors.test.js` (node environment, no DOM).

## Scope

In:

- `selectors.js`: `export const PLAYING_WINDOW_DAYS = 30` and
  `pickPlayingGame(games, progressBySlug, now)`.
  - `games`: array of `{ slug, title, regions, route? }` (the shape of the
    `games` content collection data: `regions[].items[]`, optional `route`
    id list).
  - `progressBySlug`: object `slug -> record`, where a record may have
    `updatedAt` (ISO string), `done`, `pin`, `custom`. A missing or `null`
    record counts as "never changed".
  - `now`: a `Date` (or ms number), passed in; never call `Date.now()`.
  - Returns `{ slug, name, nextUp, done, total, complete }` or `null`.
    `name` is the game's `title`. `nextUp` is `pickNextUp(items, record,
null, game.route ?? [])` where `items = flattenItems(game.regions,
record.custom ?? {})` (Steam overlay is not used here: pass `null` for
    achievements). `done` is `countDone(items, record, null)`, `total` is
    `items.length`, `complete` is `total > 0 && nextUp === null`.
  - A game qualifies when `updatedAt` parses to a valid time that is not in
    the future by more than 5 minutes and is at most 30 x 24 h before `now`
    (exactly 30 days counts). A future time beyond 5 minutes, an unparseable
    string, a missing value, or a non-string does not qualify. Among
    qualifying games the latest `updatedAt` wins; a tie goes to the game
    earlier in the `games` array.
- Tests in `selectors.test.js`: every row below, built from small inline
  fixtures like the ones already in that file.

Out:

- `game-progress.js` (stamping `updatedAt` is the draft's question 1), `now.astro`,
  `NowPage.jsx`, any fetch, any markup. Do not edit the draft file (the
  caller of this spec handles it).

## Behaviour

| input                                                             | wanted                                                          |
| ----------------------------------------------------------------- | --------------------------------------------------------------- |
| `games` empty, or `progressBySlug` empty                          | `null`                                                          |
| one game, `updatedAt` 2 days before `now`                         | that game: `name`, `nextUp`, `done`, `total`, `complete: false` |
| two games, 2 and 5 days ago                                       | the 2-days one                                                  |
| the most recent is 31 days ago                                    | `null`                                                          |
| exactly 30 days ago                                               | that game                                                       |
| record with no `updatedAt`, or `"not a date"`, or a number        | not picked; another game with a valid date still can be         |
| `updatedAt` 1 minute after `now`                                  | picked (clock skew allowance)                                   |
| `updatedAt` 1 day after `now`                                     | not picked                                                      |
| two games with the same `updatedAt`                               | the first in the array                                          |
| every item done, including a custom item added through the record | `complete: true`, `nextUp: null`, `done === total`              |
| game with no items                                                | `complete: false`, `total: 0`                                   |
| pin set to an undone item, route also set                         | `nextUp` is the pinned item (same rule as `pickNextUp`)         |
| `progressBySlug` has a slug that is not in `games`                | ignored                                                         |

## Done when

- `npm run build` and `npm test` pass; `npx prettier --check` passes on the
  files you touched.
- Nothing imports the new function yet (the draft does that).
