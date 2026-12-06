# Draft: Anyone can replace the site's Trakt account

Not ready: the fix changes how re-authentication works and needs a decision.

## Problem (from reading the code; not tried against the live site)

`netlify/functions/trakt-token.js` accepts `POST { code }` from anyone,
exchanges the code with Trakt and saves the result with `saveTokens()`. The
Trakt client id is public (it is in the `/now?admin` page script), and
`?admin` is only a query parameter, not a login. So any visitor can open
`/now?admin`, click "Re-authenticate", approve with their own Trakt account,
and from then on `/now` shows their watch history until Brendan
re-authenticates. Nothing is leaked, but the page can be defaced, and the
stored refresh token is replaced.

The same function also logs the first 10 characters of the code and of the
client id, and the whole request body when the code is missing.

## Options

1. Require the tracker key: `trakt-token.js` checks `X-Tracker-Key` with
   `isAuthedForWrite` (as `reading-soundtrack.js` does). `OAuthCallback.jsx`
   sends `localStorage["tracker-key"]`. Re-auth then only works on a device
   that already holds the key.
2. Require the `/lang` login cookie (`isAuthed` from `lib/auth-cookie.js`)
   instead. Re-auth works after signing in at `/lang`.
3. Check identity instead of a secret: after the exchange, call Trakt
   `/users/me` with the new token and only save when the username matches a
   new env var (`TRAKT_USERNAME`). No client change, one extra request, one
   new env var for Brendan to set in Netlify.

Either way: remove the debug logging of code, client id and body.

## Needs from Brendan

1. Which option: 1, 2 or 3? (1 and 2 need a small change to
   `OAuthCallback.jsx`; 3 needs you to add `TRAKT_USERNAME` in Netlify.)
2. Is it OK for the night agent to remove the debug `console.log` lines in
   `trakt-token.js` as part of this?
