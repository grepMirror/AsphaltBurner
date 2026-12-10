/**
 * Heart-rate zones, shared by the app (src/lib) and the backend (MCP tools).
 * Pure functions only: no translations, no browser storage. Keep this file the only copy of the zone rules.
 */

/** Upper bounds, in percent of max heart rate, for Z1, Z2, Z3 and Z4. Z5 is everything above the last. */
export const DEFAULT_ZONES = [60, 70, 80, 90]

export const DEFAULT_REST_HR = 60
export const REST_HR_MIN = 30
export const REST_HR_MAX = 100

/** A gap longer than this between samples is not counted as time spent at that heart rate. */
const GAP_CAP_SEC = 180

export function clampRestHr(value) {
  if (!Number.isFinite(value)) return DEFAULT_REST_HR
  return Math.min(REST_HR_MAX, Math.max(REST_HR_MIN, Math.round(value)))
}

/** Resting rate used for heart-rate reserve. Stays at least 30 bpm under max. */
export function reserveRest(maxHr, restHr) {
  return Math.min(clampRestHr(restHr), maxHr - 30)
}

function zoneRatio(hr, maxHr, basis) {
  if (basis?.method !== 'karvonen') return (hr / maxHr) * 100
  const rest = reserveRest(maxHr, basis.restHr)
  return ((hr - rest) / (maxHr - rest)) * 100
}

/** Zone (1 to 5) from the configured percents. Karvonen uses heart-rate reserve instead of max. */
export function heartRateZone(hr, maxHr, zones = DEFAULT_ZONES, basis) {
  const ratio = zoneRatio(hr, maxHr, basis)
  for (let index = 0; index < zones.length; index += 1) {
    if (ratio < zones[index]) return index + 1
  }
  return 5
}

function intensityOfZone(zone) {
  if (zone <= 2) return 'easy'
  if (zone === 3) return 'medium'
  return 'hard'
}

/** Easy, medium or hard for one heart rate. */
export function intensityFromHeartRate(hr, maxHr, zones = DEFAULT_ZONES, basis) {
  if (!maxHr || hr <= 0) return null
  return intensityOfZone(heartRateZone(hr, maxHr, zones, basis))
}

function bandSlot(hr, maxHr, style, zones, basis) {
  if (style === '5') return heartRateZone(hr, maxHr, zones, basis) - 1
  const level = intensityFromHeartRate(hr, maxHr, zones, basis)
  if (level === 'medium') return 1
  if (level === 'hard') return 2
  return 0
}

/**
 * Share of the session in each displayed band (5 zones with style '5', 3 intensities with style '3').
 * Each sample counts for the seconds until the next one, capped at 3 minutes. A session with only an average
 * heart rate counts entirely in that band. Returns null when there is no heart-rate data at all.
 */
export function zoneFractions(activity, maxHr, style = '5', zones = DEFAULT_ZONES, basis) {
  const weights = style === '5' ? [0, 0, 0, 0, 0] : [0, 0, 0]
  const stream = activity.stream ?? []
  for (let index = 0; index < stream.length - 1; index += 1) {
    const current = stream[index]
    const next = stream[index + 1]
    const span = next.t - current.t
    if (span <= 0 || span > GAP_CAP_SEC) continue
    const hr = current.hr ?? next.hr
    if (hr === null || hr <= 0) continue
    weights[bandSlot(hr, maxHr, style, zones, basis)] += span
  }
  const total = weights.reduce((sum, value) => sum + value, 0)
  if (total > 0) return weights.map((value) => value / total)
  if (activity.avgHr && activity.avgHr > 0) {
    const only = weights.map(() => 0)
    only[bandSlot(activity.avgHr, maxHr, style, zones, basis)] = 1
    return only
  }
  return null
}
