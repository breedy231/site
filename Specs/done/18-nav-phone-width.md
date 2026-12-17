# 18: Site nav: fit the screen at phone width (390px)

## Goal

At 390px wide the top navigation (`About // Blog // Now // Portfolio`) runs
off the right edge and "Portfolio" is cut off. Make the links wrap onto a
second line (or otherwise fit) so nothing is cut off at 320px to 599px, in
both light and dark mode.

Surface: Astro layout CSS only (`src/layouts/BaseLayout.astro`, the scoped
`<style>` block at the bottom). Static page, must stay zero-JS (the only
island in the nav is the existing `ThemeToggle`; do not add another).

## Cause (checked in the code, not in a browser)

Below 600px `.nav-container` becomes a column and `.nav-link-item` text is
20px. `.nav-right` is a flex row holding `ThemeToggle` plus the `<nav>`, with
`margin-left: auto` and `gap: 1rem`. `.nav-links` is `display: flex` with no
`flex-wrap`, so its seven `<li>` items (four links, three `//` dividers, each
with `padding-right: 0.5rem`) can never shrink below their combined width.
Rough sum with Poppins at 20px: about 290px of links and dividers, plus the
toggle (about 40px) and the gap, which is more than the 358px left after the
page's `px-4`. The row overflows on the right. If you find the cause is
different when you read the CSS, say so in the commit message.

## Scope

In:

- `BaseLayout.astro` `<style>`: in the existing `@media (max-width: 599px)`
  rules, let the nav fit. Suggested: `.nav-right` gets `flex-wrap: wrap` and
  `margin-left: 0` with `justify-content: space-between`; `.nav-links` gets
  `flex-wrap: wrap` and `row-gap: 0.25rem`. Any approach is fine if the four
  links stay in order, stay tappable (at least 44px high touch area is nice
  but not required), and nothing overflows horizontally.
- Desktop (600px and up) must look exactly as today: do not touch the
  non-media rules except to add a property that has no effect there.
- Keep the red `//` dividers (`.divider`, `#da300f`). If wrapping would leave
  a `//` dangling at the start or end of a line, it is acceptable to hide the
  dividers below 600px instead (`display: none` on their `li`s) and rely on
  spacing; pick one and note it in the commit message.

Out:

- Other layouts (`GameLayout`, `TrackerLayout` have no site nav), page
  content, `ThemeToggle`, Tailwind config, adding a hamburger menu.

## Tests

None can run (no DOM, no browser tonight). Do not add a test that greps CSS.

## Done when

- `npm run build` and `npm test` pass; `npx prettier --check
src/layouts/BaseLayout.astro` passes.
- In `NIGHT_TODOS.md` add one line: "src/layouts/BaseLayout.astro nav: check
  at 390px and 320px, light and dark, in the morning (night agent could not
  look)."
