# Claude Code Project Notes

## Build System

- **Framework**: Astro 7 with React islands for interactive components
- **Build command**: `npm run build` (runs `astro build`, outputs to `dist/`)
- **Dev server**: `npm run dev` (runs `astro dev` on port 4321)
- **Static assets**: `public/` directory (served as-is by Astro, tracked in git)
- **Build output**: `dist/` directory (gitignored)
- **Package manager**: npm (not yarn)

## Architecture

### Astro + React Islands

- Static pages (homepage, 404, blog) are `.astro` files — zero JS shipped to client
- Interactive pages use React components as Astro islands:
  - `client:load` — hydrates on page load (e.g., NowPage)
  - `client:only="react"` — renders only on client, no SSR (e.g., HeadsUpGame, MotionTest, OAuthCallback)
- Base layout: `src/layouts/BaseLayout.astro`
- Game layout: `src/layouts/GameLayout.astro` — chrome-free (no nav), 100dvh,
  no-zoom viewport; used by `/headsup`

### Key Files

| File                           | Purpose                                                         |
| ------------------------------ | --------------------------------------------------------------- |
| `astro.config.mjs`             | Astro config with React, MDX, Netlify, Sitemap integrations     |
| `src/layouts/BaseLayout.astro` | Shared layout with nav, theme toggle, dark mode script          |
| `src/styles/global.css`        | Tailwind v4 entry point, fonts, dark mode, body styles          |
| `src/content.config.ts`        | Blog content collection schema                                  |
| `src/components/*.jsx`         | React island components                                         |
| `src/components/headsup/`      | Heads Up game (reducer orchestrator, screens, WebAudio)         |
| `src/hooks/`                   | Shared hooks: tilt controls, round timer, wake lock, fullscreen |
| `netlify.toml`                 | Build config, API redirects, function paths                     |

### Pages

| Route              | File                              | Type                                                   |
| ------------------ | --------------------------------- | ------------------------------------------------------ |
| `/`                | `src/pages/index.astro`           | Static                                                 |
| `/404`             | `src/pages/404.astro`             | Static                                                 |
| `/blog`            | `src/pages/blog/index.astro`      | Static (content collection)                            |
| `/blog/[slug]`     | `src/pages/blog/[slug].astro`     | Static (content collection)                            |
| `/responsive-test` | `src/pages/responsive-test.astro` | Static                                                 |
| `/now`             | `src/pages/now.astro`             | React island (`NowPage.jsx`)                           |
| `/headsup`         | `src/pages/headsup.astro`         | React island (`headsup/HeadsUpGame.jsx`, `GameLayout`) |
| `/motion-test`     | `src/pages/motion-test.astro`     | React island (`MotionTest.jsx`)                        |
| `/callback/oauth`  | `src/pages/callback/oauth.astro`  | React island (`OAuthCallback.jsx`)                     |
| `/games`           | `src/pages/games/index.astro`     | Static (games content collection)                      |
| `/games/[slug]`    | `src/pages/games/[slug].astro`    | React island (`games/GameTracker.jsx`)                 |

### Heads Up game notes

- Tilt detection: `src/hooks/useTiltControls.js` (devicemotion gravity-vector
  pitch; tuning constants in `TILT_TUNING` at the top of the file)
- `/motion-test` is a diagnostic harness over the same hook
- `/headsup?debug` shows an in-game overlay (pitch, arm state, audio state)
- Sounds: `src/components/headsup/sounds.js` (WebAudio), assets in
  `public/sounds/` (wav/mp3 only — Safari can't decode ogg/flac)
- Sensor APIs need HTTPS: test on-device via `npx netlify dev --live` or a
  branch deploy (see `MOBILE_TESTING.md`)
- Custom decks live in localStorage (`src/components/headsup/customDecks.js`).
  A save that would drop unreadable saved text first keeps the exact text
  under `headsupCustomDecks-damaged-<ms>` (no restore screen; copies stay).
  Sharing is backend-free: `deckShare.js` encodes a deck into the URL
  fragment (`/headsup#deck=<version><codec>.<base64url>`, deflate-raw via
  CompressionStream with a plain-JSON fallback); opening the link prompts
  to import. Bump `SHARE_VERSION` on any incompatible format change.

### Game tracker notes

- `/games` lists every game; `/games/<slug>` is the tracker (`src/components/games/`).
- Adding a game = one YAML in `src/content/games/` (schema in `src/content.config.ts`,
  which rejects unknown kinds, duplicate ids, and bad `route` ids).
- Never rename an item id (saved ticks/notes are keyed by it); add every new id to
  `src/content/games/saved-ids.json` (`npm test` and CI fail if it disagrees with the YAML).
- YAML holds the definition only: `regions → items` (`id`, `kind`, `name`, `hint`,
  optional `steam`), optional `kinds` (label + color from `kinds.js`, merged over
  boss/quest/item/area), `notes` (markdown, rendered at build time), `route`.
- Look: `theme:` (`plain` / `visor` / `erdtree`, CSS vars in
  `src/styles/game-themes.css`) and `hud:` (`inventory` = one kind as a lit/dim
  tile grid with `groups` + `order`; `counters` = per-kind `bar`/`pips`/`slots`).
  Items can set `icon` (tile code) and `group`. Default view is the sparse
  **visor**: two `hud.readouts` vitals, sync lights, the objective's area
  (tinted by `regions[].accent`), the objective with "Objective complete",
  next `route` waypoints, field notes on demand. `#log` (`hud.logLabel`) opens
  the logbook: inventory → counters → area cards → detail lists.
  `footnote` prints small text under the visor. Themed games (visor/erdtree)
  render full-bleed via `src/layouts/TrackerLayout.astro` (no site nav);
  `plain` stays in BaseLayout. Counters/readouts can take `stat` + `max` to
  show a typed number (e.g. missile capacity) instead of counting ticks.
  Astro dev caches content: restart `astro dev` (or build) after YAML edits.
- Progress (done, pin, stats, per-item notes) lives in the `game-tracker` blob.
  Read it with `GET /api/game-progress?game=<slug>` (public).
  Every save stamps a server-side `updatedAt` on the blob; `/now` uses it
  (`src/components/games/playing.js` + `pickPlayingGame`) for the "Playing" card: the game
  changed most recently, if within 30 days. Steam is not consulted there.
- Saving (`progressSync.js`): one save in flight at a time; a failed save
  (network, 5xx, 429, or no answer in 15 s) is retried after 5 s, 15 s, then
  every 60 s; 400/413/401 are not retried on a timer. Page hide sends unsaved
  state with `keepalive` (not over 60,000 bytes); `online` and the page
  becoming visible call `retryNow()`.
- Two devices: each save sends `X-Base-Updated-At` (the `updatedAt` it started from). On a
  409 the page takes the server's record, puts its unsent edits on top (its change wins) and saves again.
- "Next up" = pinned item, else the first undone `route` id, else the first
  undone item on the page.
- **"I'm stuck, what next?" workflow:** GET the progress blob first. Then update
  that game's `notes` (tips for where they're stuck) and `route` (the next few
  item ids), and ship it like any other change. Notes are rendered unsanitized, so
  write plain markdown and never paste in raw HTML.

## Serverless Functions

All functions in `netlify/functions/` use modern Netlify Functions V2 format:

1. **history.js** - Trakt watch history with automatic token refresh via Netlify Blobs
2. **goodreads.js** - Goodreads shelf widgets for `/now`. Saves the last good answer in Blobs (store `now-cache`, key `goodreads`); if Goodreads fails it serves that with `stale: true` (up to 30 days old), else 502/500
3. **listening.js** - listening summary pushed from the home Plex server (Blobs; see the file header)
4. **trakt-token.js** - OAuth token exchange (persists tokens to Blobs)
5. **lib/trakt-tokens.js** - Shared module for token storage, retrieval, and refresh
6. **game-progress.js** - Per-game checklist progress store (Netlify Blobs), public reads, key-gated writes
7. **reading-soundtrack.js** - Book -> lyrics-free Spotify playlist. `?step=picks` (Wikipedia description + Claude Haiku 5.5 picks instrumental albums), then `?step=build` (Spotify search + create/replace private playlist "Reading: <Title>"). Split in two so each call fits the sync timeout. Public GET of cached results; POSTs key-gated by `TRACKER_KEY`. Logic in `lib/soundtrack.js` + `lib/spotify.js`. UI: "Reading soundtrack" section at the bottom of the static `public/pages-per-day/index.html` (plain JS; uses the book saved in `localStorage["ppd-book"]`; only shows on a device with the tracker key, `?admin` shows the unlock field).
8. **spotify-auth.js** - One-time Spotify connect (key-gated POST returns the authorize URL; GET is the OAuth callback). Tokens in Blobs store `reading-soundtrack`.
9. **steam.js** - Steam achievements + playtime for one `appid`, cached 10 min in Blobs (`steam:<appid>` in the `game-tracker` store). `?refresh=1` bypasses the cache. Private profiles return 200 with empty `achievements` and a `warning`; upstream failures serve stale cache, else 502.
10. **Progress backups** (`lib/progress-backups.js`, no endpoint) - `game-progress.js` and `progress.js` copy the stored record into Blobs store `progress-backups` just before a save overwrites it: key `<kind>/<key>/YYYY-MM-DD` (UTC day, e.g. `game/elden-ring/...`, `lang/spanish/...`), one copy per day (the state before that day's first save), about 30 kept. Never fails the save. Both functions can also list, read and restore the copies (no UI; the owner calls them by hand). Game requests need the write key (`X-Tracker-Key`); lang ones use the login cookie, and `?plan=<slug>` replaces `?game=<slug>`:
    - `GET /api/game-progress?game=<slug>&backups=1` -> `{ backups: [name, ...] }`, newest first
    - `GET /api/game-progress?game=<slug>&backup=<name>` -> that copy, or 404 `No such backup`
    - `POST /api/game-progress?game=<slug>&restore=<name>` -> `{ restored: <name> }` (reads no body)
    - A name is a UTC day, `YYYY-MM-DD` (a save after 6 pm Central in winter, 7 pm in summer, is stored under tomorrow's date), or `YYYY-MM-DD-before-restore-<ms>`. Anything else is 400 `Bad backup name`.
    - A restore first saves the current record as `<today>-before-restore-<ms>` (so a restore can be undone by restoring that name), then saves the copy through the function's own `sanitize` (games get a fresh `updatedAt`). It stops with 500 if that safety copy cannot be saved. Before-restore copies count toward the 30 and are pruned only by the next day's first save, oldest first.
    - **After a restore, reload every open tracker tab.** An old tab still holds the old state and can save over the restore.

### Function Format

- Use modern ES module syntax: `export default async function handler(req) {}`
- Return `new Response(JSON.stringify(data), { status, headers })`
- Access request headers with `req.headers.get("header-name")`
- Use `process.env.VARIABLE_NAME` for environment variables

## Blog (Content Collections)

Blog posts live in `blog/*.mdx` and are loaded via Astro content collections.

- Schema defined in `src/content.config.ts`
- Frontmatter: `name`, `datePublished`, `author`, `slug`, `description` (search and link previews)
- Use standard markdown links (not Gatsby `<Link>`) in MDX files
- Blog listing: `src/pages/blog/index.astro`
- Blog post: `src/pages/blog/[slug].astro`

## CSS & Styling (Tailwind v4)

### Architecture

The project uses **Tailwind CSS v4** via the `@tailwindcss/vite` plugin (configured in `astro.config.mjs`).

**Single entry point:** `src/styles/global.css`

```css
@import "tailwindcss";
@plugin "@tailwindcss/typography";
@custom-variant dark (&:where(.dark, .dark *));
```

- No `tailwind.config.js` — v4 uses CSS directives
- No `postcss.config.js` — Tailwind runs as a Vite plugin
- `@custom-variant dark` enables class-based dark mode (`.dark` on `<html>`)

### Dark Mode

- Inline `<script is:inline>` in `BaseLayout.astro` reads `localStorage` and sets `.dark` class before paint (prevents FOUC)
- `ThemeToggle.astro` (plain script, no React) toggles the class and persists to `localStorage`
- Tailwind `dark:` utilities work throughout

### Fonts

- Poppins Regular (400) and Bold (700), one `Poppins` family, loaded from `public/fonts/Poppins/`
  as Latin-only WOFF2. `/fonts/*` is cached for a year, so a changed font needs a new file name
- `@font-face` declarations in `src/styles/global.css`
- Preloaded via `<link rel="preload">` in `BaseLayout.astro`

## Environment Variables

### Netlify Functions (server-side, `process.env`)

```
TRAKT_CLIENT_ID=your_client_id          # Required: Trakt API headers
TRAKT_CLIENT_SECRET=your_client_secret   # Required: token refresh
TRAKT_ACCESS_TOKEN=your_access_token     # Seeds Blobs on first use
TRAKT_REFRESH_TOKEN=your_refresh_token   # Seeds Blobs on first use
TMDB_API_KEY=your_tmdb_key              # Optional: poster images
TRACKER_KEY=shared_write_secret         # Required: reading soundtrack POST auth
GAME_TRACKER_KEY=passphrase             # Game tracker PUT auth (falls back to TRACKER_KEY)
STEAM_API_KEY=your_steam_web_api_key    # Required: /api/steam (else 503)
STEAM_ID=your_64bit_steam_id            # Required: /api/steam (else 503)
ANTHROPIC_API_KEY=sk-ant-...            # Required: reading soundtrack picks (Claude Haiku)
SPOTIFY_CLIENT_ID=...                   # Required: reading soundtrack (Spotify dev app)
SPOTIFY_CLIENT_SECRET=...               # Required: reading soundtrack
SPOTIFY_REDIRECT_URI=...                # Optional: defaults to <origin>/api/spotify-auth
```

Steam achievement sync is opt-in per game: set `steam.appid` on the game YAML
and `steam: <apiname>` (or a list) on the items it should tick. Steam-confirmed
items render checked+disabled and are never written back to the progress blob.

### Client-side (Astro `import.meta.env`)

```
PUBLIC_TRAKT_CLIENT_ID=your_client_id   # Used in OAuth redirect URL on /now page
PUBLIC_CF_BEACON_TOKEN=your_cf_token    # Cloudflare Web Analytics beacon; only loads in prod builds when set
```

Note: Astro exposes only `PUBLIC_` prefixed vars to client code via `import.meta.env`.

### Important: Cloudflare / User-Agent

All Trakt API requests **must include a `User-Agent` header** or Cloudflare blocks them. Set to `brendanreed-site/1.0` in `history.js` and `lib/trakt-tokens.js`.

## OAuth Integration (Trakt)

### How It Works

1. Tokens seeded from env vars into Netlify Blobs on first request
2. Blobs becomes source of truth
3. Auto-refresh on 401: `history.js` detects expiry, refreshes, saves, retries
4. Manual re-auth: visit `/now?admin`, click Re-authenticate

### Files Involved

- `netlify/functions/lib/trakt-tokens.js` - Token storage/refresh
- `netlify/functions/history.js` - Watch history + auto-refresh
- `netlify/functions/trakt-token.js` - OAuth code exchange
- `src/components/NowPage.jsx` - Displays watch history
- `src/components/OAuthCallback.jsx` - OAuth callback handler

## Code Formatting

### Prettier Configuration (`.prettierrc`)

```json
{
  "arrowParens": "avoid",
  "semi": false,
  "plugins": ["prettier-plugin-astro", "prettier-plugin-tailwindcss"],
  "overrides": [{ "files": "*.astro", "options": { "parser": "astro" } }]
}
```

### Pre-commit Hooks

Husky + lint-staged:

- `*.{js,jsx,ts,tsx,json,md,astro}` → Prettier
- `*.{js,jsx,ts,tsx}` → ESLint

### Commands

```bash
npm run format          # Format all files
npm run build           # Build for production
npm test                # Unit tests (vitest, *.test.js next to the code)
npm run dev             # Start dev server (port 4321)
npx eslint src/ --fix   # Fix lint errors
```

## CI Pipeline

GitHub Actions (`.github/workflows/main.yml`):

- Runs on PRs and pushes to main
- Uses npm (not yarn)
- Auto-formats with Prettier and commits changes

## Testing the Now Page

1. Visit `/now`
2. Verify "Reading", "Watching", and "Listening" sections load
3. Check browser console for API errors

**Troubleshooting:**

- Watching unavailable → Check Netlify function logs
- Token refresh failed → Visit `/now?admin` and re-authenticate
- Cloudflare errors → Verify `User-Agent` header in API requests
- Images missing → Check `TMDB_API_KEY` env var
- Test refresh → `/.netlify/functions/history?force-refresh=true`
