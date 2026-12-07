import type { Activity, DateWindow, Sport } from '../types'
import { fmtDate, t, weekdayName, type Key } from './i18n'
import { heartRateZone, intensityFromHeartRate, INTENSITY_COLOR, type HrBasis, type ZoneEdges, DEFAULT_ZONES } from './intensity'
import { formatDayInput, formatWindow, parseDay, startOfWeek, windowBounds } from './period'

export type LoadRange = 'current' | '4w' | '8w' | '12w' | 'custom'
export type LoadMetric = 'volume' | 'hour' | 'elevation'
export type ZoneStyle = '5' | '3'

export type ZoneBand = {
  key: string
  /** Translated when read, so a render always shows the current language. */
  readonly label: string
  color: string
  zone: number
}

function makeBand(key: string, label: Key, color: string, zone: number): ZoneBand {
  return {
    key,
    get label() {
      return t(label)
    },
    color,
    zone,
  }
}

export const ZONE_BANDS: Record<ZoneStyle, ZoneBand[]> = {
  '5': [
    makeBand('z1', 'Z1', '#1F6F8B', 1),
    makeBand('z2', 'Z2', '#5EB0C8', 2),
    makeBand('z3', 'Z3', '#FACC15', 3),
    makeBand('z4', 'Z4', '#FB923C', 4),
    makeBand('z5', 'Z5', '#DC2626', 5),
  ],
  '3': [
    makeBand('easy', 'Easy', INTENSITY_COLOR.easy, 1),
    makeBand('medium', 'Medium', INTENSITY_COLOR.medium, 3),
    makeBand('hard', 'Hard', INTENSITY_COLOR.hard, 4),
  ],
}

export type LoadWeek = {
  label: string
  start: number
  values: Record<string, number>
  total: number
  /** Percent change against the previous bar. Empty on the first bar and when the previous bar is zero. */
  change: number | null
}

export type ZoneShare = {
  key: string
  label: string
  color: string
  seconds: number
  value: number
}

const GAP_CAP_SEC = 180

/**
 * Sports the training load counts. Swim metres would swell the km bars (and rides the hours), so only runs
 * count for now; add a sport here to count it again.
 */
export const LOAD_SPORTS: readonly Sport[] = ['run']

export function loadActivities(activities: Activity[], sports: readonly Sport[] = LOAD_SPORTS): Activity[] {
  return activities.filter((activity) => sports.includes(activity.sport))
}

export function loadBounds(range: LoadRange, custom: DateWindow | null, now = new Date()): { start: number; end: number } {
  if (range === 'custom' && custom) return windowBounds(custom)
  const end = new Date(now)
  end.setHours(23, 59, 59, 999)
  const start = startOfWeek(end)
  if (range === 'current') {
    const sunday = new Date(start)
    sunday.setDate(sunday.getDate() + 6)
    sunday.setHours(23, 59, 59, 999)
    return { start: start.getTime(), end: sunday.getTime() }
  }
  const weeks = range === '4w' ? 4 : range === '12w' ? 12 : 8
  start.setDate(start.getDate() - (weeks - 1) * 7)
  return { start: start.getTime(), end: end.getTime() }
}

export function loadWindowLabel(range: LoadRange, custom: DateWindow | null, now = new Date()): string {
  const bounds = loadBounds(range, custom, now)
  return formatWindow({ start: formatDayInput(new Date(bounds.start)), end: formatDayInput(new Date(bounds.end)) })
}

function bandSlot(hr: number, maxHr: number, style: ZoneStyle, zones: ZoneEdges, basis?: HrBasis): number {
  if (style === '5') return heartRateZone(hr, maxHr, zones, basis) - 1
  const level = intensityFromHeartRate(hr, maxHr, zones, basis)
  if (level === 'medium') return 1
  if (level === 'hard') return 2
  return 0
}

/** Share of the session in each displayed band. A session with only an average heart rate counts entirely in that band. */
export function zoneFractions(activity: Activity, maxHr: number, style: ZoneStyle = '5', zones: ZoneEdges = DEFAULT_ZONES, basis?: HrBasis): number[] | null {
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

function metricAmount(activity: Activity, metric: LoadMetric): number {
  if (metric === 'hour') return activity.movingSec / 3600
  if (metric === 'elevation') return activity.elevationM
  return activity.distanceM / 1000
}

export function buildLoadWeeks(activities: Activity[], range: LoadRange, custom: DateWindow | null, metric: LoadMetric, style: ZoneStyle, maxHr: number, zones: ZoneEdges = DEFAULT_ZONES, now = new Date(), basis?: HrBasis): LoadWeek[] {
  const bounds = loadBounds(range, custom, now)
  const byDay = range === 'current'
  const bands = ZONE_BANDS[style]
  const starts: Date[] = []
  const cursor = byDay ? new Date(bounds.start) : startOfWeek(new Date(bounds.start))
  cursor.setHours(0, 0, 0, 0)
  const step = byDay ? 1 : 7
  while (cursor.getTime() <= bounds.end && starts.length < (byDay ? 7 : 60)) {
    starts.push(new Date(cursor))
    cursor.setDate(cursor.getDate() + step)
  }
  if (starts.length === 0) starts.push(byDay ? new Date(bounds.start) : startOfWeek(new Date(bounds.end)))

  const weeks = starts.map((start) => {
    const next = new Date(start)
    next.setDate(next.getDate() + step)
    const values: Record<string, number> = {}
    for (const band of bands) values[band.key] = 0
    for (const activity of activities) {
      const time = new Date(activity.date).getTime()
      if (Number.isNaN(time) || time < start.getTime() || time >= next.getTime() || time < bounds.start || time > bounds.end) continue
      const fractions = zoneFractions(activity, maxHr, style, zones, basis)
      if (!fractions) continue
      const amount = metricAmount(activity, metric)
      fractions.forEach((fraction, zone) => {
        const band = bands[zone]
        if (band) values[band.key] += amount * fraction
      })
    }
    const total = bands.reduce((sum, band) => sum + values[band.key], 0)
    return {
      label: byDay
        ? weekdayName((start.getDay() + 6) % 7, 'short')
        : fmtDate(start, { day: 'numeric', month: 'short' }),
      start: start.getTime(),
      values,
      total,
      change: null as number | null,
    }
  })

  for (let index = 1; index < weeks.length; index += 1) {
    const previous = weeks[index - 1].total
    if (previous > 0) weeks[index].change = ((weeks[index].total - previous) / previous) * 100
  }
  return weeks
}

export function periodZoneShares(activities: Activity[], range: LoadRange, custom: DateWindow | null, style: ZoneStyle, maxHr: number, zones: ZoneEdges = DEFAULT_ZONES, now = new Date(), basis?: HrBasis): ZoneShare[] {
  const bounds = loadBounds(range, custom, now)
  const bands = ZONE_BANDS[style]
  const seconds = bands.map(() => 0)
  for (const activity of activities) {
    const time = new Date(activity.date).getTime()
    if (Number.isNaN(time) || time < bounds.start || time > bounds.end) continue
    const fractions = zoneFractions(activity, maxHr, style, zones, basis)
    if (!fractions) continue
    fractions.forEach((fraction, zone) => {
      if (seconds[zone] !== undefined) seconds[zone] += activity.movingSec * fraction
    })
  }
  return bands.map((band, index) => ({
    key: band.key,
    label: band.label,
    color: band.color,
    seconds: seconds[index],
    value: seconds[index],
  }))
}

export function suggestCustomWindow(now = new Date()): DateWindow {
  const bounds = loadBounds('8w', null, now)
  return { start: formatDayInput(new Date(bounds.start)), end: formatDayInput(new Date(bounds.end)) }
}

export function parseCustomDraft(start: string, end: string): DateWindow | null {
  if (!start || !end) return null
  const from = parseDay(start)
  const to = parseDay(end)
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) return null
  return from.getTime() <= to.getTime() ? { start, end } : { start: end, end: start }
}

/** ponytail: one check for the current-week day buckets. `npx tsx src/lib/load.ts` */
const entry = (globalThis as { process?: { argv?: string[] } }).process?.argv?.[1]
if (entry?.endsWith('load.ts')) {
  const now = new Date(2026, 10, 17, 12)
  const tuesday = { id: 'tue', name: 'Tue', type: 'Run', sport: 'run', date: now.toISOString(), movingSec: 3600, elapsedSec: 3600, distanceM: 10_000, elevationM: 0, avgHr: 140, track: [], stream: [] } as Activity
  const bars = buildLoadWeeks([tuesday], 'current', null, 'volume', '3', 180, undefined, now)
  const labels = bars.map((bar) => bar.label).join()
  const hit = bars.filter((bar) => bar.total > 0)
  const week = [0, 1, 2, 3, 4, 5, 6].map((day) => weekdayName(day, 'short'))
  if (labels !== week.join() || hit.length !== 1 || hit[0].label !== week[1]) {
    throw new Error(`current week: ${labels} hit ${hit.map((bar) => bar.label).join()}`)
  }
}
