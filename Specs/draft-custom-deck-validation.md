# Draft: should saved custom decks with no words or a blank title be hidden?

## Question for the owner

Right now, if a saved Heads Up custom deck has zero words (`words: []`) or a
title that is only spaces, it still shows in the picker (for example as a deck
with "0 words"). Spec 28 only dropped decks that would crash the page. Should
the page now hide those decks too, so the picker only lists decks you can
actually play (at least 5 words, a real title)?

The catch: hiding is silent. A deck that is already saved on someone's phone
(yours, or one shared by link and saved) would disappear from the list, and
the next save of any deck would write the list back without it, deleting it for
good. If you say yes, I would also want to decide whether short decks (1 to 4
words) should go too, or only the empty ones.

## What the change would be (if yes)

In `src/components/headsup/customDecks.js` `isValidDeck` (line 15): require a
title that is not blank after trimming, and `words.length >= MIN_DECK_WORDS`
(or `>= 1`). Add rows to `customDecks.test.js`. Surface: pure module, no UI
change.

## Why it is not a ready spec

It changes what a visitor sees and can destroy saved data, so it is the
owner's call. Source: `NIGHT_TODOS.md` entry about `isValidDeck`.
