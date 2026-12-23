// True only for a string like "2026-11-09" that is a real calendar date.
// Date.UTC rolls bad days/months over (2026-02-31 -> March 3), so build the
// date and check that year, month and day read back unchanged. (Date.UTC also
// maps years 0-99 to 1900-1999, so those read back different and are refused.)
export function isRealDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false
  }
  const [y, m, d] = value.split("-").map(Number)
  const t = new Date(Date.UTC(y, m - 1, d))
  return (
    t.getUTCFullYear() === y &&
    t.getUTCMonth() === m - 1 &&
    t.getUTCDate() === d
  )
}
