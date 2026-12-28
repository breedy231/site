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
      return state.phase === "playing" && !state.paused
        ? { ...state, paused: true, pauseReason: action.reason || "user" }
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
// another app)? Only a running round: not before it starts, not once it is
// over, and not if it is already paused (a user or rotate pause stays as is).
export function shouldPauseForHidden({ phase, paused }, hidden) {
  return hidden && phase === "playing" && !paused
}

// Round score: correct count minus passed count.
export function roundScore(results) {
  const correct = results.filter(r => r.correct).length
  return correct - (results.length - correct)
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
