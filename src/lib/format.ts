import type { Activity, Sport } from '../types'
import { fmtDate, num, type Key } from './i18n'
import { swimTotals } from './laps'

export const SPORTS: Sport[] = ['run', 'swim', 'ride', 'strength', 'other']

export const SPORT_LABEL: Record<Sport, Key> = {
  run: 'Run',
  swim: 'Swim',
  ride: 'Ride',
  strength: 'Strength',
  other: 'Other',
}

export const SPORT_COLOR: Record<Sport, string> = {
  run: '#38bdf8',
  swim: '#2dd4bf',
  ride: '#fbbf24',
  strength: '#f472b6',
  other: '#94a3b8',
}

/** Trail sessions are runs. Older saved bundles may still say `trail`. */
export function normalizeSport(sport: string): Sport {
  if (sport === 'run' || sport === 'trail') return 'run'
  if (sport === 'swim') return 'swim'
  if (sport === 'ride') return 'ride'
  if (sport === 'strength') return 'strength'
  return 'other'
}

export function formatDistance(meters: number): string {
  const km = meters / 1000
  if (km < 10) return `${num(km, 1)} km`
  return `${num(Math.round(km))} km`
}

export function formatHours(seconds: number): string {
  const hours = seconds / 3600
  if (hours < 10) return `${num(hours, 1)} h`
  return `${num(Math.round(hours))} h`
}

export function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  if (h <= 0) return `${m} min`
  return `${h}h ${String(m).padStart(2, '0')}`
}

export function formatWhen(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return fmtDate(date, { day: 'numeric', month: 'short', year: 'numeric' })
}

export function formatPaceOrSpeed(activity: Activity): string {
  // Strength has no pace: sets are not distance.
  if (activity.sport === 'strength') return '—'
  if (activity.distanceM <= 0 || activity.movingSec <= 0) return '—'
  if (activity.sport === 'ride') {
    const kmh = activity.distanceM / 1000 / (activity.movingSec / 3600)
    return `${num(kmh, 1)} km/h`
  }
  const swim = activity.sport === 'swim'
  // A swim shows Garmin's own pace, then the laps' (drill intervals left out), as the session page does.
  const swimPace = swim ? (activity.metrics?.swim?.pace100 ?? swimTotals(activity)?.pace100 ?? null) : null
  const total = Math.round(swimPace ?? activity.movingSec / (activity.distanceM / (swim ? 100 : 1000)))
  const minutes = Math.floor(total / 60)
  const seconds = total % 60
  return `${minutes}:${String(seconds).padStart(2, '0')} ${swim ? '/100 m' : '/km'}`
}
