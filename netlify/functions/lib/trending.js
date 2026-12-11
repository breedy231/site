// netlify/functions/lib/trending.js
// Pure pieces of the "Now Trending" deck: title filtering, cleaning, the
// family-friendly blocklist, date math, and ranking. Kept free of fetch so it
// can be tested offline.

export const DAYS_TO_FETCH = 14
export const START_OFFSET_DAYS = 2 // skip the last 2 days — pageview data isn't final yet
export const TOP_N = 80
export const MAX_TITLE_LENGTH = 40
export const MIN_DAYS_LOADED = 12 // of DAYS_TO_FETCH; fewer makes a thin deck

const NAMESPACE_RE =
  /^(Special|Wikipedia|Portal|File|Help|Template|Category|Talk|User|Draft|Module|MediaWiki|Book|TimedText):/i
const DEATHS_IN_RE = /^Deaths_in_/i
const BARE_YEAR_RE = /^\d{3,4}$/
const YEAR_IN_RE = /^\d{3,4}_in_/i
const LIST_OF_RE = /^List_of_/i
const DISAMBIGUATION_RE = /\(disambiguation\)/i
const MONTH_DAY_RE =
  /^(January|February|March|April|May|June|July|August|September|October|November|December)_\d{1,2}$/i

// Wikipedia's daily top-viewed list reliably contains a handful of
// sex-related articles; keep the deck family-friendly. Most terms are
// matched as word-start prefixes (to also catch "sexual", "pornographic",
// etc.); "anal" needs a trailing boundary too, or it would flag "analysis".
const BLOCKLIST_PREFIXES = [
  "sex",
  "porn",
  "xxx",
  "penis",
  "vagina",
  "erotic",
  "incest",
  "hentai",
  "nude",
  "naked",
  "onlyfans",
  "orgasm",
  "fetish",
  "masturbat",
  "prostitut",
  "cuckold",
  "bdsm",
]
const BLOCKLIST_RE = new RegExp(
  "\\banal\\b|\\b(?:" + BLOCKLIST_PREFIXES.join("|") + ")",
  "i",
)

function pad(n) {
  return String(n).padStart(2, "0")
}

export function dateParts(daysAgo, now = new Date()) {
  const d = new Date(now)
  d.setUTCDate(d.getUTCDate() - daysAgo)
  return {
    year: d.getUTCFullYear(),
    month: pad(d.getUTCMonth() + 1),
    day: pad(d.getUTCDate()),
  }
}

export function isGameFriendly(rawTitle) {
  if (!rawTitle) return false
  if (rawTitle === "Main_Page") return false
  if (NAMESPACE_RE.test(rawTitle)) return false
  if (DEATHS_IN_RE.test(rawTitle)) return false
  if (BARE_YEAR_RE.test(rawTitle)) return false
  if (YEAR_IN_RE.test(rawTitle)) return false
  if (LIST_OF_RE.test(rawTitle)) return false
  if (DISAMBIGUATION_RE.test(rawTitle)) return false
  if (MONTH_DAY_RE.test(rawTitle)) return false
  return true
}

export function cleanTitle(rawTitle) {
  const withoutParenthetical = rawTitle.replace(/\s*\([^)]*\)\s*$/, "")
  return withoutParenthetical.replace(/_/g, " ").trim()
}

export function isBlocked(title) {
  return BLOCKLIST_RE.test(title)
}

// A day that failed to load is null; a day that loaded is an array (maybe empty).
export function countLoadedDays(days) {
  return days.filter(Array.isArray).length
}

export function hasEnoughDays(loaded, min = MIN_DAYS_LOADED) {
  return loaded >= min
}

// days: array of per-day article arrays ({ article, views }) -> top titles.
// Failed days (null) are skipped.
export function rankWords(days) {
  const totals = new Map() // cleaned title -> aggregate views
  for (const articles of days) {
    if (!Array.isArray(articles)) continue
    for (const { article, views } of articles) {
      if (!isGameFriendly(article)) continue
      const cleaned = cleanTitle(article)
      if (!cleaned || cleaned.length > MAX_TITLE_LENGTH) continue
      if (isBlocked(cleaned)) continue
      totals.set(cleaned, (totals.get(cleaned) || 0) + (views || 0))
    }
  }

  return [...totals.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, TOP_N)
    .map(([title]) => title)
}
