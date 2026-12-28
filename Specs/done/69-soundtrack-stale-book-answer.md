# 69: Reading soundtrack: do not show one book's playlist under another

## Goal

Once an answer arrives or a build ends, the playlist shown belongs to the book in the title field.

## True today (read, the soundtrack script in `public/pages-per-day/index.html`)

- `loadStatus` asks for the current title and then sets `status = await res.json()` without checking that the
  title is still the same. A slow answer for the old book replaces the new one.
- `build` sets `status.result` when it ends. A `ppd:book` event during the build is ignored
  (`phase !== 'idle'`), so after changing the book the old playlist shows with "Rebuild".

## In

- `loadStatus`: after the answer is read, drop it if `book().title` differs from the title it asked for.
- `build`: when it ends (success or failure), if `book().title` differs from the one it built, set
  the result to null (`status` itself can be null; keep the `spotifyConnected` value the build learned), clear
  `picks`, go back to `idle`, render, and call `loadStatus()` for the current book. Keep `msg` as today. The
  playlist is still built and cached on the server. The rejected-key path (`lostKey`) stays as it is.

## Out

What the section shows while a build is still running, the server, the calculator script, `ppd-book`, texts and styles. Do not touch the service worker code (see
`draft-pages-per-day-small-decisions.md`).

## Tests

New `netlify/functions/lib/soundtrack-page.test.js`: read the HTML, take the `<script>` that contains
`soundtrack-slot`, and run it with `new Function`, passing fakes for `document`, `localStorage`, `location`,
`fetch`, `setTimeout` and `clearTimeout` (the fake `createElement` needs `textContent` and `innerHTML`). Rows:
a late answer for book A after switching to B is not shown; a normal answer is shown; a build that ends after
a switch does not show A's playlist. The first and third fail before the change.

## Done when

- `npm run build` and `npm test` pass; `npx prettier --check` passes on the test file.
- This file is moved to `Specs/done/`.
