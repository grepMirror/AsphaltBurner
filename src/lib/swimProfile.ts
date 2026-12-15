import type { Activity, Lap } from '../types'
import { pacePer100 } from './laps'

const PACE_BIN_SEC = 5
/** Faster than 1:10/100 m is not a swimming pace. A 1:00/100 m drill reading stops here. */
const PACE_FAST_SEC = 70
/** Slower than 4:00/100 m is not a swimming pace. */
const PACE_SLOW_SEC = 240
/** Slower than 2:30/100 m stays off the default axis. */
export const SWIM_PACE_FLOOR_SEC = 150
/** Seconds in a pace bin before the band is drawn. Less than this stays a faded line. */
export const SWIM_PACE_SOLID_SEC = 60
const MIN_BIN_SAMPLES = 20
const MIN_BIN_SESSIONS = 3
const MAX_SESSION_SHARE = 0.25
/** A bin trimmed below this many laps keeps the untrimmed median and band. */
const MIN_TRIMMED = 8
const SWOLF_MIN = 15
const SWOLF_MAX = 120
const TREND_WINDOW = 5

export type SwimPacePoint = {
  /** Seconds per 100 m, on a 5 s step. */
  pace: number
  p25: number | null
  p75: number | null
  median: number | null
  /** Seconds this pace bin stands for, before the session cap and the heart-rate trim. */
  n: number
  /** Kept laps in this bin, before the heart-rate trim. */
  samples: number
  /** Different swims that contributed to this bin. */
  sessions: number
}

export type SwimPaceCost = {
  retained: number
  used: number
  bands: number
  /** Beats one extra second per 100 m costs, from the median of each pace bin. */
  slope: number | null
  points: SwimPacePoint[]
}

export type SwimPaceRow = {
  pace: number
  p25: number | null
  iqr: number | null
  median: number | null
  medianThin: number | null
  before: number | null
  beforeThin: number | null
  n: number
  samples: number
  beforeSamples: number
}

export type PoolLength = {
  /** Rounded pool length in metres. */
  meters: number
  count: number
  unit: 'm' | 'yd'
}

export type SwolfPoint = {
  date: string
  name: string
  swolf: number
  pace100: number | null
  /** Centered average of up to five sessions. */
  trend: number
}

type Sample = { hr: number; w: number; session: string }

function swimsOf(activities: Activity[]): Activity[] {
  return activities
    .filter((activity) => activity.sport === 'swim')
    .slice()
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))
}

function validHr(hr: number | null): hr is number {
  return hr !== null && hr >= 40 && hr <= 230
}

function plausiblePace(pace: number | null): pace is number {
  return pace !== null && pace >= PACE_FAST_SEC && pace <= PACE_SLOW_SEC
}

/** A lap that can stand for a real swimming effort. Drills, rests and impossible paces are out. */
function paceSample(activity: Activity, lap: Lap): { pace: number; hr: number; w: number } | null {
  if (lap.kind === 'rest' || lap.stroke === 'drill') return null
  const pool = activity.poolLengthM != null && activity.poolLengthM > 0
  if (pool && !(lap.strokes != null && lap.strokes > 0)) return null
  if (!validHr(lap.avgHr)) return null
  const pace = pacePer100(lap.distanceM, lap.timerSec)
  if (!plausiblePace(pace)) return null
  return { pace, hr: lap.avgHr, w: lap.timerSec }
}

function capSessionShare(samples: Sample[]): { hr: number; w: number }[] {
  const next = samples.map((sample) => ({ ...sample }))
  for (let pass = 0; pass < 8; pass += 1) {
    const totals = new Map<string, number>()
    let total = 0
    for (const sample of next) {
      totals.set(sample.session, (totals.get(sample.session) ?? 0) + sample.w)
      total += sample.w
    }
    const limit = total * MAX_SESSION_SHARE
    let scaled = false
    for (const [session, weight] of totals) {
      if (weight <= limit) continue
      const factor = limit / weight
      for (const sample of next) if (sample.session === session) sample.w *= factor
      scaled = true
    }
    if (!scaled) break
  }
  return next
}

function weightedQuantile(samples: { hr: number; w: number }[], q: number): number {
  const sorted = samples.slice().sort((a, b) => a.hr - b.hr)
  let total = 0
  for (const sample of sorted) total += sample.w
  let seen = 0
  const target = total * q
  for (const sample of sorted) {
    seen += sample.w
    if (seen >= target) return sample.hr
  }
  return sorted[sorted.length - 1].hr
}

/** Heart-rate spikes leave the bin. A bin that would shrink under 8 laps stays whole. */
function trimSpikes(samples: { hr: number; w: number }[]): { hr: number; w: number }[] {
  if (samples.length < MIN_TRIMMED) return samples
  const q1 = weightedQuantile(samples, 0.25)
  const q3 = weightedQuantile(samples, 0.75)
  const iqr = q3 - q1
  if (iqr <= 0) return samples
  const lo = q1 - 1.5 * iqr
  const hi = q3 + 1.5 * iqr
  const kept = samples.filter((sample) => sample.hr >= lo && sample.hr <= hi)
  if (kept.length < MIN_TRIMMED) return samples
  return kept
}

function medianSlope(bands: { pace: number; median: number; n: number }[]): number | null {
  if (bands.length < 2) return null
  let weight = 0
  let sx = 0
  let sy = 0
  let sxx = 0
  let sxy = 0
  for (const band of bands) {
    weight += band.n
    sx += band.n * band.pace
    sy += band.n * band.median
    sxx += band.n * band.pace * band.pace
    sxy += band.n * band.pace * band.median
  }
  const denom = weight * sxx - sx * sx
  if (denom === 0) return null
  return (weight * sxy - sx * sy) / denom
}

/** Pace against heart rate for swim laps. One lap is one sample, weighted by its time. */
export function buildSwimPaceCost(activities: Activity[]): SwimPaceCost {
  const groups = new Map<number, Sample[]>()
  let seconds = 0
  for (const activity of swimsOf(activities)) {
    for (const lap of activity.laps ?? []) {
      const sample = paceSample(activity, lap)
      if (!sample) continue
      const bin = Math.round(sample.pace / PACE_BIN_SEC) * PACE_BIN_SEC
      const list = groups.get(bin)
      const row = { hr: sample.hr, w: sample.w, session: activity.id }
      if (list) list.push(row)
      else groups.set(bin, [row])
      seconds += sample.w
    }
  }

  const occupied = [...groups.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([pace, list]) => {
      const weight = list.reduce((sum, sample) => sum + sample.w, 0)
      const trimmed = trimSpikes(capSessionShare(list))
      return {
        pace,
        p25: weightedQuantile(trimmed, 0.25),
        median: weightedQuantile(trimmed, 0.5),
        p75: weightedQuantile(trimmed, 0.75),
        n: weight,
        samples: list.length,
        sessions: new Set(list.map((sample) => sample.session)).size,
      }
    })

  const points: SwimPacePoint[] = []
  if (occupied.length > 0) {
    const byBin = new Map(occupied.map((band) => [band.pace, band]))
    for (let pace = occupied[0].pace; pace <= occupied[occupied.length - 1].pace; pace += PACE_BIN_SEC) {
      points.push(byBin.get(pace) ?? { pace, p25: null, p75: null, median: null, n: 0, samples: 0, sessions: 0 })
    }
  }

  const solid = occupied.filter((band) => band.n >= SWIM_PACE_SOLID_SEC)
  return { retained: seconds, used: seconds, bands: solid.length, slope: medianSlope(solid), points }
}

function comparable(now: SwimPacePoint | undefined, was: SwimPacePoint | undefined): boolean {
  if (!now || !was || now.median == null || was.median == null) return false
  if (now.samples < MIN_BIN_SAMPLES) return false
  return now.sessions >= MIN_BIN_SESSIONS && was.sessions >= MIN_BIN_SESSIONS
}

/** Current period keeps the band. The other period is only a median. A pace needs 20 laps now and 3 swims on both sides. */
export function swimPaceRows(current: SwimPacePoint[], prior: SwimPacePoint[], allPaces: boolean): SwimPaceRow[] {
  const nowByPace = new Map(current.map((point) => [point.pace, point]))
  const priorByPace = new Map(prior.map((point) => [point.pace, point]))
  const paces = [...new Set<number>([...nowByPace.keys(), ...priorByPace.keys()])].sort((a, b) => a - b)
  let fastLimit = -Infinity
  if (!allPaces) {
    const solid = current.filter((point) => point.pace <= SWIM_PACE_FLOOR_SEC && point.n >= SWIM_PACE_SOLID_SEC && point.samples >= MIN_BIN_SAMPLES && point.sessions >= MIN_BIN_SESSIONS)
    fastLimit = solid.length ? solid[0].pace : -Infinity
  }
  const kept: SwimPaceRow[] = []
  for (const pace of paces) {
    if (!allPaces && (pace > SWIM_PACE_FLOOR_SEC || pace < fastLimit)) continue
    const now = nowByPace.get(pace)
    const was = priorByPace.get(pace)
    if (!comparable(now, was)) continue
    const nowSolid = now!.n >= SWIM_PACE_SOLID_SEC
    const wasSolid = was!.n >= SWIM_PACE_SOLID_SEC
    kept.push({
      pace,
      p25: nowSolid ? now!.p25 : null,
      iqr: nowSolid && now!.p25 != null && now!.p75 != null ? now!.p75 - now!.p25 : null,
      median: nowSolid ? now!.median : null,
      medianThin: nowSolid ? null : now!.median,
      before: wasSolid ? was!.median : null,
      beforeThin: wasSolid ? null : was!.median,
      n: now!.n,
      samples: now!.samples,
      beforeSamples: was!.samples,
    })
  }
  if (kept.length === 0) return []
  const lo = kept[0].pace
  const hi = kept[kept.length - 1].pace
  const byPace = new Map(kept.map((row) => [row.pace, row]))
  const rows: SwimPaceRow[] = []
  for (let pace = lo; pace <= hi; pace += PACE_BIN_SEC) {
    rows.push(byPace.get(pace) ?? { pace, p25: null, iqr: null, median: null, medianThin: null, before: null, beforeThin: null, n: 0, samples: 0, beforeSamples: 0 })
  }
  return rows
}

/** 25 m and 50 m only. A 25 yd pool is about 23 m, and a 14 m reading is left out. */
function roundedPool(activity: Activity): 25 | 50 | null {
  const meters = activity.poolLengthM
  if (meters == null || meters <= 0) return null
  const rounded = Math.round(meters)
  if (rounded !== 25 && rounded !== 50) return null
  return rounded
}

/** Pool lengths the athlete actually swam, most frequent first. Only 25 m and 50 m. */
export function poolLengthsOf(activities: Activity[]): PoolLength[] {
  const counts = new Map<number, number>()
  for (const activity of swimsOf(activities)) {
    const meters = roundedPool(activity)
    if (meters == null) continue
    counts.set(meters, (counts.get(meters) ?? 0) + 1)
  }
  return [...counts.entries()]
    .map(([meters, count]) => ({ meters, count, unit: 'm' as const }))
    .sort((a, b) => b.count - a.count || a.meters - b.meters)
}

export function poolLengthLabel(group: PoolLength): string {
  if (group.unit === 'yd') return `${Math.round(group.meters / 0.9144)} yd`
  return `${group.meters} m`
}

type CountedLap = { lengths: number; strokes: number; timerSec: number; distanceM: number }

function countedLap(lap: Lap): CountedLap | null {
  if (lap.kind === 'rest' || lap.stroke === 'drill') return null
  if (!lap.lengths || lap.lengths <= 0 || lap.strokes == null || lap.strokes <= 0) return null
  const pace = pacePer100(lap.distanceM, lap.timerSec)
  if (!plausiblePace(pace)) return null
  const swolf = lap.timerSec / lap.lengths + lap.strokes / lap.lengths
  if (swolf < SWOLF_MIN || swolf > SWOLF_MAX) return null
  return { lengths: lap.lengths, strokes: lap.strokes, timerSec: lap.timerSec, distanceM: lap.distanceM }
}

function sessionSwolf(activity: Activity): { swolf: number; pace100: number | null } | null {
  const laps = activity.laps
  if (laps && laps.length > 0) {
    const kept = laps.flatMap((lap) => {
      const counted = countedLap(lap)
      return counted ? [counted] : []
    })
    if (kept.length === 0) return null
    const lengths = kept.reduce((sum, lap) => sum + lap.lengths, 0)
    const strokes = kept.reduce((sum, lap) => sum + lap.strokes, 0)
    const timer = kept.reduce((sum, lap) => sum + lap.timerSec, 0)
    const distance = kept.reduce((sum, lap) => sum + lap.distanceM, 0)
    if (lengths <= 0) return null
    return { swolf: (timer + strokes) / lengths, pace100: pacePer100(distance, timer) }
  }
  const stored = activity.metrics?.swim?.swolf
  if (stored == null || stored < SWOLF_MIN || stored > SWOLF_MAX) return null
  const pace = activity.metrics?.swim?.pace100 ?? null
  return { swolf: stored, pace100: plausiblePace(pace) ? pace : null }
}

function centeredTrend(values: number[]): number[] {
  const half = Math.floor(TREND_WINDOW / 2)
  return values.map((_, index) => {
    const from = Math.max(0, index - half)
    const to = Math.min(values.length, index + half + 1)
    const slice = values.slice(from, to)
    return slice.reduce((sum, value) => sum + value, 0) / slice.length
  })
}

/** One point per pool swim at `meters`, oldest first, with a five-session trend. */
export function buildSwolfSeries(activities: Activity[], meters: number): SwolfPoint[] {
  const points = swimsOf(activities).flatMap((activity) => {
    if (roundedPool(activity) !== meters) return []
    const figure = sessionSwolf(activity)
    if (!figure) return []
    return [{ date: activity.date, name: activity.name, swolf: figure.swolf, pace100: figure.pace100, trend: figure.swolf }]
  })
  const trend = centeredTrend(points.map((point) => point.swolf))
  return points.map((point, index) => ({ ...point, trend: trend[index] ?? point.swolf }))
}
