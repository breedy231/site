# 11: Pages per day: days-left maths must not break across a clock change

## Goal

`public/pages-per-day/index.html` works out `daysLeft` in `calc()` with
`Math.ceil((end - now) / 86400000)`, where `now` is local midnight today and
`end` is local midnight on the deadline. When the clock goes back between the
two dates the gap is 24 hours longer by one hour, and `ceil` rounds up to one
day too many. Checked with `TZ=America/Chicago` in node: today
2026-10-30, deadline 2026-11-06 gives 8 days (should be 7), so the "pg/day"
answer is too low. The same file sets the date input's minimum with
`today.toISOString().split('T')[0]` (line 323); east of UTC, local midnight
is still "yesterday" in UTC (`TZ=Asia/Tokyo`, 2026-12-12 gives 2026-12-11),
so the picker allows yesterday as a deadline. Fix both with plain calendar
dates.

Surface: `public/` mini-app (plain HTML/JS, served as-is, no build step). Prove
it offline with vitest by running the extracted functions under chosen time
zones.

## Scope

In:

- In the inline script that holds `calc()` (the second `<script>`, starts near
  line 301), add two small functions above `calc()`, wrapped in comment
  markers so a test can find them: `// ppd:begin` ... `// ppd:end`.
  - `ymdLocal(date)`: `YYYY-MM-DD` from `getFullYear/getMonth/getDate`
    (local fields, zero padded).
  - `daysLeftUntil(now, deadlineYmd)`: whole calendar days from `now`'s local
    date to `deadlineYmd`, computed with `Date.UTC(y, m - 1, d)` on both sides
    and `Math.round(diff / 86400000)`. No `ceil`, no local `Date` subtraction.
- Use them: `deadlineInput.min = ymdLocal(new Date())`, and
  `const daysLeft = daysLeftUntil(new Date(), deadlineInput.value)`.
  `calc()` already returns early when the deadline is empty. Everything else
  in the file stays as is (no restyle, no other edits).
- New `netlify/functions/lib/pages-per-day.test.js` (name it that so it runs
  with the others; it reads `../../../public/pages-per-day/index.html`,
  slices between the two markers, and builds the functions with `new
Function(code + "; return { ymdLocal, daysLeftUntil }")()`). Set
  `process.env.TZ` inside each test (checked: vitest picks up the change at
  runtime).

Out:

- Any other behaviour of the page, the soundtrack section, the localStorage
  keys (`ppd-book`), markup or styles.

## Behaviour

| zone and dates (now to deadline)                     | wanted                                               |
| ---------------------------------------------------- | ---------------------------------------------------- |
| `America/Chicago`, 2026-10-30 10:00 to 2026-11-06    | 7 (was 8)                                            |
| `America/Chicago`, 2026-03-04 to 2026-03-11 (spring) | 7                                                    |
| `America/Chicago`, today to tomorrow                 | 1                                                    |
| `America/Chicago`, today to today                    | 0 (page already shows "deadline has already passed") |
| `America/Chicago`, deadline yesterday                | -1                                                   |
| `Asia/Tokyo`, now 2026-12-12 10:00 local             | `ymdLocal` is `2026-12-12`                           |
| `America/Chicago`, now 2026-12-12 23:30 local        | `ymdLocal` is `2026-12-12`                           |

## Done when

- The first row and the Tokyo row fail with the old formulas and pass with the
  new ones (state in the commit message how you checked this).
- `npm run build` and `npm test` pass; `npx prettier --check` passes on the
  new test file (do not run Prettier on the HTML file).
- Daytime check for the commit message: open `/pages-per-day/`, enter a
  book and a deadline, confirm the numbers look right.
