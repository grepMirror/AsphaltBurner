import { describe, expect, it } from 'vitest'
import type { Lap } from '../types'
import { lapAt, lapsOrSplits, poolLabel, stepsPerMinute, streamSplits, strokesPerLength, swimBands, swimTotals, swolf } from './laps'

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

describe('swim lap figures', () => {
  it('computes SWOLF and strokes per length', () => {
    const interval = lap({ timerSec: 368.7, distanceM: 325, lengths: 13, strokes: 148 })
    expect(swolf(interval)).toBe(40)
    expect(strokesPerLength(interval)?.toFixed(1)).toBe('11.4')
    expect(swolf(lap({ timerSec: 30 }))).toBeNull()
    expect(strokesPerLength(lap({ lengths: 2, strokes: null }))).toBeNull()
  })

  it('finds the interval or rest a second falls in', () => {
    const laps = [
      lap({ startSec: 0, timerSec: 90, elapsedSec: 90, distanceM: 100 }),
      lap({ kind: 'rest', startSec: 90, timerSec: 30, elapsedSec: 30 }),
      lap({ startSec: 120, timerSec: 60, elapsedSec: 60, distanceM: 50 }),
    ]
    expect(lapAt(laps, 0)).toMatchObject({ number: 1 })
    expect(lapAt(laps, 89.9)).toMatchObject({ number: 1 })
    expect(lapAt(laps, 90)?.lap.kind).toBe('rest')
    expect(lapAt(laps, 150)).toMatchObject({ number: 3 })
    expect(lapAt(laps, 180)).toBeNull()
    expect(lapAt([], 5)).toBeNull()
  })

  it('turns the laps into stretches of the timeline, clipped to the chart', () => {
    const laps = [
      lap({ startSec: 0, timerSec: 90, elapsedSec: 90 }),
      lap({ kind: 'rest', startSec: 90, timerSec: 30, elapsedSec: 30 }),
      lap({ startSec: 120, timerSec: 60, elapsedSec: 60 }),
      lap({ startSec: 400, timerSec: 60, elapsedSec: 60 }),
    ]
    expect(swimBands(laps, 150)).toEqual([
      { key: 1, kind: 'active', from: 0, to: 90 },
      { key: 2, kind: 'rest', from: 90, to: 120 },
      { key: 3, kind: 'active', from: 120, to: 150 },
    ])
  })

  it('leaves drill intervals out of pace, SWOLF and strokes per length, as Garmin does', () => {
    const totals = swimTotals({
      laps: [
        lap({ timerSec: 100, distanceM: 100, lengths: 4, strokes: 48, stroke: 'freestyle' }),
        lap({ timerSec: 120, distanceM: 50, lengths: 2, strokes: 0, stroke: 'drill' }),
      ],
    })
    // Without the drill: 100 s per 100 m, 25 s + 12 strokes per length. The drill still counts in distance and lengths.
    expect(totals).toMatchObject({ pace100: 100, swolf: 37, strokesPerLength: 12, distanceM: 150, lengths: 6, swimSec: 220 })
    // A session of drills only falls back to all its intervals.
    expect(swimTotals({ laps: [lap({ timerSec: 120, distanceM: 50, lengths: 2, strokes: 0, stroke: 'drill' })] })).toMatchObject({ pace100: 240, swolf: 60 })
  })

  it('adds up a session from its intervals and keeps rests out of pace and SWOLF', () => {
    const totals = swimTotals({
      laps: [
        lap({ timerSec: 100, distanceM: 100, lengths: 4, strokes: 40 }),
        lap({ kind: 'rest', timerSec: 60 }),
        lap({ timerSec: 100, distanceM: 100, lengths: 4, strokes: 48 }),
      ],
    })
    expect(totals).toMatchObject({ activeSec: 260, swimSec: 200, distanceM: 200, lengths: 8, pace100: 100, swolf: 36, strokesPerLength: 11 })
    expect(swimTotals({ laps: [] })).toBeNull()
    // Garmin's session figures are shown before the ones computed from the laps.
    const fromGarmin = swimTotals({
      laps: [lap({ timerSec: 100, distanceM: 100, lengths: 4, strokes: 40 })],
      sessionPace100: 90,
      sessionSwolf: 44,
      sessionStrokesPerLength: 9.5,
    })
    expect(fromGarmin).toMatchObject({ pace100: 90, strokesPerLength: 9.5, swolf: 44 })
    expect(swimTotals({})).toBeNull()
  })

  it('writes the pool length', () => {
    expect(poolLabel({ poolLengthM: 25 })).toBe('25m')
    expect(poolLabel({ poolLengthM: 33.33 }, ' ')).toBe('33.3 m')
    expect(poolLabel({ poolLengthM: 22.86, poolUnit: 'yd' })).toBe('25yd')
    expect(poolLabel({ poolLengthM: null })).toBeNull()
  })
})

describe('stepsPerMinute', () => {
  it('doubles the one-foot FIT cadence and keeps a value already in steps', () => {
    expect(stepsPerMinute(86)).toBe(172)
    expect(stepsPerMinute(172)).toBe(172)
    expect(stepsPerMinute(null)).toBeNull()
  })
})

describe('streamSplits and lapsOrSplits', () => {
  const stream = Array.from({ length: 51 }, (_, index) => ({ t: index * 12, d: index * 50, alt: 100 + (index % 2), hr: 150, cad: 88, speed: null }))

  it('cuts the stream in 1 km blocks and drops a last block under 200 m', () => {
    const splits = streamSplits(stream)
    expect(splits.map((split) => Math.round(split.distanceM))).toEqual([1000, 1000, 500])
    expect(streamSplits(stream.slice(0, 43)).map((split) => Math.round(split.distanceM))).toEqual([1000, 1000])
    expect(Math.round(splits[0].timerSec)).toBe(240)
    expect(splits[0]).toMatchObject({ avgHr: 150, maxHr: 150, avgCadence: 88, kind: 'active' })
    expect(streamSplits(stream.slice(0, 4))).toEqual([])
  })

  it('prefers the laps of the file, and never invents splits for a swim', () => {
    const laps = [lap({ distanceM: 1000, timerSec: 300 })]
    expect(lapsOrSplits({ sport: 'run', laps, stream })).toEqual({ laps, fromStream: false })
    expect(lapsOrSplits({ sport: 'run', laps: [], stream }).fromStream).toBe(true)
    expect(lapsOrSplits({ sport: 'swim', stream })).toEqual({ laps: [], fromStream: false })
  })
})
