// Size limits for game tracker progress. Constants only, no imports: both
// game-progress.js (which cuts values to these) and the tracker page (which
// stops typing at these) read this file, so the two cannot drift apart.
// All lengths are UTF-16 units, like String#slice and the maxLength attribute.

export const MAX_NOTE = 2000
export const MAX_STAT = 16
export const MAX_CUSTOM_NAME = 200
export const MAX_CUSTOM_PER_REGION = 100
