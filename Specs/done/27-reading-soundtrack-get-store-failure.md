# 27: reading-soundtrack GET answers JSON 500 when Blobs fails

## Goal

In `netlify/functions/reading-soundtrack.js` the `GET` branch of `handler`
(`store().get(...)` and `store().getMetadata("spotify-tokens")` in a
`Promise.all`) is outside any `try`. If Blobs fails, Netlify returns its own
plain-text 500 and the page in `public/pages-per-day/index.html` cannot read
an error. Only the POST path has a `try/catch` (502). Verified 2026-12-19 on
origin/main 8feed6e: `lib/reading-soundtrack.test.js` has no GET-failure row.

Surface: Netlify function. Prove it with the existing mocks in
`netlify/functions/lib/reading-soundtrack.test.js`.

## Scope

In:

- Wrap the GET branch: on a throw, `console.error("reading-soundtrack GET
failed:", err)` and answer `json({ error: "Failed to load soundtrack" }, 500)`.
  The error text is not in the body. Successful GET answers do not change.
- First check how `public/pages-per-day/index.html` reads the GET answer. If
  a non-OK answer already shows the "no soundtrack yet" state without
  throwing, change nothing there. If it would throw an uncaught error on a
  non-OK or non-JSON answer, add a minimal guard (ignore the answer, same as
  "no result"). Do not restyle anything; the mini-app keeps its own look.
- Tests: `store().get` rejecting, and `getMetadata` rejecting, each give 500
  with the fixed body that does not contain the rejection message; `console.error`
  is spied and restored.

Out: the POST path, `lib/spotify.js`, token handling, the Spotify UI.

## Done when

- New rows fail on the old code and pass on the new; existing tests untouched.
- `npm run build` and `npm test` pass; `npx prettier --check` passes on the
  files you touched.
