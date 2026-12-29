# 82: type-check the JavaScript

## Goal

The site has over 100 JavaScript files in `src/` and `netlify/functions/`. ESLint and Prettier run on them,
but nothing checks types. Turn on TypeScript's checker for plain JavaScript (`checkJs`). `typescript` and
`@types/node` are already dev dependencies, so do not touch dependencies or the lockfile.

Surface: tooling, plus JSDoc in React islands and Netlify functions. Nothing visible changes.

## In scope

1. `tsconfig.json` in the root: extends `astro/tsconfigs/base`, with `allowJs`, `checkJs`, `noEmit`,
   `strict: false`, `jsx: "react-jsx"`, `jsxImportSource: "react"`. Include `src` (`js`, `jsx`, `ts`) and
   `netlify` (`js`, `mjs`), and `.astro/types.d.ts`. Exclude tests, `dist` and `public`.
   Astro and Vite read this file too: `npm run build` and `npm test` passed with it on 2026-12-28.
2. Script `"typecheck": "tsc"`. It may assume `npm run build` ran first (that writes `.astro/types.d.ts`).
3. Fix the errors: 28 on 2026-12-28. The groups:
   - 11 are `import.meta.env` or `astro:content`: a `src/env.d.ts` with
     `/// <reference types="astro/client" />` should clear them.
   - Browser features TypeScript does not know (`webkitAudioContext`, `navigator.audioSession`,
     `DeviceMotionEvent.requestPermission`, `screen.orientation.lock`): declare them once in a `.d.ts` file.
   - The rest: vague JSDoc, `{}` defaults, `event.target` types, a missing optional prop (`onReauth`).
4. Add `npm run typecheck` to the check list in `NIGHT_SHIFT.md`, after the build. CI already runs it once
   the script exists.
5. In `.github/workflows/main.yml`, remove `--if-present` and the "Does nothing until" comment from the
   Type-check step, so CI fails if the script ever goes missing. This spec allows that one edit in `.github/`.

## Rules

- Types and comments only: no change in behavior. Every feature check in the code (`if (X.requestPermission)`)
  stays.
- No `@ts-nocheck`. `@ts-expect-error` or `any` only with a reason on the same line.
- A checker error that turns out to be a real bug: fix it with a test if it is small, else write it in
  `NIGHT_TODOS.md`. Say so in the commit message.

## Out of scope

`strict: true` (about 950 errors), test files (160 errors), `.astro` files, `public/` mini-apps, renaming
files to `.ts`.

## Done when

`npm run build`, `npm run typecheck` and `npm test` pass. A temporary wrong argument in
`src/components/games/progressSync.js` makes `npm run typecheck` fail (try it, then undo it).
