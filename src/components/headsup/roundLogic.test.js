import { describe, expect, it } from "vitest"
import {
  bestUpdate,
  initialState,
  reducer,
  roundScore,
  seenWords,
  shouldPauseForHidden,
} from "./roundLogic"

const deck = { id: "movies", title: "Movies", words: ["a", "b", "c"] }

const playing = (overrides = {}) => ({
  ...initialState,
  phase: "playing",
  deck,
  currentWord: "a",
  remaining: ["b", "c"],
  ...overrides,
})

describe("reducer", () => {
  it("SELECT_DECK gives a clean ready state with the deck", () => {
    const dirty = playing({ results: [{ word: "x", correct: true }] })
    expect(reducer(dirty, { type: "SELECT_DECK", deck })).toEqual({
      ...initialState,
      phase: "ready",
      deck,
    })
  })

  it("BACK returns initialState", () => {
    expect(reducer(playing(), { type: "BACK" })).toBe(initialState)
  })

  it("START_COUNTDOWN deals the first word and queues the rest", () => {
    const ready = { ...initialState, phase: "ready", deck }
    const next = reducer(ready, {
      type: "START_COUNTDOWN",
      words: ["a", "b", "c"],
    })
    expect(next).toMatchObject({
      phase: "countdown",
      deck,
      currentWord: "a",
      remaining: ["b", "c"],
      results: [],
      paused: false,
      pauseReason: null,
    })
  })

  it("COUNTDOWN_DONE moves countdown to playing only", () => {
    const countdown = { ...initialState, phase: "countdown", deck }
    expect(reducer(countdown, { type: "COUNTDOWN_DONE" }).phase).toBe("playing")
    for (const phase of ["category", "ready", "playing", "finished"]) {
      const state = { ...initialState, phase }
      expect(reducer(state, { type: "COUNTDOWN_DONE" })).toBe(state)
    }
  })

  it("MARK outside playing returns the same state", () => {
    for (const phase of ["category", "ready", "countdown", "finished"]) {
      const state = playing({ phase })
      expect(reducer(state, { type: "MARK", correct: true })).toBe(state)
    }
  })

  it("MARK while paused returns the same state", () => {
    const state = playing({ paused: true, pauseReason: "user" })
    expect(reducer(state, { type: "MARK", correct: true })).toBe(state)
  })

  it("MARK while playing records the card and advances", () => {
    const next = reducer(playing(), { type: "MARK", correct: false })
    expect(next.results).toEqual([{ word: "a", correct: false }])
    expect(next.currentWord).toBe("b")
    expect(next.remaining).toEqual(["c"])
    expect(next.phase).toBe("playing")
  })

  it("MARK on the last card scores it and finishes", () => {
    const last = playing({
      currentWord: "c",
      remaining: [],
      results: [
        { word: "a", correct: true },
        { word: "b", correct: false },
      ],
    })
    const next = reducer(last, { type: "MARK", correct: true })
    expect(next.results).toEqual([
      { word: "a", correct: true },
      { word: "b", correct: false },
      { word: "c", correct: true },
    ])
    expect(next.currentWord).toBe("")
    expect(next.phase).toBe("finished")
  })

  it("MARK does not mutate the previous state", () => {
    const state = playing()
    reducer(state, { type: "MARK", correct: true })
    expect(state.results).toEqual([])
    expect(state.remaining).toEqual(["b", "c"])
  })

  it("PAUSE works while playing, defaulting the reason to user", () => {
    const next = reducer(playing(), { type: "PAUSE" })
    expect(next).toMatchObject({ paused: true, pauseReason: "user" })
    expect(
      reducer(playing(), { type: "PAUSE", reason: "rotate" }),
    ).toMatchObject({ paused: true, pauseReason: "rotate" })
  })

  it("PAUSE does nothing outside playing or when already paused", () => {
    const ready = { ...initialState, phase: "ready", deck }
    expect(reducer(ready, { type: "PAUSE" })).toBe(ready)
    const paused = playing({ paused: true, pauseReason: "rotate" })
    expect(reducer(paused, { type: "PAUSE", reason: "user" })).toBe(paused)
  })

  it("PAUSE with reason hidden sets it, and RESUME clears it", () => {
    const hidden = reducer(playing(), { type: "PAUSE", reason: "hidden" })
    expect(hidden).toMatchObject({ paused: true, pauseReason: "hidden" })
    expect(reducer(hidden, { type: "RESUME" })).toMatchObject({
      paused: false,
      pauseReason: null,
    })
  })

  it("a hidden PAUSE turns a rotate pause into a hidden one", () => {
    const rotated = playing({ paused: true, pauseReason: "rotate" })
    expect(reducer(rotated, { type: "PAUSE", reason: "hidden" })).toEqual({
      ...rotated,
      pauseReason: "hidden",
    })
  })

  it("a rotate PAUSE on a hidden pause changes nothing", () => {
    const hidden = playing({ paused: true, pauseReason: "hidden" })
    expect(reducer(hidden, { type: "PAUSE", reason: "rotate" })).toBe(hidden)
  })

  it("a user PAUSE or a default PAUSE never changes a paused round", () => {
    for (const pauseReason of ["user", "rotate", "hidden"]) {
      const paused = playing({ paused: true, pauseReason })
      expect(reducer(paused, { type: "PAUSE" })).toBe(paused)
      expect(reducer(paused, { type: "PAUSE", reason: "user" })).toBe(paused)
    }
  })

  it("a hidden PAUSE leaves a user or hidden pause as it is", () => {
    for (const pauseReason of ["user", "hidden"]) {
      const paused = playing({ paused: true, pauseReason })
      expect(reducer(paused, { type: "PAUSE", reason: "hidden" })).toBe(paused)
    }
  })

  it("AWAIT_LANDSCAPE turns a hidden pause into a rotate one", () => {
    const hidden = playing({ paused: true, pauseReason: "hidden" })
    expect(reducer(hidden, { type: "AWAIT_LANDSCAPE" })).toEqual({
      ...hidden,
      pauseReason: "rotate",
    })
  })

  it("AWAIT_LANDSCAPE does nothing otherwise", () => {
    const states = [
      playing(),
      playing({ paused: true, pauseReason: "user" }),
      playing({ paused: true, pauseReason: "rotate" }),
      { ...initialState, phase: "ready", deck },
      { ...initialState, phase: "finished", deck },
    ]
    for (const state of states) {
      expect(reducer(state, { type: "AWAIT_LANDSCAPE" })).toBe(state)
    }
  })

  it("RESUME clears paused and the reason", () => {
    const paused = playing({ paused: true, pauseReason: "rotate" })
    expect(reducer(paused, { type: "RESUME" })).toMatchObject({
      paused: false,
      pauseReason: null,
      phase: "playing",
    })
  })

  it("TIME_UP finishes from playing and clears pause flags", () => {
    const paused = playing({ paused: true, pauseReason: "user" })
    expect(reducer(paused, { type: "TIME_UP" })).toMatchObject({
      phase: "finished",
      paused: false,
      pauseReason: null,
    })
  })

  it("TIME_UP from other phases returns the same state", () => {
    for (const phase of ["category", "ready", "countdown", "finished"]) {
      const state = { ...initialState, phase }
      expect(reducer(state, { type: "TIME_UP" })).toBe(state)
    }
  })

  it("PLAY_AGAIN returns to ready, keeping the deck", () => {
    const finished = playing({
      phase: "finished",
      currentWord: "",
      remaining: [],
      results: [{ word: "a", correct: true }],
      paused: true,
      pauseReason: "user",
    })
    expect(reducer(finished, { type: "PLAY_AGAIN" })).toEqual({
      ...initialState,
      phase: "ready",
      deck,
    })
  })

  it("an unknown action returns the same state", () => {
    const state = playing()
    expect(reducer(state, { type: "NOPE" })).toBe(state)
  })
})

describe("roundScore", () => {
  it("is 0 for no results", () => {
    expect(roundScore([])).toBe(0)
  })

  it("is correct minus passed", () => {
    const results = [true, true, true, false, false].map(correct => ({
      word: "w",
      correct,
    }))
    expect(roundScore(results)).toBe(1)
  })

  it("is negative when everything was passed", () => {
    const results = [false, false, false].map(correct => ({
      word: "w",
      correct,
    }))
    expect(roundScore(results)).toBe(-3)
  })
})

describe("seenWords", () => {
  it("is every result word, then the word on the card", () => {
    const results = [
      { word: "a", correct: true },
      { word: "b", correct: false },
    ]
    expect(seenWords({ results, currentWord: "c" })).toEqual(["a", "b", "c"])
  })

  it("leaves out an empty current word", () => {
    const results = [{ word: "a", correct: true }]
    expect(seenWords({ results, currentWord: "" })).toEqual(["a"])
  })

  it("is just the current word when nothing was marked", () => {
    expect(seenWords({ results: [], currentWord: "a" })).toEqual(["a"])
  })

  it("is empty with no results and no current word", () => {
    expect(seenWords({ results: [], currentWord: "" })).toEqual([])
  })

  it("does not change the results it is given", () => {
    const results = [{ word: "a", correct: true }]
    seenWords({ results, currentWord: "b" })
    expect(results).toEqual([{ word: "a", correct: true }])
  })
})

describe("bestUpdate", () => {
  it("saves the first score, even a negative one, without a new-best badge", () => {
    expect(bestUpdate(null, -2)).toEqual({
      best: -2,
      isNewBest: false,
      shouldSave: true,
    })
  })

  it("saves a higher score and flags a new best", () => {
    expect(bestUpdate(5, 7)).toEqual({
      best: 7,
      isNewBest: true,
      shouldSave: true,
    })
  })

  it("keeps the previous best on a tie or a lower score", () => {
    const keep = { best: 5, isNewBest: false, shouldSave: false }
    expect(bestUpdate(5, 5)).toEqual(keep)
    expect(bestUpdate(5, 3)).toEqual(keep)
  })

  it("treats a previous best of 0 as a real value", () => {
    expect(bestUpdate(0, 1)).toEqual({
      best: 1,
      isNewBest: true,
      shouldSave: true,
    })
    expect(bestUpdate(0, 0)).toEqual({
      best: 0,
      isNewBest: false,
      shouldSave: false,
    })
  })
})

describe("shouldPauseForHidden", () => {
  const phases = ["category", "ready", "countdown", "playing", "finished"]

  it("with no pause reason, is true only when hidden, playing, not paused", () => {
    for (const phase of phases) {
      for (const paused of [false, true]) {
        for (const hidden of [false, true]) {
          const expected = hidden && phase === "playing" && !paused
          expect(shouldPauseForHidden({ phase, paused }, hidden)).toBe(expected)
        }
      }
    }
  })

  it("is also true for a playing round paused by rotating", () => {
    const rotated = { phase: "playing", paused: true, pauseReason: "rotate" }
    expect(shouldPauseForHidden(rotated, true)).toBe(true)
    expect(shouldPauseForHidden(rotated, false)).toBe(false)
    expect(shouldPauseForHidden({ ...rotated, phase: "countdown" }, true)).toBe(
      false,
    )
  })

  it("stays false for a user pause and an already hidden pause", () => {
    for (const pauseReason of ["user", "hidden"]) {
      expect(
        shouldPauseForHidden(
          { phase: "playing", paused: true, pauseReason },
          true,
        ),
      ).toBe(false)
    }
  })
})
