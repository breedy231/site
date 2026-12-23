# 60: Token errors must not carry the other site's reply text

## Goal

Spec 41 set the rule that a token reply never goes into an error or a log. Two places still do it. This also
closes the `trakt-tokens.js:72` line in `NIGHT_TODOS.md`.

## True today (read)

- `lib/trakt-tokens.js`: a refresh that is not OK throws `Token refresh failed (400): <whole reply>`, and
  `history.js` logs that error.
- `lib/spotify.js` `tokenRequest`: throws `Spotify token request failed (400): <whole reply>`.
  `reading-soundtrack.js` puts `err.message` in its 502 answer, so the page shows it. `spotify-auth.js` logs
  it.

## In

- New `netlify/functions/lib/oauth-error.js`: `oauthErrorCode(text)` returns the `error` field of a JSON reply
  if it is a string matching `/^[a-z_]{1,40}$/`, else `null`. It never throws. Codes such as `invalid_grant`
  are fixed words that say what to do, so they stay.
- Both places throw `<same prefix> (<status>)`, plus `: <code>` when there is one. Nothing else from the reply.
  Reading the reply can itself fail; then use the status alone.
- `Spotify.call` keeps its message. It is not a token call, and a test pins the text.

## Out

Status codes, retry logic, when tokens are saved, `trakt-token.js` (it has its own checked messages).

## Tests

`oauth-error.test.js`: good code; HTML; `null`; an array; `{ error: { a: 1 } }`; an `error` with spaces or 41
characters. In `trakt-tokens.test.js` and `spotify.test.js`: a 400 with
`{ "error": "invalid_grant", "error_description": "secret-text" }` keeps the status and `invalid_grant` and does
not contain `secret-text`; a 502 HTML page gives the status only. The `secret-text` rows fail today. Existing
rows pass unchanged.

## Done when

- `npm run build` and `npm test` pass; `npx prettier --check` passes on the
  files you touched.
- The `trakt-tokens.js:72` line is gone from `NIGHT_TODOS.md`.
