# 34: OAuth callback page: survive a `null` JSON reply and announce the error

## Goal

Two small faults in `src/components/OAuthCallback.jsx` (the page Trakt sends
the owner back to):

1. Line 66: `if (response.status === 502 && data.retry)` throws a TypeError
   when the server's JSON body is `null`. The surrounding try/catch turns it
   into a generic error and the real server text is lost. The same applies
   to `data.access_token` a few lines later (line 75, dev-only branch) and to
   anything else that reads `data.` after a `null` parse; `exchangeErrorMessage(data)`
   (line 69) must also be given something safe.
2. Lines 148 to 153: the "Authentication Error" card has no `role="alert"`,
   so a screen reader is not told. The retry message at line ~178 already has
   it.

Surface: React island `src/components/OAuthCallback.jsx`. No DOM test
environment exists, so prove it with the build plus a tiny pure-function test
(below).

## Scope

In:

- Read the file first. Change `data.retry` to `data?.retry` and
  `data.access_token` to `data?.access_token`. Check `exchangeErrorMessage`
  (defined in this file or imported; find it) and make it return its normal
  fallback text when given `null` or a non-object, without changing its
  output for objects.
- Add `role="alert"` to the `<div className="rounded border border-red-200 ...">`
  that renders `{error}` (line 152). No other markup or class change.
- If `exchangeErrorMessage` is defined inside the `.jsx` file and not
  exported, export it (named export) so it can be tested; the default export
  of the component must not change. If it already lives in a `.js` module,
  test it there. Add `exchangeErrorMessage.test.js` or extend the existing
  test file for that module (`src/components/traktOAuth.test.js` exists; use
  it if the function lives in `traktOAuth.js`). Rows: `null`, `undefined`,
  `"text"`, `{}` give the fallback (assert it is a non-empty string and does
  not throw); an object with the field it already reads gives that text
  (copy the real field names from the function; do not invent).
  If importing the `.jsx` file in node fails in vitest, move nothing and
  skip the test, say so in the commit message, and keep the two edits.

Out: the retry form, the OAuth flow, `traktOAuth.js` behaviour, styling.

## Done when

- `npm run build` and `npm test` pass; `npx prettier --check` passes on the
  files you touched.
