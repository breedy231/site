# Pop-art room (homepage mock-up)

A mock-up of the homepage as a Chicago living room in a Lichtenstein-like style,
with Prairie-style details. It is parked here so it is not lost. Nothing in this
folder is built or deployed.

## Look at it

```bash
cd mockups/popart-room/room && python3 -m http.server 8000
```

Open http://localhost:8000. There is a wide drawing and a tall one for phones.

## Files

- `room.cjs` draws everything and writes `room/index.html`. Run it from this folder: `node room.cjs`.
- `half.cjs` turns a cover image into printed dots (`room/i/*-d.webp`). It expects the
  source covers in `img/` and plain copies in `site/i/`, which are not committed, so it
  needs new input paths before it runs again. The finished images are in `room/i/`.
- `tap.cjs` opens every object and times it. It needs `playwright-core`, which is not a
  dependency of this repo, and a running server (`ROOM_URL`, default `http://localhost:8000/`):
  `node tap.cjs webkit 390x844 1440x900`.
- `data/` is a trimmed snapshot from December 23, 2026. Do not commit raw API answers
  here: they contain exact watch and listen times.

## Not real yet

- Covers, captions and game progress are a snapshot. Game progress is typed into `room.cjs`.
- The window follows the lamp, not the real sky.
- Never tried on a real iPhone.
- The current-game caption guesses Metroid Prime, because trackers do not record last played.

## Known trap

`text-wrap: pretty` crashed the WebKit build used for testing (Playwright 2248) at
1440px in an earlier mock-up. Avoid it.
