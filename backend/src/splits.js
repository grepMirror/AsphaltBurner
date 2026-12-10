/** Same rules as frontend distanceSplits @ 1000 m — plain stream points { t, d, hr, alt }. */

function timeAtDistance(samples, distance) {
  if (distance <= samples[0].d) return samples[0].t
  const last = samples[samples.length - 1]
  if (distance >= last.d) return last.t
  let low = 0
  let high = samples.length - 1
  while (high - low > 1) {
    const mid = (low + high) >> 1
    if (samples[mid].d < distance) low = mid
    else high = mid
  }
  const a = samples[low]
  const b = samples[high]
  const span = b.d - a.d
  if (span <= 0) return a.t
  const ratio = (distance - a.d) / span
  return a.t + (b.t - a.t) * ratio
}

function elevGain(samples, startD, stopD) {
  let gain = 0
  let prev = null
  for (const sample of samples) {
    if (sample.d < startD || sample.d > stopD) continue
    if (sample.alt === null || sample.alt === undefined) continue
    if (prev !== null && sample.alt > prev) gain += sample.alt - prev
    prev = sample.alt
  }
  return gain
}

/**
 * @param {Array<{ t: number, d: number, hr?: number|null, alt?: number|null }>} stream
 * @param {number} [splitM=1000]
 */
export function distanceSplits(stream, splitM = 1000) {
  if (!Array.isArray(stream) || stream.length < 2 || splitM < 100) return []
  const end = stream[stream.length - 1].d
  if (end < 200) return []
  const splits = []
  for (let start = 0; start < end - 80 && splits.length < 120; start += splitM) {
    const stop = Math.min(start + splitM, end)
    const distance = stop - start
    if (distance < 200) continue
    const seconds = timeAtDistance(stream, stop) - timeAtDistance(stream, start)
    if (seconds <= 0) continue
    const pace = seconds / (distance / 1000)
    if (pace < 140 || pace > 1200) continue
    const inside = stream.filter((sample) => sample.d >= start && sample.d <= stop)
    const heart = inside.map((sample) => sample.hr).filter((value) => typeof value === 'number' && value > 0)
    const watts = inside.map((sample) => sample.power).filter((value) => typeof value === 'number' && value > 0)
    const partial = distance < splitM * 0.98
    const startT = timeAtDistance(stream, start)
    const endT = timeAtDistance(stream, stop)
    splits.push({
      label: partial ? String(Math.round((stop / 1000) * 10) / 10) : String(Math.round(stop / 1000)),
      pace,
      hr: heart.length ? heart.reduce((sum, value) => sum + value, 0) / heart.length : null,
      power: watts.length ? watts.reduce((sum, value) => sum + value, 0) / watts.length : null,
      partial,
      distanceM: distance,
      movingSec: seconds,
      elapsedSec: seconds,
      elevationM: elevGain(stream, start, stop),
      startT,
      endT,
    })
  }
  return splits
}
