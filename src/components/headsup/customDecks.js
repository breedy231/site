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

// Never throws. Returns true if the decks were stored, false if the browser
// refused (storage full or blocked) so callers can tell the player.
function saveCustomDecks(decks) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(decks))
    return true
  } catch {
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

// Returns the decks really stored afterwards, so a delete that could not be
// saved doesn't hide a deck that comes back on the next load.
export function deleteCustomDeck(id) {
  const decks = loadCustomDecks().filter(deck => deck.id !== id)
  saveCustomDecks(decks)
  return loadCustomDecks()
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
