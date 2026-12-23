# 56 (second part): Spanish tracker: marks that were not sent survive the page closing

Project B, step 5 of 5. Needs spec 56 `lang-page-expired-login` (this file sorts after it). If
`resume()` is not in the `sync` block, stop and report.

## Goal

A mark made without signal, or after the login ran out, is saved on the phone. The next visit
replaces the phone copy with the server copy, and the mark is gone (pinned by the "today, see
draft-lang-offline-marks" test). Brendan decided on 2026-12-23: the phone remembers what was not
sent and puts it on top of the server copy; for the same item, the phone's change wins.

## Exact behaviour (the `sync` block)

**The list.** Second storage key `spanish-plan-v1-unsent`: `{ marks: { "<id>": 1 | 0 }, start?:
"YYYY-MM-DD" }`. `0` is an un-mark. The shape under `spanish-plan-v1` stays: it is also the POST body.

- Every change goes into the list at once, before any send. It replaces the remembered changes of
  spec 55: keep one list, not two.
- `clearMarks()` stores `0` for every id that is marked in the state shown or in the list. So a clear
  sent days later does not wipe marks another device made since. If no GET has succeeded yet on this
  page, also remember in memory only that a clear was made: when that GET succeeds, store `0` for
  each id in the server copy that was not marked again after the clear. Until then the clear counts as an
  unsent change for the retries of spec 55.
- `start()` shows the phone copy with the list on top, before the GET answers.
- Two tabs share the key. For each write or removal, read the stored list again and change only the
  ids concerned. Remove the key when the list is empty.
- If a write throws, use a copy in memory instead of the stored list until a write works. A storage
  that is missing or always throws: memory only.
- Reading: damaged JSON, a wrong shape, a value other than 0 or 1, a `start` that is not
  `YYYY-MM-DD`: ignore that entry, never throw.

**Sending.** Every normal send (after the 500 ms wait, the first load, a retry, `resume()`) is: GET, put the
list on top of the server copy, show it and save it on the phone, then POST the result if the list
is not empty. So a tab that was open for days, or a second tab, does not overwrite newer marks. One send at
a time, as in spec 54. Marks made while it runs show at once, stay in the list, and go out in the next
send; a server copy that arrives must not hide them.

- A failed GET or POST (network, not 2xx, 15 s) changes nothing in the list. Retries stay as in 54 to 56.
- After a 2xx, remove an entry only if its stored value now equals what that POST said, whichever
  tab or visit wrote it: `1` when the id is in the body's `checked`, `0` when it is absent, `start` when it
  is equal.
- `flush()` no longer has its own kind of POST, because the list keeps the marks. If the list is not
  empty and no send is running, it cancels the wait and starts the normal send at once, with `keepalive`
  on the GET and the POST. If a send is running, it does nothing. If the page is killed on the way, the
  next visit sends the list. Remove spec 54's flush beside a running POST and its extra send: two
  sends never overlap on one page.
- When the page becomes visible and the list is not empty, start a normal send, unless one is running or
  the page waits for a login. When a send ends and the list has entries it did not contain, start the
  next one after the usual wait.
- Do not replay the whole phone copy, only the list. An old phone copy with an empty list must still
  lose to the server.

## Out

The server, the game tracker (same question, not decided), any text or "not saved" message, opening
the page without a connection, the honeymoon page. Accepted, say so in a comment: two devices or
tabs that save between each other's GET and POST; and a mark that was saved while the page was killed before the answer is sent once
more on the next visit.

## Tests (`lang-sync.test.js`)

Change the pinned "today" test on purpose: the mark now survives. Tests from 53 to 56 may see an
extra GET before a POST: let the fake server answer it, and keep what they assert about POSTs and marks.
The `flush`
tests of 54 and 55 change on purpose: `flush()` now gives a GET and then a POST, nothing while a send
runs, and it may also run before the first GET has succeeded.

"A later visit" is a new `createLangSync` on the same fake storage. Give each instance its own
`fetchFn`; after "close" the old one always fails, so its timers cannot save the mark for the new one.

- mark offline, close, later visit online: the server and the screen have it, and the key is gone.
- un-mark, 2xx: the key is gone. Another device marks it again; a later visit keeps that mark.
- the server gained `w2a-d1` from another device meanwhile: both marks are there in the end.
- the same id un-marked on the phone offline and still marked on the server: un-marked wins.
- clear offline after a good GET, another device adds a mark, later visit: only the new mark is left.
- clear before the first GET ends: the server's marks are cleared, the key is gone, a mark made after
  the clear stays.
- clear before the first GET, close, another device adds `z`, later visit: `z` is still there.
- a page open for two days: mark `x` fails offline, another device adds `z`, then `y` is marked online:
  the server has all three. The same through `resume()` after a 401.
- an unsent `start` date wins; without one the server's date is used.
- empty list and an old phone copy with extra marks: the server copy wins, no POST.
- 401 on the POST, close, later visit after login: the mark is sent.
- a mark changed again while its POST runs: the 2xx for the old value does not remove the entry.
- two instances on one storage, one mark each: after both have sent, the server has both.
- `flush()` inside the 500 ms: one GET, one POST, and the timer does not send again. Killed after the GET:
  the mark is sent on the next visit.
- `flush()` while a send runs, with a newer mark: no overlap, and the mark goes out in the next send.
- mark, un-mark and mark the same id while a slow POST runs, with `flush()` in between: the server ends
  with the mark and the key is gone.
- a send fails, the page is hidden and becomes visible online: the mark is sent without a new tap.
- another device saves `z` after this page's last GET, then mark `y` and `flush()`: the server has both.
- damaged JSON, `null`, an array, `{ marks: { a: 7 } }`: ignored, `start()` works.
- storage that throws on read and write, and one where only `setItem` throws: marks and un-marks
  still work and are sent.

## Done when

- `npm run build` and `npm test` pass; `npx prettier --check` passes on the
  files you touched.
- The offline marks draft has been replaced by this spec; `Specs/README.md` needs no change.
- In the final report, say that this was not checked on a real phone.
