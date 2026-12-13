# 15: Reading soundtrack function: tests for input checks and the build step

## Goal

`netlify/functions/reading-soundtrack.js` is key-gated, spends Anthropic and
Spotify calls, and has no handler tests (`soundtrack.test.js` covers only
`lib/soundtrack.js`). Pin its input checks and build flow. Tests only: no
change to `reading-soundtrack.js`.

Surface: Netlify function. Prove it offline with vitest. Mock
`../spotify.js` (`accessToken`, `store`, and a `Spotify` class whose
`buildTracklist` and `upsertPlaylist` are `vi.fn()`) and `../soundtrack.js`
(`bookInfo`, `pickAlbums`; keep the real `soundtrackKey` via
`vi.importActual`). Set `TRACKER_KEY` and `ANTHROPIC_API_KEY` in
`process.env` per test and restore them.

## Scope

In:

- New `netlify/functions/lib/reading-soundtrack.test.js`.
- A row marked "bug" is written as the wanted behaviour with `it.fails(...)`;
  do NOT fix the function. Log it as one line in `NIGHT_TODOS.md`.

Out:

- Any edit to `reading-soundtrack.js`, `spotify.js`, `soundtrack.js`; the
  Wikipedia and Claude calls themselves.

## Behaviour

| request                                                                             | wanted                                                                                                                                                                                                  |
| ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET`, no title                                                                     | 200 `{ result: null, spotifyConnected }`; no result read; `spotifyConnected` true when `getMetadata("spotify-tokens")` returns a value                                                                  |
| `GET ?title=Dune&chapter=3`                                                         | reads `result:` + `soundtrackKey("Dune", "3")`; returns the stored result                                                                                                                               |
| `GET` title of 300 characters                                                       | key built from the first 200 characters                                                                                                                                                                 |
| `PUT`                                                                               | 405                                                                                                                                                                                                     |
| `POST`, `TRACKER_KEY` unset                                                         | 503; no key or wrong key: 401                                                                                                                                                                           |
| `POST`, body over 32 KiB or not JSON                                                | 400 `Bad request`                                                                                                                                                                                       |
| `POST`, body `{}` or title of spaces                                                | 400 `title required`                                                                                                                                                                                    |
| `POST ?step=other` or no step                                                       | 400 `step must be picks or build`                                                                                                                                                                       |
| `POST ?step=picks`, `ANTHROPIC_API_KEY` unset                                       | 503 `ANTHROPIC_API_KEY not configured`; `pickAlbums` not called                                                                                                                                         |
| `POST ?step=picks`, model returns 20 picks, some with no artist, an over-long `why` | answer has at most 15 picks; picks missing artist or album dropped; `why` cut to 300; `about` cut to 300                                                                                                |
| `POST ?step=build`, `picks` empty or not an array                                   | 400 `No picks`                                                                                                                                                                                          |
| `POST ?step=build`, `accessToken()` returns `null`                                  | 409 `spotify_not_connected`                                                                                                                                                                             |
| `POST ?step=build`, `buildTracklist` returns no `uris`                              | 422 with `albums` in the body; nothing stored                                                                                                                                                           |
| `POST ?step=build` success, title `Dune`, chapter of 60 characters                  | playlist name is `Reading: Dune (` + first 40 characters of the chapter + `)`; `setJSON` called with `result:<key>`; answer has `trackCount`, `durationMin` (rounded minutes), `playlistUrl`, `builtAt` |
| `mood_tags` with 10 entries, one not a string, one 50 characters                    | at most 8 kept; non-strings dropped; each cut to 30                                                                                                                                                     |
| `summary` of 300 characters                                                         | cut to 250                                                                                                                                                                                              |
| a mocked step throws `new Error("boom")`                                            | 502 `{ error: "boom" }` and `console.error` called (pins today's behaviour; the route is key-gated)                                                                                                     |
| bug: `POST` body `null` (valid JSON)                                                | should be 400 `title required`; today `body.title` throws a `TypeError` outside the `try`, so the handler rejects (`it.fails`)                                                                          |

## Done when

- Non-bug rows pass against the unchanged function; the bug row is an
  `it.fails` with a `NIGHT_TODOS.md` line.
- `npm run build` and `npm test` pass; `npx prettier --check` passes on the
  files you touched.
