# Specs

Work queue for the night shift (see `NIGHT_SHIFT.md`). The agent takes specs
in filename order, one commit each, and moves finished ones to `done/`.

- `NN-short-name.md`: ready. The agent will pick it up tonight.
- `draft-*.md`: not ready. The agent ignores it.

A good spec says: the goal, what's in and out of scope, behavior including
edge cases, and how to know it's done. For this repo, say which surface it
touches (Astro page, React island, `public/` mini-app, or a Netlify function)
and how to prove it offline, since the agent can't run the site against real
APIs. The more `CLAUDE.md` and `NIGHT_SHIFT.md` already explain, the shorter a
spec can be.

## Decisions (do not re-propose)

- 2026-12-20, custom Heads Up decks: saved decks with no words or a blank
  title stay visible. Do not hide them in `isValidDeck`: hiding is silent, and
  the next save would delete them from the phone for good. Spec 28's crash
  guard is the whole fix.
