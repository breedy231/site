# 81: Trakt sign-in errors: no reply text from Trakt

Surface: `netlify/functions/trakt-token.js`.

## Goal

The last token call that passes Trakt's own text on follows the spec 41 rule.

## True today (read)

On a non-OK JSON reply the function throws `data.error_description || data.error`, which becomes the 500 body the
callback page shows. The log line prints `data.error` unfiltered.

## In

- Keep the raw reply text and use `oauthErrorCode` from `lib/oauth-error.js`. Answer as now (status 500,
  `{ error }`) with `Failed to exchange token (<status>)`, plus `: <code>` when there is a code. Log the status and
  that code only.
- Response shape and every other branch stay.
- In `NIGHT_TODOS.md`, remove the `trakt-token.js:123-127` line.

## Out

`history.js`, the callback page, the token store.

## Tests

`netlify/functions/lib/trakt-token.test.js`: a 401 with `invalid_grant` and a description gives a message with the
code and without the description; an `error` that is a sentence is left out of both the answer and the log.

## Done when

- `npm run build` and `npm test` pass; `npx prettier --check` passes on the files you touched.
- This file is moved to `Specs/done/`.
