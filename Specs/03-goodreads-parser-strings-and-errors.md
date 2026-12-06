# 03: Goodreads feed: testable parser, string fields, clear upstream errors

## Goal

`netlify/functions/goodreads.js` feeds the "Reading" section of `/now`. The
XML-to-JSON mapping sits inside the handler with no tests, the parser turns
numeric-looking text into numbers, and an upstream error page surfaces as a
`TypeError`. Extract the mapping, test it, fix both.

Surface: Netlify function. Not touched by PR #305. No UI change
(`src/components/NowPage.jsx` and `mediaDisplay.jsx` stay as they are).

## Current behaviour (parser output verified 2026-12-06)

- `new XMLParser()` coerces values: a book titled `1984` comes out as the
  number `1984`, `<book_published>1949</book_published>` as the number
  `1949`, an author named `07` as `7`. `mediaDisplay.jsx` declares
  `title` and `publishedYear` as strings.
- Neither `fetch` result is checked with `.ok`. When Goodreads answers with
  an HTML error or sign-in page, `parser.parse(html).rss` is `undefined`,
  the code throws a `TypeError`, and the log says nothing about the status.
- One item comes back as an object, several as an array, none as a missing
  key; the handler deals with all three inline.

## Wanted behaviour

- New `netlify/functions/lib/goodreads.js` exporting `parseShelf(xml)` →
  array of `{ title, author, link, imageUrl, publishedYear, dateRead }`
  (empty array for a feed with no items) that throws a clear `Error` when
  the document is not an RSS feed.
- Every field is a string (or `null` when the tag is absent or empty). Turn
  off value coercion in the parser (`parseTagValue: false`); trim text.
  `"1984"` stays `"1984"`, `"007"` stays `"007"`.
- Handler: if either response is not `ok`, or either body is not RSS, log
  the shelf and status and answer 502 with the same body the 500 uses today:
  `{ message: "Failed to fetch Goodreads data" }`.
  Other unexpected errors keep the existing 500.
- Success response shape is unchanged: `currentlyReading` is the first item
  of the currently-reading shelf or `null`, without `dateRead`;
  `recentlyRead` is the first three of the read shelf, with `dateRead`.
- Non-GET → 405, as today.

## Tests (new `netlify/functions/lib/goodreads.test.js`)

Hand-write small RSS fixtures as strings in the test (no network). Each
`<item>` needs only the tags the code reads: `title`, `author_name`, `link`,
`book_image_url`, `book_published`, `user_read_at`. Use CDATA on some values,
as Goodreads does.

- `parseShelf`: no items → `[]`; one item → array of one; five items → five,
  in order; numeric title and year stay strings (write this first, it fails
  today); empty `book_published` and `user_read_at` → `null`; CDATA and
  `&amp;` decode; HTML document → throws.
- Handler with `fetch` stubbed: both shelves OK → 200 with the shape above,
  at most three `recentlyRead`; empty currently-reading shelf →
  `currentlyReading: null`; one shelf 503 → 502; one shelf returns HTML with
  status 200 → 502; `fetch` rejects → 500; POST → 405.

## Out of scope

- Serving one shelf when the other fails, caching, the hard-coded user id.
- `lastfm.js` and `history.js`.

## Done when

- `npm run build` and `npm test` pass; `npx prettier --check` passes on the
  files you touched.
- The diff touches only `netlify/functions/goodreads.js` and the two new
  files in `netlify/functions/lib/`.
