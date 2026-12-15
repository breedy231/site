# DRAFT: why does the Reading card say "temporarily unavailable" in production?

**Question for Brendan:** open the Netlify function log for `goodreads`
(Netlify dashboard, Logs and metrics, Functions, goodreads), load `/now` once,
and paste the line that starts `Error fetching Goodreads data:`. The agent
cannot see production, and the cause cannot be found offline.

## What the code already tells us

- `NowPage.jsx` shows the public "Reading updates temporarily unavailable"
  text for any non-OK answer from `/.netlify/functions/goodreads` (the admin
  view `/now?admin` shows the real message, e.g. `HTTP 502`). Opening
  `/now?admin` first gives you the status code without opening the log.
- `goodreads.js` already logs the shelf and the upstream status
  (`Goodreads shelf "read" responded with status 403`) or the parse problem
  (`... is not an RSS feed`). So the log line names the cause:
  - status 403/429/5xx: Goodreads blocks or throttles Netlify's servers.
    Likely fixes: add a User-Agent header, or the RSS URL now needs the `key=`
    parameter from the "RSS" link on the Goodreads profile (that key is a
    secret, so it would go in a Netlify env var by Brendan, not by the agent).
  - "not an RSS feed" / "not XML": Goodreads answered an HTML sign-in or
    captcha page; same family of fixes.
  - timeout or network error (500): nothing wrong in code; spec 19 covers it.
- Spec 19 (last good answer) makes the card survive any of these, so this
  draft only blocks the root-cause fix.

## Once answered

Write a ready spec from the answer. Likely scope: set a User-Agent in
`fetchShelf`, optionally read `GOODREADS_RSS_KEY` from `process.env` (503-style
graceful skip when absent), tests with stubbed `fetch`.
