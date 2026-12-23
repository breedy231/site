# 56: Spanish tracker: an expired login must not silently drop marks

Project B, step 4 of 4. Needs spec 55.

## Goal

The login cookie lasts 30 days. If it runs out while the page is open, every POST gets 401
and the page ignores it. I ran this on the current script: the mark shows as done, the server
has nothing, no password box appears, and after a reload and login the mark is gone.

## Exact behaviour

- In the `sync` block: a 401 from the POST or from the GET calls a new option
  `onLoginNeeded()`, once until `resume()` is called. The newest state counts as unsent. While
  waiting for a login, marks are kept on screen and on the phone and nothing is sent.
- New `resume()`: if a GET has already succeeded on this page, POST the newest state now if
  anything is unsent; else do the first load (spec 55).
- In the page: `onLoginNeeded` calls the existing `showGate()`. After a correct password,
  `hideGate()` and then `start()` the first time, or `resume()` if already started. Today
  `start()` returns early the second time.
- Other failed answers (500, 413) stay as they are. No new text; the password box is the existing
  one.
- Closing the page without logging in still loses the mark on the next visit. That belongs to
  `56-lang-page-unsent-marks-survive.md`.

## Out

The cookie and its lifetime, `auth.js`, the honeymoon page, a "not saved" message.

## Tests

In `lang-sync.test.js`, failing before the change: a 401 on POST calls `onLoginNeeded` once; two
marks while waiting send nothing and do not call it again; `resume()` sends one POST with all marks;
a 401 on the first GET, then `resume()`, loads and applies the marks made meanwhile; a second 401
after `resume()` calls it again; a 500 does not call it; `resume()` with nothing unsent sends
nothing.

## Done when

- `npm run build` and `npm test` pass; `npx prettier --check` passes on the
  files you touched.
- In the final report, say that the password box over an open page was not checked in a browser.
