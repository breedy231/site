# 02: Language-tracker login: real constant-time compare, no crash without the secret

## Goal

`netlify/functions/auth.js` is the shared-password gate for `/lang`. Two
defects, and neither it nor `lib/auth-cookie.js` has a test
(`lib/progress.test.js` mocks the cookie module).

Surface: Netlify function + its lib. Not touched by PR #305. No UI change.
Do not edit `lib/tracker-key.js` (PR #305 changes it); copy its approach.

## Current behaviour

1. The comment says "Length-padded constant-time-ish compare" but the code
   is `password !== expected`, a plain string compare.
2. If `SITE_PASSWORD` is set but `SITE_AUTH_SECRET` is not, a correct
   password reaches `makeAuthCookie()`, which throws. The function crashes
   with a non-JSON 500 instead of the "Server not configured" answer it
   gives when `SITE_PASSWORD` is missing.

## Wanted behaviour

- Compare with `crypto.timingSafeEqual` in a way that does not return early
  on a length difference (for example compare SHA-256 digests of both
  values, or HMAC both with a per-request random key). Fix the comment to
  say what the code does.
- A non-string `password` (number, object, missing) → 401 "Incorrect
  password", as today.
- `SITE_PASSWORD` or `SITE_AUTH_SECRET` missing → POST answers
  `500 { error: "Server not configured" }`, checked before the password is
  compared. No cookie is set.
- GET keeps answering `200 { authed: <bool> }`; with no secret set it is
  `{ authed: false }` (already true, because `isAuthed` catches).
- Status codes, JSON shapes, cookie name and attributes do not change.
  Cookies issued before this change keep working.

## Tests

New `netlify/functions/lib/auth.test.js` (handler, real `auth-cookie.js`,
env set with `vi.stubEnv`) and `netlify/functions/lib/auth-cookie.test.js`.
Write the missing-secret test first; it must fail before the fix.

`auth.js`:

- GET without cookie → `{ authed: false }`; with a cookie from a successful
  POST → `{ authed: true }`.
- POST right password → 200, `Set-Cookie` has `lang_auth=`, `HttpOnly`,
  `Secure`, `SameSite=Strict`, `Path=/`, `Max-Age=2592000`.
- POST wrong password, wrong length, non-string, missing field → 401, no
  `Set-Cookie`.
- POST with invalid JSON → 400.
- Missing `SITE_PASSWORD` → 500; missing `SITE_AUTH_SECRET` → 500 JSON.
- PUT → 405.

`auth-cookie.js` (`isAuthed`, `makeAuthCookie`, `clearAuthCookie`):

- A fresh cookie verifies; it stops verifying once the clock passes its
  expiry (`vi.useFakeTimers` / `vi.setSystemTime`).
- Tampered expiry, tampered MAC, MAC of another length, no dot, empty value,
  a cookie signed with a different secret → false.
- Other cookies before and after `lang_auth` in the header do not matter.
- No `SITE_AUTH_SECRET` → `isAuthed` is false, does not throw.

## Out of scope

- Rate limiting, lockout, logout UI, changing the cookie format.
- `progress.js` and `public/lang/`.

## Done when

- `npm run build` and `npm test` pass; `npx prettier --check` passes on the
  files you touched.
- The diff touches only `netlify/functions/auth.js`, optionally
  `lib/auth-cookie.js`, and the two new test files.
