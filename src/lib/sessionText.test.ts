import { describe, expect, it } from 'vitest'
import type { Activity, Lap } from '../types'
import { clock, hasSwimLengths, sessionText, stamp } from './sessionText'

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

const base = (patch: Partial<Activity>): Activity => ({
  id: 'a',
  name: 'Session',
  type: 'Run',
  sport: 'run',
  date: new Date(2026, 11, 2, 13, 9).toISOString(),
  movingSec: 0,
  elapsedSec: 0,
  distanceM: 0,
  elevationM: 0,
  avgHr: null,
  track: [],
  stream: [],
  ...patch,
})

describe('clock', () => {
  it('writes minutes and seconds, and hours past one hour', () => {
    expect(clock(369)).toBe('6:09')
    expect(clock(2438)).toBe('40:38')
    expect(clock(3723)).toBe('1:02:03')
    expect(clock(-5)).toBe('0:00')
  })
})

describe('stamp', () => {
  it('uses the local wall clock', () => {
    expect(stamp(new Date(2026, 11, 2, 13, 9).toISOString())).toBe('2026-12-02 13:09')
  })
})

describe('sessionText for a pool swim', () => {
  const swim = base({
    name: 'Pool Swim',
    type: 'Swim',
    sport: 'swim',
    subSport: 'lap_swimming',
    poolLengthM: 25,
    poolUnit: 'm',
    distanceM: 375,
    movingSec: 558,
    elapsedSec: 600,
    avgHr: 136,
    maxHr: 167,
    laps: [
      lap({ timerSec: 368.7, elapsedSec: 368.7, distanceM: 325, lengths: 13, strokes: 148, stroke: 'mixed', avgHr: 126 }),
      lap({ kind: 'rest', timerSec: 30, elapsedSec: 30, avgHr: 110 }),
      lap({ timerSec: 118.9, elapsedSec: 118.9, distanceM: 50, lengths: 2, strokes: 0, stroke: 'drill', avgHr: 119 }),
      lap({ kind: 'rest', timerSec: 40, elapsedSec: 40 }),
    ],
  })

  it('lists every interval and every rest in the documented format', () => {
    expect(sessionText(swim)).toBe(
      [
        'Session 1: Pool Swim',
        '',
        '**Date:** 2026-12-02 13:09 | **Sport:** Swimming (`lap_swimming`) | **Pool:** 25m | **Distance:** 375 m | **Active Time:** 9:18 | **Elapsed:** 10:00 | **Avg Pace:** 1:53 /100m | **HR:** Avg 136 / Max 167 bpm | **Avg SWOLF:** 40 | **Avg Strokes/Len:** 11.4',
        '- #1 [Interval 1] 325 m in 6:09 | 1:53/100m | Mixed | SWOLF 40 | 11.4 strk/L | 126 bpm',
        '- #2 [Rest] 0:30',
        '- #3 [Interval 3] 50 m in 1:59 | 3:58/100m | Drill | SWOLF 59 | 0.0 strk/L | 119 bpm',
        '- #4 [Rest] 0:40',
      ].join('\n'),
    )
  })

  it('numbers the session and leaves out what the file does not say', () => {
    const bare = { ...swim, poolLengthM: null, subSport: null, avgHr: null, maxHr: null, laps: [lap({ timerSec: 60, distanceM: 50 })] }
    const text = sessionText(bare, 3)
    expect(text.split('\n')[0]).toBe('Session 3: Pool Swim')
    expect(text).toContain('**Sport:** Swimming | **Distance:** 375 m')
    expect(text).not.toContain('**Pool:**')
    expect(text).not.toContain('**HR:**')
    expect(text).toContain('- #1 [Interval 1] 50 m in 1:00 | 2:00/100m')
  })

  it('writes the Garmin pace, SWOLF and strokes per length in the header when the summary has them', () => {
    const header = sessionText({ ...swim, metrics: { swim: { pace100: 124, swolf: 44, strokesPerLength: 12.5 } } }).split('\n')[2]
    expect(header).toContain('**Avg Pace:** 2:04 /100m')
    expect(header).toContain('**Avg SWOLF:** 44 | **Avg Strokes/Len:** 12.5')
  })

  it('shows a yard pool in yards', () => {
    expect(sessionText({ ...swim, poolLengthM: 22.86, poolUnit: 'yd' })).toContain('**Pool:** 25yd')
  })

  it('infers lap swimming from the pool length when the sub sport is missing', () => {
    expect(sessionText({ ...swim, subSport: null })).toContain('**Sport:** Swimming (`lap_swimming`)')
  })

  it('lists every 25 m / 50 m length individually when mode is lengths', () => {
    const withLengths: Activity = {
      ...swim,
      laps: [
        lap({
          timerSec: 45,
          elapsedSec: 45,
          distanceM: 50,
          lengths: 2,
          strokes: 23,
          stroke: 'freestyle',
          lengthItems: [
            { timerSec: 22, strokes: 11, stroke: 'freestyle' },
            { timerSec: 23, strokes: 12, stroke: null },
          ],
        }),
        lap({ kind: 'rest', timerSec: 20, elapsedSec: 20 }),
        lap({ timerSec: 60, elapsedSec: 60, distanceM: 50, lengths: 2, strokes: 0, stroke: 'drill' }),
      ],
    }
    expect(hasSwimLengths(swim)).toBe(false)
    expect(hasSwimLengths(withLengths)).toBe(true)
    const lines = sessionText(withLengths, 1, 'lengths').split('\n').slice(3)
    expect(lines).toEqual([
      '- #1 [Length 1 · Int 1] 25 m in 0:22 | 1:28/100m | Freestyle | SWOLF 33 | 11 strk',
      '- #2 [Length 2 · Int 1] 25 m in 0:23 | 1:32/100m | Freestyle | SWOLF 35 | 12 strk',
      '- [Rest] 0:20',
      '- #3 [Interval 3] 50 m in 1:00 | 2:00/100m | Drill | SWOLF 30 | 0.0 strk/L',
    ])
  })
})

describe('sessionText for a run', () => {
  const run = base({
    name: 'Track Tuesday',
    subSport: 'track',
    distanceM: 4200,
    movingSec: 1260,
    elapsedSec: 1300,
    elevationM: 12,
    avgHr: 150,
    maxHr: 178,
    avgCadence: 86,
    laps: [
      lap({ timerSec: 300, distanceM: 1000, avgHr: 145, maxHr: 152, avgCadence: 85, ascentM: 4 }),
      lap({ kind: 'rest', timerSec: 90, distanceM: 0, avgHr: 120 }),
      lap({ timerSec: 210, distanceM: 1000, avgHr: 172, maxHr: 178, avgCadence: 92.5 }),
    ],
  })

  it('writes the header and one line per lap', () => {
    expect(sessionText(run)).toBe(
      [
        'Session 1: Track Tuesday',
        '',
        '**Date:** 2026-12-02 13:09 | **Sport:** Running (`track`) | **Distance:** 4.20 km | **Moving Time:** 21:00 | **Elapsed:** 21:40 | **Avg Pace:** 5:00 /km | **HR:** Avg 150 / Max 178 bpm | **Elevation:** +12 m | **Avg Cadence:** 172 spm',
        '- #1 [Lap 1] 1.00 km in 5:00 | 5:00/km | 145 bpm (max 152) | 170 spm | +4 m',
        '- #2 [Rest] 1:30 | 120 bpm',
        '- #3 [Lap 3] 1.00 km in 3:30 | 3:30/km | 172 bpm (max 178) | 185 spm',
      ].join('\n'),
    )
  })

  it('falls back to 1 km splits of the stream when the file has no laps', () => {
    const stream = Array.from({ length: 41 }, (_, index) => ({ t: index * 15, d: index * 50, alt: null, hr: 140, cad: null, speed: 3.33 }))
    const text = sessionText({ ...run, laps: undefined, subSport: null, avgCadence: null, maxHr: null, stream, distanceM: 2000, movingSec: 600 })
    expect(text).toContain('**Sport:** Running |')
    expect(text).toContain('**HR:** Avg 150 / Max 140 bpm')
    expect(text).toContain('- #1 [Km 1] 1.00 km in 5:00 | 5:00/km | 140 bpm (max 140)')
    expect(text).toContain('- #2 [Km 2] 1.00 km in 5:00')
  })

  it('gives a ride a speed and rpm', () => {
    const ride = base({ sport: 'ride', type: 'Ride', name: 'Spin', distanceM: 30000, movingSec: 3600, elapsedSec: 3600, avgCadence: 88, laps: [lap({ timerSec: 1800, distanceM: 15000, avgCadence: 90 })] })
    const text = sessionText(ride)
    expect(text).toContain('**Sport:** Cycling | **Distance:** 30.00 km | **Moving Time:** 1:00:00 | **Elapsed:** 1:00:00 | **Avg Speed:** 30.0 km/h')
    expect(text).toContain('**Avg Cadence:** 88 rpm')
    expect(text).toContain('- #1 [Lap 1] 15.00 km in 30:00 | 30.0 km/h | 90 rpm')
  })
})
