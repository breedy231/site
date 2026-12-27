# Draft: game tracker changes that were not sent before the page closed

Not ready for the night agent. It was left open on 2026-12-23 (see `Specs/README.md`).

## Today

`games/progressSync.js` holds unsent edits in memory only. It retries while the page is open and sends once on
page hide. If that send fails (no signal) and the phone drops the tab, the ticks and notes are gone. The
Spanish tracker keeps them on the phone (done 2026-12-24).

## Question

Should the game tracker also keep unsent changes on the phone and send them on the next visit?

Options:

1. Yes, with the same rule as Spanish: the phone's unsent changes win, item by item. A note typed offline
   last week would then replace a newer note for the same item from another device.
2. Yes, but only ticks, pins and added items. Notes and stats are sent only while the page stays open.
3. Leave it.

Recommendation: option 1. It matches what you already chose for Spanish, and one person rarely writes two
different notes for one item.
