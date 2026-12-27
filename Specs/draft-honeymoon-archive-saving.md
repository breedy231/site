# Draft: should the archived honeymoon plan still save?

Not ready for the night agent. It changes what the page does with saved progress.

## Today (read, `public/lang/honeymoon/index.html`)

The archived page still sends its whole state on every tap, without waiting for the server copy to load. A tap
in the first moments, or after a failed load, replaces the newer server record with the phone's old copy. It
did not get the fixes the Spanish page got. The server keeps one copy a day, so it can be restored by hand.

## Question

Options:

1. Make the archive read-only: it shows the saved marks and never sends.
2. Keep it editable, but send only after the server copy has loaded.
3. Leave it.

Recommendation: option 1. The trip is over, and the marks are history.
