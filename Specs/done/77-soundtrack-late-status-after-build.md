# 77: Reading soundtrack: an old status answer must not erase a new playlist

Surface: the second script in `public/pages-per-day/index.html`.

## Goal

A playlist that was just built stays on screen.

## True today (run offline with the harness of `soundtrack-page.test.js`)

Tap Build while the first status GET is still out, let both POSTs answer, then answer the GET with `result: null`:
the new playlist disappears. `loadStatus` only checks that the title is unchanged. The 600 ms `ppd:book` timer set
just before a Build also fires during it.

## In

- A sequence number: `loadStatus` takes a new one and drops its answer if a later `loadStatus` or a `build` has
  started since.
- `build` also clears the pending `ppd:book` timer when it starts. That timer is what removes the previous book's
  playlist, so `build` must do it too: remember the title `status.result` belongs to (set by `loadStatus` and by a
  good build), and if it differs from the title being built, set `status.result` to null before rendering
  "Picking albums". Otherwise the old book's playlist stays under the new title during the build.
- A dropped answer must not hide an earlier playlist for good: after a failed build (except a rejected key or
  `spotify_not_connected`), call `loadStatus()` again. It keeps `msg`.
- The book-changed-while-building path from spec 69 stays.

## Out

Server, cache keys, the scene field, layout.

## Tests

`netlify/functions/lib/soundtrack-page.test.js`: the reproduction (fails today); the same for a timer scheduled
before Build (extend the fakes: `setTimeout` keeps callbacks and returns a non-zero id, `clearTimeout` removes them, and
`document.addEventListener` keeps the `ppd:book` listener); switching to book B and tapping Rebuild within the
600 ms does not show A's playlist; a failed build followed by a status answer shows the
cached playlist and the error text.

## Done when

- `npm run build` and `npm test` pass; `npx prettier --check` passes on the files you touched.
- This file is moved to `Specs/done/`.
