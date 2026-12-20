# 33: Spotify connect: store failures must not become plain-text 500s

## Goal

`netlify/functions/spotify-auth.js` calls the Blobs store with no error
handling in three places, so a Blobs outage gives Netlify's plain-text 500
instead of a JSON error (POST) or a redirect back to the page (GET):

- POST, line 48: `await store().setJSON(STATE_KEY, ...)`.
- GET, line 62: `await store().get(STATE_KEY, { type: "json" })`.
- GET, line 71: `await store().delete(STATE_KEY)`.

Also at line 67, `sameString(state, saved.state)` calls `Buffer.from` on
`saved.state`; if the stored blob is damaged and `state` is not a string,
`Buffer.from` throws a TypeError and the same plain 500 results.

The GET is the page Spotify sends the owner's browser to, so a failure there
should land on `/pages-per-day/?spotify=failed`, as the code-exchange failure
at line 78 already does.

Surface: Netlify function `netlify/functions/spotify-auth.js`.

## Scope

In:

- POST: wrap the state save. On failure `console.error(...)` and answer
  `json({ error: "Could not start the Spotify connect" }, 500)`.
- GET: if reading the saved state throws, `console.error` and
  `return backToPage(req, "failed")`. If `saved` exists but `saved.state` is
  not a string, or `saved.expires_at` is not a number, treat it as bad state
  (`backToPage(req, "bad-state")`) without throwing; make `sameString`
  return false for non-string input. If `store().delete(STATE_KEY)` throws,
  `console.error` and `backToPage(req, "failed")` without calling
  `exchangeCode` (a state that cannot be burned could be replayed).
- Keep every existing behaviour: the 503 for missing app credentials, the
  `denied` redirect that does not read the store, 401/503 on POST, the
  replay protection, and the redirect origin.
- Add rows to `netlify/functions/lib/spotify-auth.test.js` (it mocks
  `./spotify.js` with a `store` object and `exchangeCode`; its
  `ENV_NAMES`/`savedEnv` handling and `expectRedirect` helper are already
  there): POST with `store.setJSON` rejecting gives 500 JSON with an `error`
  field and no state in the body; GET with `store.get` rejecting redirects
  `failed` and does not call `exchangeCode`; GET with a stored blob whose
  `state` is a number (right shape otherwise, not expired) redirects
  `bad-state`; GET with `store.delete` rejecting redirects `failed` and does
  not call `exchangeCode`. Silence expected `console.error` output the way
  the file already does (`consoleSpies`).

Out: `lib/spotify.js`, `exchangeCode`, the page, the state TTL.

## Done when

- The new rows fail on the old code and pass on the new.
- `npm run build` and `npm test` pass; `npx prettier --check` passes on the
  files you touched.
