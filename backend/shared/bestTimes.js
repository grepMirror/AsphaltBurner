/**
 * Best times over a distance inside one run, shared by the app (src/lib/speed.ts) and the backend (MCP tools).
 * Pure functions only: no translations, no browser storage. Keep this file the only copy of the best-time rules.
 */

const GAP_SEC = 180
const PACE_MIN = 140
const PACE_MAX = 900
/** Usain Bolt's top speed (44.72 km/h) + 3 km/h. Faster than that is not running: the effort breaks there. */
const MAX_SPEED = (44.72 + 3) / 3.6

/** Distances (metres) the records are kept for. Same list as the Speed profile. */
export const RECORD_DISTANCES_M = [1000, 5000, 10000, 15000, 21097.5, 42195]

/** Breaks on a time gap, a distance step, or an impossible speed. The two sides are never joined, and a gap is never removed from the time. Stops stay inside the effort: elapsed time counts them. */
export function segments(stream) {
  const out = []
  let current = []
  for (const point of stream) {
    const previous = current[current.length - 1]
    const dt = previous ? point.t - previous.t : 0
    const dd = previous ? point.d - previous.d : 0
    const tooFast = (point.speed ?? 0) > MAX_SPEED || (dt > 0 && dd / dt > MAX_SPEED)
    const broken = previous !== undefined && (dt <= 0 || dt > GAP_SEC || dd < 0 || tooFast)
    if (broken) {
      if (current.length >= 2) out.push(current)
      current = [point]
      continue
    }
    current.push(point)
  }
  if (current.length >= 2) out.push(current)
  return out
}

/** Distance tolerance per record: 1 km exact, 5 km ±100 m, 10 km and longer ±200 m. */
export function toleranceM(meters) {
  if (meters < 5000) return 0
  return meters < 10000 ? 100 : 200
}

export function keptPace(seconds, meters) {
  if (meters <= 0 || seconds <= 0) return false
  const pace = seconds / (meters / 1000)
  return pace >= PACE_MIN && pace <= PACE_MAX
}

export function hrOf(segment, t0, t1) {
  let sum = 0
  let weight = 0
  for (let index = 0; index < segment.length - 1; index += 1) {
    const start = segment[index]
    const end = segment[index + 1]
    const left = Math.max(start.t, t0)
    const right = Math.min(end.t, t1)
    if (right <= left || start.hr === null || start.hr < 40 || start.hr > 230) continue
    sum += start.hr * (right - left)
    weight += right - left
  }
  return weight > 0 ? Math.round(sum / weight) : null
}

/** Fastest continuous stretch covering exactly `covered` metres: time, pace over that distance, heart rate. */
export function fastestCovering(segment, covered) {
  let best = null
  let end = 1
  for (let start = 0; start < segment.length - 1; start += 1) {
    const need = segment[start].d + covered
    if (end < start + 1) end = start + 1
    while (end < segment.length && segment[end].d < need) end += 1
    if (end >= segment.length) break
    const before = segment[end - 1]
    const after = segment[end]
    const span = after.d - before.d
    if (span <= 0) continue
    const tEnd = before.t + ((after.t - before.t) * (need - before.d)) / span
    const seconds = tEnd - segment[start].t
    if (seconds <= 0 || !keptPace(seconds, covered)) continue
    const pace = seconds / (covered / 1000)
    if (!best || pace < best.pace) best = { seconds, pace, hr: hrOf(segment, segment[start].t, tEnd) }
  }
  return best
}

/**
 * Fastest time to cover `meters` inside one unbroken segment.
 * A segment that reaches the distance is measured over exactly that distance.
 * One that stops short, but inside the tolerance, counts as a whole: its own pace, scaled to the nominal distance.
 * A shorter window is never searched, so tolerance cannot turn part of a longer run into an easier record.
 */
export function fastest(segment, meters) {
  const first = segment[0]
  const last = segment[segment.length - 1]
  const length = last.d - first.d
  if (length >= meters) {
    const hit = fastestCovering(segment, meters)
    return hit ? { seconds: hit.pace * (meters / 1000), hr: hit.hr } : null
  }
  const tolerance = toleranceM(meters)
  if (length < meters - tolerance) return null
  const seconds = last.t - first.t
  if (!keptPace(seconds, length)) return null
  return { seconds: (seconds / length) * meters, hr: hrOf(segment, first.t, last.t) }
}

/** Farthest continuous distance covered in `seconds`. */
export function farthest(segment, seconds) {
  let best = null
  let end = 1
  for (let start = 0; start < segment.length - 1; start += 1) {
    const tEnd = segment[start].t + seconds
    if (segment[segment.length - 1].t < tEnd) break
    if (end < start + 1) end = start + 1
    while (end < segment.length && segment[end].t < tEnd) end += 1
    if (end >= segment.length) break
    const before = segment[end - 1]
    const after = segment[end]
    const span = after.t - before.t
    if (span <= 0) continue
    const dEnd = before.d + ((after.d - before.d) * (tEnd - before.t)) / span
    const covered = dEnd - segment[start].d
    if (!keptPace(seconds, covered)) continue
    if (!best || covered > best.meters) best = { meters: covered, hr: hrOf(segment, segment[start].t, tEnd) }
  }
  return best
}

/**
 * Best time for each distance inside one activity (all its segments). Returns one entry per distance reached:
 * `{ meters, seconds, hr }`. Used by the backend to fill `activity_records`.
 */
export function bestTimesOf(activity, distances = RECORD_DISTANCES_M) {
  const best = new Map()
  for (const segment of segments(activity.stream ?? [])) {
    for (const meters of distances) {
      const hit = fastest(segment, meters)
      if (!hit) continue
      const previous = best.get(meters)
      if (!previous || hit.seconds < previous.seconds) best.set(meters, { meters, seconds: hit.seconds, hr: hit.hr })
    }
  }
  return [...best.values()]
}
