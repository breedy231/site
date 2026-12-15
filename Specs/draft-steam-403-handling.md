# DRAFT: what should Steam do on a 403?

**Question for Brendan:** when Steam answers 403, do you want (a) a visible
error so you notice a revoked or wrong `STEAM_API_KEY`, or (b) the current
quiet "profile is private" warning? The agent cannot tell the two apart
offline.

Two open items from `NIGHT_TODOS.md`, both pinned as-is in
`lib/steam.test.js`:

1. `steam.js` `fetchAchievements`: 401/403 from GetPlayerAchievements is
   reported as "private profile". Steam also answers 403 for a bad or revoked
   key, which would be hidden as a warning. Option: when GetOwnedGames or
   GetRecentlyPlayedGames (same key, no per-game privacy) also answers
   403 in the same request, treat it as a key problem (502, logged) instead
   of a warning.
2. `steam.js` GetRecentlyPlayedGames: a 403 throws (502, or the stale
   cache) although the file header says private profiles are not an error.
   Decide whether a private profile should give empty playtime plus a
   warning there too.

With an answer, the spec is small: change the two branches, flip the pinned
tests in `lib/steam.test.js`, delete the two NIGHT_TODOS lines.
