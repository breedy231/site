# 29: OAuth callback shows the server's `message` errors, and fits at 390px

## Goal

From `NIGHT_TODOS.md` (spec 24 follow-up). `trakt-token.js` answers a bad
request with 400 `{ message: "Bad request" }` or
`{ message: "Missing authorization code" }` (a 405 uses `{ message }` too).
`src/components/OAuthCallback.jsx` reads only `data.error`, so those show the
generic "Failed to exchange code for token". Also the page cards have no
side margin: `max-w-xl rounded-lg bg-white p-6` inside a bare `flex ...
justify-center`, so at 390px the card touches the screen edges, and the dev-only
token `<pre>` uses `whitespace-pre-wrap`, which does not break a long unbroken
token (horizontal overflow).

Surface: React island (`/callback/oauth`, admin-only page) plus a pure helper.
Prove it offline with a unit test of the helper; the layout change is checked
by the morning review at 390px.

## Scope

In:

- `src/components/traktOAuth.js`: add and export
  `exchangeErrorMessage(data)` returning `data.error` if it is a non-empty
  string, else `data.message` if a non-empty string, else
  `"Failed to exchange code for token"`; any non-object `data` (`null`,
  string, number) gives the generic text. Put the generic text in one
  constant.
- `OAuthCallback.jsx`: use it in the `!response.ok` branch instead of
  `data.error || "..."`. Nothing else about the exchange, 401/503/502-retry
  handling, or the state check changes.
- `OAuthCallback.jsx` layout only: on the outer wrapper `div`s and the `form`
  add horizontal padding (`px-4`) and make the card `w-full max-w-xl`; add
  `break-all` to the `<pre>`. Keep the existing colours (this page is not part
  of the dark theme today; do not restyle it).
- `src/components/traktOAuth.test.js` (exists; add rows): `error` wins over
  `message`; `message` alone; empty strings fall through; `null`, `"oops"`,
  `42`, `{}` give the generic text.

Out: `trakt-token.js` (its answers are final), the `/now?admin` page, dark
mode for this page, the retry and passphrase flow.

## Done when

- `npm run build` and `npm test` pass; `npx prettier --check` passes on the
  files you touched.
- Remove the `src/components/OAuthCallback.jsx:71` line from `NIGHT_TODOS.md`.
