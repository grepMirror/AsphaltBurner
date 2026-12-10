/**
 * Calendar days for the MCP tools. Activities are stored as UTC timestamps; the tools speak in local days
 * `YYYY-MM-DD` in the athlete's time zone (`MCP_TZ`, default Europe/Paris). Windows are inclusive on both ends.
 */

export const MCP_TZ = (process.env.MCP_TZ || 'Europe/Paris').trim()

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/
const formatters = new Map()

function zonedParts(ms, tz) {
  let formatter = formatters.get(tz)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
    formatters.set(tz, formatter)
  }
  const out = {}
  for (const part of formatter.formatToParts(new Date(ms))) out[part.type] = part.value
  return out
}

/** Offset of `tz` from UTC at `ms`, in milliseconds. */
function offsetMs(ms, tz) {
  const p = zonedParts(ms, tz)
  const wall = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute), Number(p.second))
  return wall - Math.floor(ms / 1000) * 1000
}

/** True for a real calendar day written `YYYY-MM-DD`. */
export function isDay(value) {
  if (typeof value !== 'string') return false
  const match = DAY.exec(value)
  if (!match) return false
  const [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])]
  const date = new Date(Date.UTC(y, m - 1, d))
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d
}

/** The local day `YYYY-MM-DD` of a UTC timestamp, in `tz`. */
export function localDayOf(iso, tz = MCP_TZ) {
  const p = zonedParts(Date.parse(iso), tz)
  return `${p.year}-${p.month}-${p.day}`
}

/** The local day `YYYY-MM-DD` of right now, in `tz`. */
export function today(tz = MCP_TZ, now = Date.now()) {
  return localDayOf(new Date(now).toISOString(), tz)
}

/** Adds `count` days to a `YYYY-MM-DD` day (negative counts go back). */
export function addDays(day, count) {
  const match = DAY.exec(day)
  const next = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + count))
  return next.toISOString().slice(0, 10)
}

/** Monday of the week that holds `day`. Weeks start on Monday, as in the app. */
export function mondayOf(day) {
  const match = DAY.exec(day)
  const dow = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))).getUTCDay()
  return addDays(day, -((dow + 6) % 7))
}

/** UTC instant of local midnight at the start of `day` in `tz`. Handles daylight-saving changes. */
export function startOfDayMs(day, tz = MCP_TZ) {
  const match = DAY.exec(day)
  const guess = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  const first = guess - offsetMs(guess, tz)
  const second = guess - offsetMs(first, tz)
  return second
}

/**
 * UTC window for the local days `from` to `to`, both inclusive. `fromIso` is inclusive, `toIso` exclusive, so they
 * can be used directly on the stored activity dates.
 */
export function windowOf(from, to, tz = MCP_TZ) {
  return {
    from,
    to,
    fromIso: new Date(startOfDayMs(from, tz)).toISOString(),
    toIso: new Date(startOfDayMs(addDays(to, 1), tz)).toISOString(),
  }
}
