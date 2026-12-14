# 17: "Playing" card on /now from the game tracker (issue #260)

## Goal

Source: GitHub issue #260. `/now` shows Reading, Watching and Listening;
games are missing. Show a "Playing" card for the game whose tracker progress
changed most recently, if that was within the last 30 days. No game changed
in 30 days: no card.

Decided by Brendan (2026-12-13): the spec may stamp a last-changed time in
`game-progress.js`, may edit `now.astro`, and he does want game activity on
`/now` (this reverses the note in issue #260 about pulling it from PR #305).

Surfaces: Netlify function `netlify/functions/game-progress.js`, Astro page
`src/pages/now.astro`, React island `src/components/NowPage.jsx`. The pure
selector already exists: `pickPlayingGame(games, progressBySlug, now)` in
`src/components/games/selectors.js` (spec 16). Do not change its behaviour.

## Scope

In:

1. `game-progress.js`: in `handleWrite`, store
   `{ ...sanitize(body), updatedAt: new Date().toISOString() }`. The server
   clock sets it; `sanitize` keeps dropping any `updatedAt` the client sends.
   `GET` already returns the stored record, so `updatedAt` comes back with no
   other change. Records saved before this have no `updatedAt`; the selector
   already treats them as never changed (no card until the next save).
   Checked 2026-12-13: `src/components/games/useProgress.js` writes only
   after an edit (`update`, `dirtyRef`) or once when the write key is entered
   (`setKey`). Both count as a change; that is fine. Do not edit
   `useProgress.js`.
2. `now.astro`: read the `games` collection (`getCollection("games")` from
   `astro:content`, schema in `src/content.config.ts`) and pass a compact
   prop to `<NowPage client:load games={...} />`: per game only `slug`,
   `title`, `regions` (with their `items`) and `route`. Nothing else
   (no notes, links, Steam data).
3. `NowPage.jsx`: accept `games` (default `[]`, add PropTypes like the rest of
   the file). On mount, fetch `game-progress?game=<slug>` for each game with
   the file's existing `getApiUrl` pattern (dev `/api/game-progress`, prod
   `/.netlify/functions/game-progress`), in parallel. When all settle, call
   `pickPlayingGame(games, progressBySlug, new Date())`. A failed or non-OK
   fetch counts as a missing record for that game. If the result is `null`,
   render nothing for games (no empty box, no heading).
   The card: heading "Playing", the game name linking to `/games/<slug>/`
   (check the real tracker route under `src/pages/games/` and use it),
   "Next: <nextUp.name>" or "Complete" when `complete` is true, and
   "<done> of <total> done". Match the existing cards' markup and classes
   (`rounded border border-gray-300 p-4 dark:border-gray-600`, `h2.mb-4
text-xl`), light and dark, and fit the existing grid at phone width.
   No Steam calls.

Out: `selectors.js` behaviour, Steam (`steam.js`, `useSteam`), the tracker
pages, `netlify.toml`, the game YAML files, the other `/now` cards.

## Behaviour

| state                                          | wanted                                          |
| ---------------------------------------------- | ----------------------------------------------- |
| any PUT/POST that passes auth                  | stored record has `updatedAt`, a valid ISO time |
| client sends its own `updatedAt`               | ignored; server time stored                     |
| write refused (401, 413, 400, 503)             | nothing stored (unchanged)                      |
| GET of a record with `updatedAt`               | returned as stored                              |
| no game changed in the last 30 days            | no games card                                   |
| one game changed 2 days ago                    | card: name (link), next-up item, done of total  |
| two games changed 2 and 5 days ago             | the one from 2 days ago                         |
| record without `updatedAt` (saved before this) | treated as never changed                        |
| one game's progress fetch fails                | other games still considered; all fail: no card |
| all items done in the chosen game              | card says "Complete" instead of a next-up item  |
| `games` prop empty                             | no fetches, no card                             |

## Done when

- `netlify/functions/lib/game-progress.test.js` (existing, mocked Blobs
  store) covers the first four rows; use `vi.setSystemTime` for the stamp.
- The card's choice logic stays in `pickPlayingGame`; do not duplicate it in
  `NowPage.jsx`.
- `npm run build` and `npm test` pass; `npx prettier --check` passes on the
  files you touched. No new client JS on static pages (the card lives inside
  the existing `/now` island).
- Commit message lists the daytime check: save a tick in a game tracker,
  then open `/now` on a phone in both themes.
- Move this file to `Specs/done/`.
