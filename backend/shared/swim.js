/**
 * Pool-swim figures shared by the MCP tools. Same rules as the session summary: the watch number wins,
 * otherwise the laps (rests and drills left out of SWOLF and pace). Record distances are exact chains of
 * active lengths; a rest breaks the chain. A length is never split.
 */

export const SWIM_DISTANCES_M = [100, 200, 400, 800, 1000, 1500]

export const SWIM_RECORD_LABELS = {
  100: '100 m',
  200: '200 m',
  400: '400 m',
  800: '800 m',
  1000: '1 km',
  1500: '1500 m',
}

/** Seconds per 100 m. Slower than 5:00 or faster than 0:40 is not a pool record. */
const PACE_MIN = 40
const PACE_MAX = 300
/** A chain counts for a record when its distance is within a metre of the nominal distance. */
const MATCH_M = 1

function num(value) {
  const number = Number(value)
  return Number.isFinite(number) && number > 0 ? number : null
}

/** Seconds per 100 m from a distance and a time. Null when either is missing. */
function paceOf(distanceM, seconds) {
  if (!(distanceM > 0) || !(seconds > 0)) return null
  return (seconds / distanceM) * 100
}

/**
 * Pace and SWOLF of one swim, as the session summary shows them.
 * Stored watch figures win. Laps fill what is missing. Pace falls back to distance / moving time. SWOLF does not.
 */
export function swimFigures({ metrics, laps, distanceM, movingSec } = {}) {
  const stored = metrics?.swim ?? {}
  const computed = Array.isArray(laps) && laps.length > 0 ? totalsFromLaps(laps) : null
  const pace100 = num(stored.pace100) ?? computed?.pace100 ?? paceOf(distanceM, movingSec)
  const swolf = num(stored.swolf) ?? computed?.swolf ?? null
  return {
    pace100: pace100 == null ? null : Math.round(pace100 * 10) / 10,
    swolf: swolf == null ? null : Math.round(swolf),
  }
}

/** Lap totals used only when the watch did not store the figure. Drills are left out, as Garmin does. */
function totalsFromLaps(laps) {
  const active = laps.filter((lap) => lap && lap.kind !== 'rest')
  const scored = active.filter((lap) => lap.stroke !== 'drill')
  const basis = scored.length > 0 ? scored : active
  const counted = basis.filter((lap) => lap.lengths > 0)
  const sum = (items, pick) => items.reduce((total, lap) => total + pick(lap), 0)
  const lengths = sum(counted, (lap) => lap.lengths ?? 0)
  const strokes = sum(counted, (lap) => lap.strokes ?? 0)
  const lengthSec = sum(counted, (lap) => lap.timerSec ?? 0)
  return {
    pace100: paceOf(sum(basis, (lap) => lap.distanceM ?? 0), sum(basis, (lap) => lap.timerSec ?? 0)),
    swolf: lengths > 0 ? Math.round(lengthSec / lengths + strokes / lengths) : null,
  }
}

/** Active lengths in a row. A rest, or a lap with no distance, starts a new chain. */
function segmentsOf(laps, poolLengthM) {
  const segments = []
  let current = []
  const flush = () => {
    if (current.length > 0) segments.push(current)
    current = []
  }
  for (const lap of laps ?? []) {
    if (!lap || lap.kind === 'rest') {
      flush()
      continue
    }
    const pieces = piecesOf(lap, poolLengthM)
    if (pieces.length === 0) {
      flush()
      continue
    }
    current.push(...pieces)
  }
  flush()
  return segments
}

function piecesOf(lap, poolLengthM) {
  const items = Array.isArray(lap.lengthItems) ? lap.lengthItems : []
  if (items.length > 0) {
    const each = num(poolLengthM) ?? (lap.lengths > 0 ? num(lap.distanceM / lap.lengths) : null)
    if (each == null) return []
    return items.filter((item) => num(item?.timerSec)).map((item) => ({ distanceM: each, timerSec: item.timerSec }))
  }
  if (num(lap.distanceM) && num(lap.timerSec)) return [{ distanceM: lap.distanceM, timerSec: lap.timerSec }]
  return []
}

function kept(seconds, meters) {
  const pace = paceOf(meters, seconds)
  return pace != null && pace >= PACE_MIN && pace <= PACE_MAX
}

/** Fastest chain of whole lengths covering `meters`. A longer length is not cut down. */
function fastest(pieces, meters) {
  let best = null
  for (let start = 0; start < pieces.length; start += 1) {
    let dist = 0
    let time = 0
    for (let end = start; end < pieces.length; end += 1) {
      const piece = pieces[end]
      if (piece.distanceM > meters - dist + MATCH_M) break
      dist += piece.distanceM
      time += piece.timerSec
      if (Math.abs(dist - meters) <= MATCH_M) {
        const seconds = (time / dist) * meters
        if (kept(seconds, meters) && (best == null || seconds < best)) best = seconds
        break
      }
    }
  }
  return best
}

/**
 * Best time for each swim record distance inside one activity. One entry per distance reached:
 * `{ meters, seconds }`.
 */
export function bestSwimTimes({ laps, poolLengthM } = {}) {
  const best = new Map()
  for (const segment of segmentsOf(laps, poolLengthM)) {
    for (const meters of SWIM_DISTANCES_M) {
      const seconds = fastest(segment, meters)
      if (seconds == null) continue
      const previous = best.get(meters)
      if (!previous || seconds < previous.seconds) best.set(meters, { meters, seconds })
    }
  }
  return [...best.values()]
}
