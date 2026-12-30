# Night shift: site

Repo-specific rules for the unattended night agent (harness lives in
`~/Projects/night-shift`). Read `CLAUDE.md` too. This file wins where they
conflict.

## What this product is

Brendan's personal site, brendantreed.com. Astro 7 with React islands,
Tailwind v4, deployed on Netlify. Pieces:

- Static pages and a blog (`blog/*.mdx`, content collection).
- React islands: `/now` (Trakt, Goodreads, Plex listening), `/headsup` (a phone
  party game using tilt sensors and WebAudio), the game tracker (YAML
  definitions in `src/content/games`, progress in Netlify Blobs, Steam sync).
- Static mini-apps in `public/` (`pages-per-day`, `lang`, `headsup` assets).
  These are plain HTML/JS served as-is and are not built by Astro. Check
  `public/` before deciding something does not exist.
- Netlify functions in `netlify/functions` (V2 format, `export default`).

Personal site, so tone and polish matter. Public pages must not break.

## Check list (all must pass before every commit)

```bash
npm run build      # astro build, outputs dist/
npm run typecheck # tsc over src/ and netlify/ JS (needs the build's .astro/types.d.ts)
npm test           # vitest run, *.test.js next to the code
```

Run one file: `npx vitest run netlify/functions/lib/<file>.test.js`.
There is no vitest config: any `*.test.js` in the repo is picked up, in the
default `node` environment (no DOM, no `localStorage`). Both commands run
with no network and no env vars (checked 2026-12-06).

`git commit` runs a husky pre-commit hook (`npx lint-staged`: Prettier on
staged js/jsx/ts/tsx/json/md/astro, then `eslint --fix` on staged js/jsx/ts/
tsx). It works offline. If it fails, fix the file; never commit with
`--no-verify`.

There is no lint script. Match the existing style: Prettier config in
`.prettierrc` (no semicolons, `arrowParens: avoid`). `npx prettier --check
<files you touched>` works offline; fix with `--write` on those files only.

## Rules

- No network. Never call Netlify, Blobs, Steam, Trakt, Last.fm, Goodreads,
  Spotify, TMDB, or Anthropic. Tests must not need them: mock `fetch`, pass
  fakes in for the Blobs store, and keep logic in `netlify/functions/lib/` as
  pure functions so it can be tested. Function tests go in
  `netlify/functions/lib/`, not next to the handler (Netlify would try to ship
  them as functions).
- Never read, create, or edit `.env` files or Netlify environment variables.
  Code reads secrets from `process.env` only. A missing key must produce the
  same graceful error the code gives today (e.g. 503), never a crash.
- Don't edit `netlify.toml`, `.github/` (CI, dependabot), `.husky/`, or
  `.claude/`. A new function that needs a `/api/...` redirect: write the
  function and tests, then put the needed redirect in `NIGHT_TODOS.md`.
- Don't touch `package.json` dependencies or `package-lock.json`. Lockfile
  changes need npm 10 and are out of scope unless a spec asks. Use what is
  installed.
- Daytime-only steps in `CLAUDE.md`: `npm run dev`, `netlify dev --live`,
  on-device sensor testing (`MOBILE_TESTING.md`), `/now?admin` re-auth,
  hitting `/.netlify/functions/*`, and any deploy. Skip them; the morning
  review covers manual checks. `npm run build` plus tests is the bar tonight.
- Heads Up deck sharing: bump `SHARE_VERSION` in `deckShare.js` on any
  incompatible URL-format change. Sounds stay wav/mp3 (Safari can't decode
  ogg/flac).
- Static pages stay zero-JS `.astro`. Use `client:load` or `client:only`
  islands only where a spec needs interactivity. Dark mode via `dark:`
  utilities; check both themes.
- Blog frontmatter is `name`, `datePublished`, `author`, `slug`. Use plain
  markdown links in MDX.
- Don't commit `dist/`.

## Reviewer focus

- **designer**: works at phone width and in light and dark mode; matches
  existing pages and the Poppins/Tailwind look; `/headsup` stays chrome-free
  and usable one-handed; mini-apps in `public/` keep their own look.
- **domain-expert**: Netlify Functions V2 conventions (`Response` objects,
  key-gated writes via `TRACKER_KEY`, public reads); the Blobs store and key
  names; token refresh behavior in `lib/trakt-tokens.js`; existing saved data
  (localStorage keys like `ppd-book`, custom decks, game progress blobs) must
  keep loading.
- **performance**: client JS shipped by static pages (should stay zero),
  island hydration choice, bundle size, function cold-start and sync-timeout
  limits (the soundtrack flow is split in two for that reason), upstream cache
  use (Steam is cached 10 minutes).
