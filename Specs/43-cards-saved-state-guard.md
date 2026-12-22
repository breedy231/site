# 43: Card games page: survive a damaged saved leaderboard

## Goal

`/cards` (`src/components/CardGames.jsx`, `client:only` island) loads its saved
state from `localStorage["cards-tracker-v1"]` in `loadState()`. It checks that
`leaderboard` is an object but not what is inside it. Reading the code:

- A row that is `null` (or any non-object) makes the totals loop in
  `Leaderboard` throw on `row.a`, and the whole page goes blank. A saved
  `leaderboard` that is an array is accepted the same way.
- A row with text counts (`{ "a": "2", "b": 1, "played": 3 }`) makes
  `recordWin` build `"2" + 1 = "21"`, so the score grows wrongly and is saved
  that way.
- A saved player name that is not a string (an object) is rendered as a React
  child and crashes the page.

The saved state is the owner's own data (names and win counts), so it must
never be thrown away wholesale; keep every valid part and drop only what the
page cannot use. This is the same approach as spec 28 for custom decks.

Surface: React island `src/components/CardGames.jsx`; logic moved into a
tested `.js` module.

## Scope

In:

- Read `CardGames.jsx` (`DEFAULT_STATE`, `loadState`, `Leaderboard`,
  `recordWin`) first.
- Create `src/components/cardsState.js` exporting `DEFAULT_STATE` and
  `normalizeCardsState(parsed)`, a pure function taking the parsed JSON (any
  value) and returning `{ players: { a, b }, leaderboard }`:
  - `players.a` / `players.b`: the saved value when it is a non-blank string,
    else the default name from `DEFAULT_STATE`. Keep the string as saved
    (do not trim a name that has content).
  - `leaderboard`: starts as `{}`. Only when the saved value is a non-null,
    non-array object, keep each entry whose value is a non-null, non-array
    object, with `a`, `b` and `played` each a finite number `>= 0` (use
    `Math.floor`). Build the kept entry as exactly `{ a, b, played }`. Drop
    any entry failing that.
- `loadState()` in `CardGames.jsx` keeps its `try/catch` and storage read, and
  calls `normalizeCardsState(JSON.parse(stored))`. Import `DEFAULT_STATE` from
  the new module (remove the local copy). No other change.
- Tests in `src/components/cardsState.test.js`: `null`, `"x"`, `[]`, `42`
  give the defaults; good saved state round-trips unchanged; `players.a: {}`
  and `players.b: "  "` fall back to the defaults while a good other name is
  kept; a leaderboard array becomes `{}`; entries `null`, `"x"`, `[]`,
  `{ a: "2", b: 1, played: 3 }`, `{ a: -1, b: 0, played: 1 }`,
  `{ a: NaN, b: 0, played: 1 }` are dropped while `{ a: 2, b: 1, played: 3 }`
  next to them is kept; `{ a: 1.9, b: 0, played: 2 }` becomes `a: 1`. The
  damaged-input rows fail before the change (module missing).

Out: scoring UI, the game library data, the Scorekeeper, styling.

## Done when

- `npm run build` and `npm test` pass; `npx prettier --check` passes on the
  files you touched.
