# Draft: pages-per-day, two small decisions

Not ready for the night agent. Both change what the page does.

## 1. The page does not work offline, although it tries to

`public/pages-per-day/index.html` registers its service worker from a `blob:`
address. Browsers refuse that, and the page hides the error. Checked in Chrome
with the same call: `TypeError: Failed to register a ServiceWorker: The URL
protocol of the script ('blob:...') is not supported.` So the offline code has
no effect.

Options:

1. Delete the dead code. The page needs a connection to open.
2. Add a real `public/pages-per-day/sw.js` that tries the network first and uses
   the saved page only when offline. Needs a check on a phone. A mistake in a
   service worker can leave an old page on the phone.

Recommendation: option 1, unless you open this page without signal. Do not
revive the current worker code as it is: it always prefers the saved page, so
you would keep seeing old versions after a deploy.

## 2. On the last day it says the deadline has passed

With a deadline of today, `daysLeftUntil` gives 0 and the page shows "That
deadline has already passed." (spec 11 kept this as it was).

Options:

1. Count today: a deadline of today means "read what is left today" (1 day),
   and every other answer stays the same.
2. Count today always: tomorrow becomes 2 days. This lowers every pg/day number.
3. Leave it.

Recommendation: option 1.
