# 51: Game tracker: put your changes on top of a newer record

Project A, step 7 of 8. Needs specs 48, 49 and 50.

## Goal

Two devices, or one old tab, must not erase each other's ticks. When the server
says the record changed, take the server's record, apply only the changes made on
this page, and save again.

## True today

Faults 3 and 4 in `progressSync.test.js` (spec 47): one tick on a tab loaded
earlier, or just unlocking editing there, drops everything another device saved
since.

## Exact behaviour (`progressSync.js`)

- Keep: `base` (last record known to be on the server), `baseVersion` (its
  `updatedAt`, or `none`), `sending` (edits in the running save) and `pending`
  (later edits). What the page shows is always
  `applyEdits(base, [...sending, ...pending])`. Read `updatedAt` from the raw load
  answer; `normalize` drops it.
- A save sends the full state with `X-Base-Updated-At: baseVersion`.
  - 200 `{ updatedAt }`: `base` is the state that was sent, `baseVersion` the new
    stamp, `sending` is emptied.
  - 409 with `current`: `base = normalize(current)`, its version likewise, `sending`
    goes back in front of `pending`, and the save runs again at once. After three
    409s in a row, treat it as a failed save (status `error`, spec 48 retry).
  - 409 without a usable `current` object, or a 2xx without `updatedAt` (204 from an
    older function): the version is unknown, so load again before the next save, and
    apply unsent edits on top. Never send `none` for "unknown".
  - Any other failure: `sending` goes back in front of `pending`; spec 48 applies.
- `verifyKey` sends the state the same way. A 409 there means the key was accepted.
- `flush()` always sends the header, also beside a save in flight: the newest full
  state with `X-Base-Updated-At: baseVersion`. Never save without the header: a tab
  loaded long ago would then erase what another device saved since. If the running
  save lands first, the flush gets a 409. If the page is still alive, the 409 rule
  above merges and saves again. If the page was killed, only the edits made during
  that last save are lost. State this in a comment.
- Spec 48's extra send after a flush beside a save is no longer needed, because the
  version check refuses the older request when it lands last. Remove it, but the state
  is clean only when a 200 covered the newest edits.
- For the same item changed on both sides, this page's change wins. No question is
  asked and no text is added.

## Out

Keeping unsent edits across a reload, refreshing an idle tab (spec 52), the Spanish
tracker, markup.

## Tests

Use a small fake server in the test that implements spec 50's rules. Faults 3 and 4
become plain `it`. Add: a note here and a tick there both survive; an un-tick here
survives a merge; two sync objects making alternating changes end equal on the
server after both save; a custom item added on each side keeps both; an edit made
while a 409 is being handled is kept; three 409s stop and retry later; a 204 leads to
a load before the next save; `flush` beside a running save ends with both edits stored
in either arrival order (page alive); two `flush` calls on a stale tab with a 409 keep
the other device's ticks, and every PUT in every test carries the header; typing 30 note changes during one slow save causes one more
save, not 30.

## Done when

- `npm run build` and `npm test` pass; `npx prettier --check` passes on the
  files you touched.
- `CLAUDE.md` "Game tracker notes" says in two lines how saves from two devices are
  merged.
