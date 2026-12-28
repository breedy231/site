# Draft: game tracker, removing an item you added

Not ready for the night agent. It deletes saved progress data.

## Today (read)

"Add an item" puts a custom item in the saved record. Nothing can remove or rename it (`games/progressEdits.js` has
`addCustom` only), so a typo stays for good and counts in the totals.

## Question

Should items you added have a remove button?

1. Yes, with a confirm. It removes the item and its tick, note and pin. Items from the game file cannot be removed.
2. No.

Recommendation: option 1. The server's daily copy covers a mistake.
