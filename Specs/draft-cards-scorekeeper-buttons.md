# Draft: cards, can one tap on "Cancel" throw a score away?

Not ready for the night agent. It was asked in the 2026-12-28 night report and has no answer yet.

## Today (read, `src/components/CardGames.jsx`)

Since spec 66 the running score is saved. "Cancel", right under "Record win to leaderboard", deletes it in one tap.

## Question

What should happen on "Cancel" when a score is on the board?

1. Ask first ("Clear this score?"). With 0 to 0, close without asking.
2. Rename it "Clear score", no question.
3. Leave it.

Recommendation: option 1. A slip costs the whole game, and "Reset leaderboard" already asks.
