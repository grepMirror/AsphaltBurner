import { describe, expect, it } from 'vitest'
import type { Activity, Lap } from '../types'
import { formatPaceOrSpeed } from './format'

const swim = (patch: Partial<Activity>): Activity =>
  ({ id: 's', name: 'Pool Swim', type: 'Swim', sport: 'swim', date: '2026-12-05T14:04:00Z', movingSec: 2143, elapsedSec: 2952, distanceM: 1600, elevationM: 0, avgHr: 141, track: [], stream: [], ...patch }) as Activity

const lap = (patch: Partial<Lap>): Lap => ({
  kind: 'active',
  startSec: 0,
  timerSec: 0,
  elapsedSec: 0,
  distanceM: 0,
  avgHr: null,
  maxHr: null,
  avgSpeed: null,
  avgCadence: null,
  ascentM: null,
  stroke: null,
  lengths: null,
  strokes: null,
  ...patch,
})

const pace = (activity: Activity) => formatPaceOrSpeed(activity).replace(/\s/g, ' ')

describe('formatPaceOrSpeed for a swim', () => {
  it('shows the Garmin session pace first, as the session page does', () => {
    // 1600 m in 35:43 moving is 2:14 /100 m; Garmin's own average (0.833 m/s) is 2:00.
    expect(pace(swim({}))).toBe('2:14 /100 m')
    expect(pace(swim({ metrics: { swim: { pace100: 100 / 0.833 } } }))).toBe('2:00 /100 m')
  })

  it('falls back to the laps without drill intervals, then to the moving time', () => {
    const laps = [
      lap({ timerSec: 100, distanceM: 100, lengths: 4, strokes: 48, stroke: 'freestyle' }),
      lap({ timerSec: 120, distanceM: 50, lengths: 2, strokes: 0, stroke: 'drill' }),
    ]
    expect(pace(swim({ laps, distanceM: 150, movingSec: 220 }))).toBe('1:40 /100 m')
    expect(pace(swim({ laps: [] }))).toBe('2:14 /100 m')
  })

  it('leaves runs on their moving time', () => {
    expect(pace(swim({ sport: 'run', type: 'Run', distanceM: 5000, movingSec: 1500 }))).toBe('5:00 /km')
  })
})
