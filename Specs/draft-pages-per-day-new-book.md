# Draft: pages per day, what carries over when you pick another book

Not ready for the night agent. It changes what is saved on the phone.

## Today (read, `public/pages-per-day/index.html`)

Picking a book from the lookup sets the title and author, and the page count if Open Library has one. Pages read,
percent and the deadline stay from the previous book, and without a page count so does the old total.

## Question

When you pick a book with a different title, what should be cleared?

1. Pages read and percent, and the old total if the new book has none. Keep the deadline.
2. All of those and the deadline.
3. Nothing.

Recommendation: option 1. The old progress is always wrong for a new book; a deadline is often still right.
