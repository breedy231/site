# Draft: "Playing" card on /now from the game tracker (issue #260)

## NEEDS ANSWER before this can become a numbered spec

Checked against main on 2026-12-10. The decided rule ("the game whose
progress changed most recently, within 30 days") has no data behind it:

1. Progress has no last-changed time. `netlify/functions/game-progress.js`
   `sanitize()` keeps only `stats`, `done`, `notes`, `pin`, `custom`,
   `closed`, and `GET ?game=<slug>` returns exactly that (or `{}`). Blobs
   `get` does not return a modified time either. Picking "latest change" needs
   a change to `game-progress.js`, which this draft listed as out of scope.
   Question: may the spec add it? Proposed: on every PUT/POST,
   `handleWrite` stores `updatedAt: new Date().toISOString()` (server clock;
   the client cannot set it), `GET` returns it, and records without it are
   treated as "never changed" (no card until the next save). It needs a new
   `lib/game-progress.test.js` (the function has no tests today) and is
   cheap. Say yes/no.
2. `/now` has no game data. `src/pages/now.astro` renders `<NowPage
client:load />` with no props and `NowPage.jsx` mentions no games. The
   game definitions (names, regions/items, route) are YAML in
   `src/content/games`, available only at build time. The spec must also edit
   `now.astro` (read the `games` collection, pass a compact prop) as the
   original card did (issue #260 says the old version is in commit c29db8c on
   `feat/game-tracker`, removed by "Drop the Playing card from /now"). Say
   whether editing `now.astro` is in scope. Proposed: yes.
3. Issue #260 records that Brendan pulled this card from PR #305 because he
   did not want game activity on `/now`. Decided 2026-12-10 that he wants it,
   so this should be fine; just confirm that is still true.

## Already split out

The pure selector is now ready spec 16 (`16-playing-game-selector.md`):
`pickPlayingGame(games, progressBySlug, now)` in `selectors.js`, with tests,
reading `updatedAt` from each progress record. When this draft becomes a
spec, drop the selector bullet below and only wire it up.

## Goal

Source: GitHub issue #260. `/now` shows Reading, Watching and Listening;
games are missing. Show a "Playing" card for the game whose progress changed
most recently, if that was within the last 30 days. No game changed in 30
days: no card.

Surface: React island on /now (`src/components/NowPage.jsx`), `now.astro`, a
pure selector in `src/components/games/selectors.js` (existing exports:
`countDone`, `pickNextUp`, `flattenItems`), and, if question 1 is a yes,
`netlify/functions/game-progress.js`.

## Scope (once answered)

In:

- `game-progress.js`: stamp and return `updatedAt` (per question 1).
- `selectors.js`: pure `pickPlayingGame(games, progressBySlug, now)` returning
  `{ slug, name, nextUp, done, total, complete }` for the most recently
  changed game within 30 days, else `null`. Reuse `pickNextUp` (pinned item,
  else first undone route id, else first undone item). `now` is passed in.
- `now.astro` passes the compact game list; `NowPage.jsx` fetches
  `/api/game-progress?game=<slug>` per game on mount (public read) and shows
  the card, linking to `/games/<slug>`. Match the existing `/now` cards,
  light and dark, phone width. Any fetch error: no card.

Out: Steam calls, tracker pages, `netlify.toml`, the game YAML files.

## Behaviour

| state                               | wanted                                                   |
| ----------------------------------- | -------------------------------------------------------- |
| no game changed in the last 30 days | no card                                                  |
| one game changed 2 days ago         | card: name, next-up item, done of total, link            |
| two games changed 2 and 5 days ago  | the one from 2 days ago                                  |
| most recent change 31 days ago      | no card                                                  |
| record without `updatedAt`          | treated as never changed                                 |
| progress fetch fails                | no card                                                  |
| all items done in the chosen game   | card says the game is complete instead of a next-up item |

## Done when

- Selector tests (`src/components/games/selectors.test.js`, node environment)
  cover every row; `game-progress` tests cover the stamp.
- `npm run build` and `npm test` pass; `npx prettier --check` passes on the
  files you touched. No new client JS on static pages.
- Commit message lists the daytime check: open /now on a phone in both
  themes.
- Move this file to `Specs/done/` (renamed to its number).
