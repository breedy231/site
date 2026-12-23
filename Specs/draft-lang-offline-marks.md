# Draft: Spanish tracker loses marks made offline (needs a decision)

Not ready for the night agent. This changes how two devices agree, which is a
product choice.

## What happens today

`public/lang/index.html` saves each tick to the phone first, then sends it to
the server after a short wait. If that send fails (no signal, train, airplane
mode) the error is swallowed and nothing is kept to retry. On the next page
load, `start()` fetches the server copy and replaces the phone copy with it
("last write wins"). So marks made offline vanish the next time the page loads
online. I read this in the code (`pushRemote` catch, `start`); I did not run
it, since it needs a browser and the live API.

## Question

When the phone and the server disagree, whose marks win?

## Options

1. Keep today's rule (server wins). Simple, but offline ticks can be lost.
2. Keep a "changed since last successful send" flag on the phone. On load,
   if the flag is set, send the phone copy first, then use the server copy.
   Phone wins after an offline session. One device could still overwrite
   another's newer marks.
3. Merge: a day is ticked if either copy has it ticked. Never loses a tick,
   but an un-tick on one device comes back from the other, and "Clear all
   day marks" would not stick until both devices are cleared.

## Recommendation

Option 3 for ticks (losing a tick is worse than a stray one), with the Reset
button sending an explicit "cleared at" time so it still works. If that is too
much, option 2. Either way the change is in the page script, which has no
test harness, so the logic should first move into a small tested helper.

## Update 2026-12-23

I ran the page script with a fake server and it does what is described above: a
mark whose send failed is gone after the next load. The same happens when the
login has expired: the server answers 401, the page shows nothing, and the mark
is gone after the reload.

Specs 53 to 56 put the save code in a tested block and fix the losses that need
no decision (saves out of order, marks made while the page loads, an expired
login on an open page). They keep today's rule for marks left from an earlier
visit, so all three options stay open. The game tracker has the same question
for changes that could not be sent before the page was closed; one answer can
cover both.
