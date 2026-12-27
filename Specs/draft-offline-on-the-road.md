# Draft: using the site with poor or no signal

Not ready for the night agent. It changes what the pages do, and it needs a check on a phone.
`/pages-per-day` offline is a separate draft.

## Today (read)

- `/lang` asks `/api/auth` before it shows anything. If that request fails or answers with an error,
  `public/lang/index.html` shows the password screen, although the phone has a copy of the plan and can keep
  unsent marks.
- `/cards`, `/headsup` and `/games/<slug>` have no service worker. Cards data is all on the phone, but the page
  itself needs a connection to open or reload, while the `/cards` text says "no internet".

## Question

Which of these should work without signal?

1. `/lang` only, small change: when the auth request cannot be answered (not when it says "not logged in") and
   the phone has a saved copy, show the plan. Marks are sent later, after the normal login check.
2. Option 1, plus a service worker so `/cards` and `/headsup` open offline. A mistake there can leave an old
   page on the phone, so it needs a phone test before and after.
3. Neither.

Recommendation: option 1 now. Option 2 only if you have wanted these with no signal.
