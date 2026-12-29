// Custom decks the player creates in-session, persisted to localStorage.
// Deck shape matches built-in decks plus a `custom: true` marker:
// { id: "custom-<timestamp>", title, emoji: "✏️", words, custom: true }
// The timestamp is bumped when needed so ids are unique.
const STORAGE_KEY = "headsupCustomDecks"

export const MIN_DECK_WORDS = 5
export const MAX_TITLE_LENGTH = 40

function isNonEmptyString(value) {
  return typeof value === "string" && value !== ""
}

// Saved data is untouched user data and may be damaged (hand-edited, older
// builds, partial writes). Anything the picker would crash on is skipped.
function isValidDeck(deck) {
  return (
    typeof deck === "object" &&
    deck !== null &&
    !Array.isArray(deck) &&
    isNonEmptyString(deck.id) &&
    isNonEmptyString(deck.title) &&
    Array.isArray(deck.words) &&
    deck.words.every(word => typeof word === "string")
  )
}

// Never throws. Invalid entries are dropped from the result only; storage is
// not rewritten here (the next save writes back just the valid decks).
export function loadCustomDecks() {
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    if (!stored) return []
    const parsed = JSON.parse(stored)
    return Array.isArray(parsed) ? parsed.filter(isValidDeck) : []
  } catch {
    return []
  }
}

// True if the stored text holds something loadCustomDecks would leave out:
// not JSON, not a list, or a list with an entry that fails isValidDeck.
// Nothing stored (null or "") is not damage.
function isDamaged(text) {
  if (!text) return false
  try {
    const parsed = JSON.parse(text)
    return !Array.isArray(parsed) || !parsed.every(isValidDeck)
  } catch {
    return true
  }
}

// Never throws. Returns true if the decks were stored, false if the browser
// refused (storage full or blocked) so callers can tell the player.
// A save writes back only the valid decks, so if the stored text holds
// anything the game could not read, it is first kept as-is under
// `headsupCustomDecks-damaged-<ms>` (never over an older copy). If the copy
// cannot be stored, nothing is written; if the decks cannot be written, the
// new copy is removed again so a retry on a full phone adds no more.
function saveCustomDecks(decks) {
  let copyKey = null
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    if (isDamaged(stored)) {
      let stamp = Date.now()
      while (localStorage.getItem(`${STORAGE_KEY}-damaged-${stamp}`) !== null)
        stamp++
      copyKey = `${STORAGE_KEY}-damaged-${stamp}`
      localStorage.setItem(copyKey, stored)
    }
  } catch {
    return false
  }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(decks))
    return true
  } catch {
    if (copyKey !== null) {
      try {
        localStorage.removeItem(copyKey)
      } catch {
        // Nothing more to do; the original is still in place.
      }
    }
    return false
  }
}

// title: string, words: array of already-trimmed, deduped word strings
// Returns the deck, or null if it could not be stored.
export function createCustomDeck(title, words) {
  const existing = loadCustomDecks()
  // Two saves in the same millisecond must not share an id (delete and the
  // picker's list key use it), so bump the number until it is free.
  let stamp = Date.now()
  while (existing.some(other => other.id === "custom-" + stamp)) stamp++
  const deck = {
    id: "custom-" + stamp,
    title,
    emoji: "✏️",
    words,
    custom: true,
  }
  return saveCustomDecks([...existing, deck]) ? deck : null
}

// Returns the decks really stored afterwards, plus whether the delete took:
// `deleted` is false if a deck with that id is still stored (the browser
// refused the write), so callers can tell the player. An id that was never
// stored counts as deleted.
export function tryDeleteCustomDeck(id) {
  saveCustomDecks(loadCustomDecks().filter(deck => deck.id !== id))
  const decks = loadCustomDecks()
  return { decks, deleted: !decks.some(deck => deck.id === id) }
}

// Returns the decks really stored afterwards, so a delete that could not be
// saved doesn't hide a deck that comes back on the next load.
export function deleteCustomDeck(id) {
  return tryDeleteCustomDeck(id).decks
}

// Picks a title that doesn't clash (case-insensitively) with any deck in
// `decks`: "Pub Quiz" → "Pub Quiz (2)" → "Pub Quiz (3)"…, trimming the base
// so the suffixed title still fits MAX_TITLE_LENGTH.
export function uniqueDeckTitle(title, decks) {
  const taken = new Set(decks.map(deck => deck.title.toLowerCase()))
  if (!taken.has(title.toLowerCase())) return title
  for (let n = 2; ; n++) {
    const suffix = ` (${n})`
    const base = title.slice(0, MAX_TITLE_LENGTH - suffix.length).trimEnd()
    const candidate = base + suffix
    if (!taken.has(candidate.toLowerCase())) return candidate
  }
}

// Saves a deck received via a share link. Re-opening the same link doesn't
// pile up copies: an identical deck (same title and words) is returned as-is.
// `deck` is null if a new deck could not be stored.
export function importCustomDeck(title, words) {
  const decks = loadCustomDecks()
  const existing = decks.find(
    deck =>
      deck.title.toLowerCase() === title.toLowerCase() &&
      deck.words.length === words.length &&
      deck.words.every((word, index) => word === words[index]),
  )
  if (existing) return { deck: existing, alreadySaved: true }
  const deck = createCustomDeck(uniqueDeckTitle(title, decks), words)
  return { deck, alreadySaved: false }
}
