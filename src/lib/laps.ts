import type { Activity, Lap, StreamPoint, SwimStroke } from '../types'
import type { Key } from './i18n'
import { timeAtDistance } from './series'

/** English names of the FIT swim strokes, also the translation keys. */
export const STROKE_LABEL: Record<SwimStroke, Key> = {
  freestyle: 'Freestyle',
  backstroke: 'Backstroke',
  breaststroke: 'Breaststroke',
  butterfly: 'Butterfly',
  drill: 'Drill',
  mixed: 'Mixed',
  im: 'IM',
}

export function isSwim(activity: Pick<Activity, 'sport'>): boolean {
  return activity.sport === 'swim'
}

/** Seconds per 100 m. Null when the lap has no distance. */
export function pacePer100(distanceM: number, seconds: number): number | null {
  if (distanceM <= 0 || seconds <= 0) return null
  return (seconds / distanceM) * 100
}

/** Seconds per km. Null when there is no distance. */
export function pacePerKm(distanceM: number, seconds: number): number | null {
  if (distanceM <= 0 || seconds <= 0) return null
  return seconds / (distanceM / 1000)
}

export function strokesPerLength(lap: Pick<Lap, 'lengths' | 'strokes'>): number | null {
  if (!lap.lengths || lap.lengths <= 0 || lap.strokes === null) return null
  return lap.strokes / lap.lengths
}

/** SWOLF: seconds per length plus strokes per length, as the watch shows it. */
export function swolf(lap: Pick<Lap, 'lengths' | 'strokes' | 'timerSec'>): number | null {
  if (!lap.lengths || lap.lengths <= 0 || lap.timerSec <= 0) return null
  return Math.round(lap.timerSec / lap.lengths + (lap.strokes ?? 0) / lap.lengths)
}

/** Runs store one foot per minute in FIT; people read both feet. A value already above 120 is kept. */
export function stepsPerMinute(cadence: number | null | undefined): number | null {
  if (cadence === null || cadence === undefined || cadence <= 0) return null
  return cadence < 120 ? cadence * 2 : cadence
}

export type SwimTotals = {
  /** Clock time of every lap, rests included. */
  activeSec: number
  /** Clock time of the swimming laps only. */
  swimSec: number
  distanceM: number
  lengths: number
  pace100: number | null
  swolf: number | null
  strokesPerLength: number | null
}

/** Session figures of a pool swim, added up from its laps. Null when the activity has no laps. */
export function swimTotals(activity: Pick<Activity, 'laps' | 'sessionPace100' | 'sessionSwolf' | 'sessionStrokesPerLength'>): SwimTotals | null {
  const laps = activity.laps ?? []
  if (laps.length === 0) return null
  const sum = (items: Lap[], pick: (lap: Lap) => number) => items.reduce((total, lap) => total + pick(lap), 0)
  const active = laps.filter((lap) => lap.kind === 'active')
  const withLengths = (items: Lap[]) => items.filter((lap) => lap.lengths && lap.lengths > 0)
  // Garmin leaves drill intervals (no stroke count) out of its pace, SWOLF and strokes per length. So does the fallback.
  const scored = active.filter((lap) => lap.stroke !== 'drill')
  const basis = scored.length > 0 ? scored : active
  const counted = withLengths(basis)
  const basisLengths = sum(counted, (lap) => lap.lengths ?? 0)
  const basisStrokes = sum(counted, (lap) => lap.strokes ?? 0)
  const basisLengthSec = sum(counted, (lap) => lap.timerSec)
  const computedStrokes = basisLengths > 0 && counted.some((lap) => lap.strokes !== null) ? basisStrokes / basisLengths : null
  return {
    activeSec: sum(laps, (lap) => lap.timerSec),
    swimSec: sum(active, (lap) => lap.timerSec),
    distanceM: sum(active, (lap) => lap.distanceM),
    lengths: sum(withLengths(active), (lap) => lap.lengths ?? 0),
    // Garmin's own session figures come first; the ones computed from the laps are the fallback.
    pace100: activity.sessionPace100 ?? pacePer100(sum(basis, (lap) => lap.distanceM), sum(basis, (lap) => lap.timerSec)),
    swolf: activity.sessionSwolf ?? (basisLengths > 0 ? Math.round(basisLengthSec / basisLengths + basisStrokes / basisLengths) : null),
    strokesPerLength: activity.sessionStrokesPerLength ?? computedStrokes,
  }
}

/** The interval or rest a session second falls in, with its 1-based number. Laps are in file order, rests included. */
export function lapAt(laps: Lap[], seconds: number): { lap: Lap; number: number } | null {
  for (let index = 0; index < laps.length; index += 1) {
    const lap = laps[index]
    const length = lap.elapsedSec || lap.timerSec
    if (seconds >= lap.startSec && seconds < lap.startSec + length) return { lap, number: index + 1 }
  }
  return null
}

/** One interval or rest as a stretch of the session timeline, for tinting the charts. `key` is its 1-based number. */
export type SwimBand = { key: number; kind: Lap['kind']; from: number; to: number }

/** The laps as stretches of time inside `0..endSec`. Laps outside it are dropped. */
export function swimBands(laps: Lap[], endSec: number): SwimBand[] {
  return laps.flatMap((lap, index) => {
    const from = Math.max(0, lap.startSec)
    const to = Math.min(endSec, lap.startSec + (lap.elapsedSec || lap.timerSec))
    return to > from ? [{ key: index + 1, kind: lap.kind, from, to }] : []
  })
}

/** `25m`, or `25yd` for a pool the watch measured in yards. */
export function poolLabel(activity: Pick<Activity, 'poolLengthM' | 'poolUnit'>, separator = ''): string | null {
  const meters = activity.poolLengthM
  if (!meters || meters <= 0) return null
  if (activity.poolUnit === 'yd') return `${trim(meters / 0.9144)}${separator}yd`
  return `${trim(meters)}${separator}m`
}

function trim(value: number): string {
  const rounded = Math.round(value * 10) / 10
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1)
}

/** Fixed-distance blocks of the stream as laps, for activities whose file has no laps. A last block under 200 m is dropped. */
export function streamSplits(stream: StreamPoint[], splitM = 1000): Lap[] {
  if (stream.length < 2 || splitM < 100) return []
  const end = stream[stream.length - 1].d
  const laps: Lap[] = []
  for (let start = 0; start < end && laps.length < 200; start += splitM) {
    const stop = Math.min(start + splitM, end)
    if (stop - start < 200) continue
    const from = timeAtDistance(stream, start)
    const to = timeAtDistance(stream, stop)
    if (to <= from) continue
    const inside = stream.filter((point) => point.d >= start && point.d <= stop)
    const heart = inside.map((point) => point.hr).filter((value): value is number => value !== null && value > 0)
    const cadence = inside.map((point) => point.cad).filter((value): value is number => value !== null && value > 0)
    let ascent = 0
    for (let index = 1; index < inside.length; index += 1) {
      const rise = (inside[index].alt ?? 0) - (inside[index - 1].alt ?? 0)
      if (inside[index].alt !== null && inside[index - 1].alt !== null && rise > 0) ascent += rise
    }
    laps.push({
      kind: 'active',
      startSec: from,
      timerSec: to - from,
      elapsedSec: to - from,
      distanceM: stop - start,
      avgHr: heart.length ? heart.reduce((sum, value) => sum + value, 0) / heart.length : null,
      maxHr: heart.length ? Math.max(...heart) : null,
      avgSpeed: (stop - start) / (to - from),
      avgCadence: cadence.length ? cadence.reduce((sum, value) => sum + value, 0) / cadence.length : null,
      ascentM: inside.some((point) => point.alt !== null) ? ascent : null,
      stroke: null,
      lengths: null,
      strokes: null,
    })
  }
  return laps
}

/** The laps to show and copy: the file's own laps, else 1 km splits of the stream. */
export function lapsOrSplits(activity: Pick<Activity, 'laps' | 'stream' | 'sport'>): { laps: Lap[]; fromStream: boolean } {
  if (activity.laps && activity.laps.length > 0) return { laps: activity.laps, fromStream: false }
  if (isSwim(activity)) return { laps: [], fromStream: false }
  return { laps: streamSplits(activity.stream ?? []), fromStream: true }
}
