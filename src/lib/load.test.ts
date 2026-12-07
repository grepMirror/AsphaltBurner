import { describe, expect, it } from 'vitest'
import type { Activity, Sport } from '../types'
import { buildLoadWeeks, LOAD_SPORTS, loadActivities, periodZoneShares } from './load'

const now = new Date(2026, 10, 18, 12)
const session = (id: string, sport: Sport, distanceM: number): Activity => ({
  id,
  name: id,
  type: sport === 'swim' ? 'Swim' : sport === 'ride' ? 'Ride' : 'Run',
  sport,
  date: new Date(2026, 10, 17, 8).toISOString(),
  movingSec: 3600,
  elapsedSec: 3600,
  distanceM,
  elevationM: 0,
  avgHr: 140,
  track: [],
  stream: [],
})

describe('loadActivities', () => {
  const week = [session('run', 'run', 10_000), session('swim', 'swim', 2_000), session('ride', 'ride', 40_000)]

  it('counts only runs for now', () => {
    expect(LOAD_SPORTS).toEqual(['run'])
    expect(loadActivities(week).map((activity) => activity.id)).toEqual(['run'])
  })

  it('takes another sport back when it is listed', () => {
    expect(loadActivities(week, ['run', 'swim']).map((activity) => activity.id)).toEqual(['run', 'swim'])
  })

  it('keeps swim metres and hours out of the load bars and the zone time', () => {
    const kept = loadActivities(week)
    const km = buildLoadWeeks(kept, 'current', null, 'volume', '3', 190, undefined, now).reduce((sum, bar) => sum + bar.total, 0)
    expect(km).toBeCloseTo(10)
    const seconds = periodZoneShares(kept, 'current', null, '3', 190, undefined, now).reduce((sum, share) => sum + share.seconds, 0)
    expect(seconds).toBe(3600)
  })
})
