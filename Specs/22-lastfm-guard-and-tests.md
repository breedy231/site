# 22: Last.fm function: missing-key guard, tolerant parsing, tests

## Goal

`netlify/functions/lastfm.js` feeds the Listening card on `/now` and has no
tests. Two gaps:

- With `GATSBY_LASTFM_API_KEY` unset it still calls Last.fm with
  `api_key=undefined` and answers a vague 500. Wanted: answer 503
  `{ message: "Last.fm not configured" }` without calling `fetch`, and log
  which variable is missing.
- It trusts the payload shape: `recenttracks.track.map(...)` and
  `track.artist["#text"]` throw a `TypeError` if Last.fm answers 200 with an
  error object (`{ error: 10, message: "Invalid API key" }`) or returns a single
  track as an object (Last.fm does that for `limit=1`). Wanted: an error
  payload gives 502 with the upstream message logged (not echoed), and a
  single object is treated as a one-item list.

Surface: Netlify function plus a new pure helper `lib/lastfm.js`
(`formatTracks(recent, top)`; the mapping moves there unchanged). Prove it
offline with vitest and a stubbed `fetch`.

## Scope

In:

- New `netlify/functions/lib/lastfm.js` with `formatTracks`. Output shape
  stays exactly as today (`recentTracks[]` with `name, artist, album, url,
image, isNowPlaying, timestamp`; `topTracks[]` with `name, artist,
playcount, url, image`). Missing artist or album objects give `""` or
  `null` instead of throwing (use optional chaining; pick the value that
  keeps today's output for complete data).
- `lastfm.js`: guard, call `formatTracks`, answer 502
  `{ message: "Failed to fetch Last.fm data" }` for an error payload or a
  bad shape (a thrown `Error` subclass `UpstreamError` defined in the lib is
  fine), 500 otherwise as today. Keep the env var name (do not touch Netlify
  env).
- New `netlify/functions/lib/lastfm.test.js`. Function tests must live in
  `netlify/functions/lib/` (a `*.test.js` at the top level of
  `netlify/functions` is bundled as a function and breaks the build).

Out:

- Renaming the env var, caching, `NowPage.jsx`, `mediaDisplay.jsx`.

## Tests

| case                                                    | wanted                                                                                  |
| ------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| POST                                                    | 405                                                                                     |
| no API key                                              | 503, `fetch` not called                                                                 |
| normal payloads (2 recent incl. one now-playing, 3 top) | 200, exact mapped shape, `timestamp` ms, `playcount` number                             |
| now-playing track has no `date`                         | `timestamp: null`, `isNowPlaying: true`                                                 |
| `image` missing or too short                            | `image: null`                                                                           |
| `recenttracks.track` is one object                      | one-item list                                                                           |
| 200 with `{ error: 10, message: "Invalid API key" }`    | 502; `console.error` gets the upstream message; body does not contain "Invalid API key" |
| either request answers non-OK                           | 500 as today                                                                            |
| fetch rejects                                           | 500                                                                                     |

## Done when

- `npm run build` and `npm test` pass; `npx prettier --check` passes on the
  files you touched.
