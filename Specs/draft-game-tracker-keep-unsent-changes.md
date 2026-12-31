# Draft: Game tracker: unsent changes stay on the phone until the server has them

**Status: draft (not ready).** Needs an answer from Brendan. Everything below is ready to build once he says yes.

## The question for Brendan

Today, a tick made with no signal is lost if the phone closes the page. This spec keeps it and sends it on the next
visit. The catch: if you tick something on the phone, then change that same item on another device, the phone can later
put its older value back. The Spanish plan already works this way. Is that fine for the game tracker?

Surface: `src/components/games/` (`progressSync.js`, `useProgress.js`, new `unsentEdits.js`). Needs spec 84
done first (its `removeCustom` edit is one of the kinds stored here).

## Goal

A tick or note made with no signal is still there, and gets sent, after the phone drops the tab.

## True today (read)

`createProgressSync` holds unsent edits only in `sending` and `pending`, in memory. If the page dies before a
2xx, they are gone.

## In

Decided 2026-12-28: the phone's unsent changes win over the server copy, item by item, as on the Spanish plan.

- `unsentEdits.js`: `createUnsentStore(getStorage, key)` with `read()`, `add(edit)` and `remove(edits)`. The
  stored value is a JSON array of edits in order. Every call reads the stored text again (another tab may have
  written). `add` uses `addEdit`. `remove` drops, for each given edit, the first stored entry whose JSON equals
  it (one entry per given edit), so a value changed since it was sent stays. An empty list removes the key.
  Nothing throws.
- Only edits are stored. Never store, or send from storage, a copy of the whole state.
- An entry is valid if it has the fields and types of its kind in the `progressEdits.js` table (all kinds,
  including `removeCustom`). Invalid entries are skipped. Before any write over text that is not an array of
  only valid entries, copy the exact text to `<key>-damaged-<ms>`; if that copy fails, write nothing.
- `createProgressSync` takes an optional `unsent` store (without it, behaviour is as today):
  - `update` adds the edit.
  - `confirm()` inside `finish` (the `ok` path only) also removes `req.edits` from the store.
  - On the first successful load, if `read()` is not empty: when `applyEdits(base, stored)` gives the same JSON
    as `base`, the server already has all of it, so `remove` them and send nothing. Otherwise they go into
    `pending` before the view is built, so the page shows them on top of the server record; then `send()`. With
    no write key they wait, and `verifyKey`, `retryNow` or `becameVisible` sends them. With nothing stored, the
    load sends nothing (a send would move `updatedAt` on every visit).
- The body sent is, as today, `applyEdits` of the freshly loaded record and the edits, with its
  `X-Base-Updated-At`. So a resend changes only the items the stored edits name.
- `useProgress` passes `createUnsentStore(() => window.localStorage, "game-tracker-unsent-<slug>")`. The page
  is also rendered at build time, where there is no `window`: only the function may touch it.
- Add the key and this rule to the "Saving" bullet in `CLAUDE.md`.

## Known limit (accepted, same as the Spanish plan)

If a save reached the server but the page died before the answer (likely with the `keepalive` send on page
hide), the edit is still stored. If another device then changes that same item, the next visit here sends the
old value again and it replaces the newer one. Nothing can tell this apart from an edit that never arrived:
`updatedAt` moves in both cases, and items carry no time of their own. The Spanish plan (`sync:begin` block,
comment above `runSend`) does exactly the same, so there is nothing better to copy. Do not try to guess. The
harm is limited to the items named in the stored edits.

## What is never lost

- A stored edit is removed only after a 2xx for a request that carried that exact edit, or when a newer edit on
  this phone replaces it. A 401, 400, 409, 413, 5xx, network error, timeout, "lock" or a closed page keeps it.
- Server fields that no unsent edit names keep the server's value. No stored edit means the load is as today.
- Storage that throws (private mode, full) must not break editing or saving: memory still holds the edits.
- Only `game-tracker-unsent-<slug>` and its damaged copies are written. `game-tracker-key` is not touched.

## Out

`netlify/functions/`, offline loading of the page, the Spanish plan, status wording, age limits on entries.

## Tests

New `unsentEdits.test.js`: add and replace; `remove` keeps a changed value; two stores on one storage do not
erase each other's entries; damaged and invalid text is copied first and never throws; a failing copy leaves
the text; throwing storage.
`progressSync.test.js`, two sync objects sharing one fake storage: a failed save survives into a new object,
which shows the edits and sends them; the other device's other ticks and notes remain and this phone's value
wins for the same item; after a 200 the key is gone; after 401, 413 and 500 it remains; an edit changed while
in flight stays stored; no key at load sends nothing and keeps the list; `removeCustom` survives the round
trip; an edit the server already has is dropped with no PUT; nothing stored means no PUT on load; after a
resend every item the edits do not name equals the server record.

## Done when

- `npm run build`, `npm run typecheck` and `npm test` pass; `npx prettier --check` passes on the files you touched.
- This file is moved to `Specs/done/`.
