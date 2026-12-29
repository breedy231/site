// Pure round rules for Heads Up: the reducer (phases, scoring, pause, time
// up) and the per-deck best-score rule. No React, no DOM, no storage.

export const initialState = {
  phase: "category", // category | ready | countdown | playing | finished
  deck: null,
  remaining: [],
  currentWord: "",
  results: [],
  paused: false,
  pauseReason: null, // "user" | "rotate" | "hidden"
}

export function reducer(state, action) {
  switch (action.type) {
    case "SELECT_DECK":
      return { ...initialState, phase: "ready", deck: action.deck }
    case "BACK":
      return initialState
    case "START_COUNTDOWN":
      // action.words is pre-shuffled at the dispatch site (reducers stay pure)
      return {
        ...state,
        phase: "countdown",
        currentWord: action.words[0],
        remaining: action.words.slice(1),
        results: [],
        paused: false,
        pauseReason: null,
      }
    case "COUNTDOWN_DONE":
      return state.phase === "countdown"
        ? { ...state, phase: "playing" }
        : state
    case "MARK": {
      if (state.phase !== "playing" || state.paused) return state
      // record the current card before checking exhaustion, so the last
      // card of a deck is always scored
      const results = [
        ...state.results,
        { word: state.currentWord, correct: action.correct },
      ]
      if (state.remaining.length === 0) {
        return { ...state, results, currentWord: "", phase: "finished" }
      }
      return {
        ...state,
        results,
        currentWord: state.remaining[0],
        remaining: state.remaining.slice(1),
      }
    }
    case "PAUSE":
      if (state.phase !== "playing") return state
      if (!state.paused) {
        return { ...state, paused: true, pauseReason: action.reason || "user" }
      }
      // Already paused: the only change is that leaving the page turns a
      // rotate pause into a hidden one, so turning the phone cannot resume
      // the round while nobody is looking. A hidden pause never goes back
      // to rotate here (see AWAIT_LANDSCAPE) and a user pause never changes.
      return state.pauseReason === "rotate" && action.reason === "hidden"
        ? { ...state, pauseReason: "hidden" }
        : state
    case "AWAIT_LANDSCAPE":
      // Resume was tapped for a hidden pause while the phone is still
      // upright: wait for landscape (the rotate pause) instead of resuming.
      return state.phase === "playing" &&
        state.paused &&
        state.pauseReason === "hidden"
        ? { ...state, pauseReason: "rotate" }
        : state
    case "RESUME":
      return { ...state, paused: false, pauseReason: null }
    case "TIME_UP":
      return state.phase === "playing"
        ? { ...state, phase: "finished", paused: false, pauseReason: null }
        : state
    case "PLAY_AGAIN":
      return {
        ...state,
        phase: "ready",
        remaining: [],
        currentWord: "",
        results: [],
        paused: false,
        pauseReason: null,
      }
    default:
      return state
  }
}

// Should the round pause because the page was hidden (call, locked phone,
// another app)? Only a playing round: not before it starts, not once it is
// over. A running round pauses; a round paused by rotating is marked hidden so
// rotating back cannot resume it. A user pause or a hidden pause stays as is.
export function shouldPauseForHidden({ phase, paused, pauseReason }, hidden) {
  return hidden && phase === "playing" && (!paused || pauseReason === "rotate")
}

// Round score: correct count minus passed count.
export function roundScore(results) {
  const correct = results.filter(r => r.correct).length
  return correct - (results.length - correct)
}

// Every word the player was shown: each marked card, plus the card still on
// screen (empty once the last card is marked). Used for "Now Trending" so
// words already seen are not dealt again, whether the round finished or was
// quit.
export function seenWords({ results, currentWord }) {
  const words = results.map(r => r.word)
  if (currentWord) words.push(currentWord)
  return words
}

// Compare a finished round's score with the stored best for the deck
// (`previous` is null when there is none).
export function bestUpdate(previous, score) {
  const shouldSave = previous == null || score > previous
  return {
    best: shouldSave ? score : previous,
    isNewBest: previous != null && score > previous,
    shouldSave,
  }
}
