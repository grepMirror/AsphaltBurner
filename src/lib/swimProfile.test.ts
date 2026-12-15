import { describe, expect, it } from 'vitest'
import type { Activity, Lap } from '../types'
import { buildSwolfSeries, buildSwimPaceCost, poolLengthLabel, poolLengthsOf, swimPaceRows } from './swimProfile'

const lap = (patch: Partial<Lap> = {}): Lap => ({
  kind: 'active',
  startSec: 0,
  timerSec: 100,
  elapsedSec: 100,
  distanceM: 100,
  avgHr: 140,
  maxHr: null,
  avgSpeed: null,
  avgCadence: null,
  ascentM: null,
  stroke: 'freestyle',
  lengths: 4,
  strokes: 40,
  ...patch,
})

const swim = (patch: Partial<Activity>): Activity => ({
  id: 'swim',
  name: 'Pool',
  type: 'swimming',
  sport: 'swim',
  date: '2026-06-01T08:00:00',
  movingSec: 0,
  elapsedSec: 0,
  distanceM: 0,
  elevationM: 0,
  avgHr: null,
  track: [],
  stream: [],
  poolLengthM: 25,
  laps: [],
  ...patch,
})

/** `count` laps at `pace` seconds per 100 m, each lasting `seconds`. */
function effort(id: string, hr: number, pace: number, count: number, seconds = 100, date = '2026-06-01T08:00:00'): Activity {
  return swim({
    id,
    date,
    laps: Array.from({ length: count }, () => lap({
      timerSec: seconds,
      distanceM: (seconds / pace) * 100,
      avgHr: hr,
    })),
  })
}

describe('swim pace cost', () => {
  it('drops drills, rests, zero-stroke pool laps and a 1:00/100 m reading', () => {
    const model = buildSwimPaceCost([
      swim({
        id: 'mixed',
        laps: [
          lap({ timerSec: 60, distanceM: 100, avgHr: 150 }),
          lap({ stroke: 'drill', strokes: 10, avgHr: 120 }),
          lap({ kind: 'rest', timerSec: 30, distanceM: 0, avgHr: 90, strokes: 0, lengths: null }),
          lap({ strokes: 0, avgHr: 130 }),
          lap({ strokes: null, avgHr: 130 }),
          lap({ avgHr: 39 }),
          lap({ avgHr: 231 }),
          lap({ timerSec: 250, distanceM: 100, avgHr: 110 }),
          lap({ avgHr: 142 }),
        ],
      }),
      swim({
        id: 'open',
        poolLengthM: null,
        laps: [lap({ strokes: null, avgHr: 148, timerSec: 110, distanceM: 100 })],
      }),
    ])
    const paces = model.points.filter((point) => point.samples > 0).map((point) => point.pace)
    expect(paces).toEqual([100, 110])
    expect(model.points.find((point) => point.pace === 100)?.samples).toBe(1)
    expect(model.points.find((point) => point.pace === 110)?.median).toBe(148)
  })

  it('drops a heart-rate spike inside a bin and keeps a fast lap with a normal heart rate', () => {
    const spiked = Array.from({ length: 8 }, (_, index) => lap({ avgHr: 100 + index * 2 }))
    spiked.push(lap({ avgHr: 200 }), lap({ avgHr: 200 }))
    const model = buildSwimPaceCost([
      swim({ id: 'spike', laps: spiked }),
      effort('fast', 150, 80, 1),
    ])
    expect(model.points.find((point) => point.pace === 100)?.median).toBe(106)
    expect(model.points.find((point) => point.pace === 80)?.median).toBe(150)
  })

  it('keeps the untrimmed median when the fence would leave fewer than 8 laps', () => {
    const model = buildSwimPaceCost([
      swim({
        laps: [130, 135, 140, 145, 150, 155, 220, 220].map((hr) => lap({ avgHr: hr })),
      }),
    ])
    expect(model.points.find((point) => point.pace === 100)?.median).toBe(145)
  })

  it('stops one long swim from owning more than a quarter of a bin', () => {
    const model = buildSwimPaceCost([
      effort('long', 180, 100, 1, 1000),
      effort('a', 120, 100, 1),
      effort('b', 120, 100, 1),
      effort('c', 120, 100, 1),
      effort('d', 120, 100, 1),
    ])
    expect(model.points.find((point) => point.pace === 100)?.median).toBe(120)
  })

  it('draws a pace only when both periods have 20 laps and 3 swims', () => {
    const side = (hr: number, sessions: number, prefix: string) =>
      Array.from({ length: sessions }, (_, index) => effort(`${prefix}-${index}`, hr, 100, 7))
    const ready = swimPaceRows(buildSwimPaceCost(side(140, 3, 'now')).points, buildSwimPaceCost(side(150, 3, 'then')).points, false)
    expect(ready).toEqual([
      expect.objectContaining({ pace: 100, median: 140, before: 150, samples: 21, beforeSamples: 21 }),
    ])
    const thin = swimPaceRows(buildSwimPaceCost(side(140, 2, 'now')).points, buildSwimPaceCost(side(150, 3, 'then')).points, false)
    expect(thin).toEqual([])
  })

  it('fades a short bin, hides the slow default range, and hides a thin fast tail', () => {
    const solid = (hr: number, id: string) => effort(id, hr, 140, 7)
    const thin = (hr: number, id: string) => effort(id, hr, 100, 7, 2)
    const slow = (hr: number, id: string) => effort(id, hr, 200, 7)
    const now = ['a', 'b', 'c'].flatMap((id) => [solid(140, `s-${id}`), thin(130, `t-${id}`), slow(110, `w-${id}`)])
    const then = ['a', 'b', 'c'].flatMap((id) => [solid(150, `ps-${id}`), thin(145, `pt-${id}`), slow(120, `pw-${id}`)])
    const current = buildSwimPaceCost(now).points
    const prior = buildSwimPaceCost(then).points
    expect(swimPaceRows(current, prior, false).map((row) => row.pace)).toEqual([140])
    const all = swimPaceRows(current, prior, true)
    expect(all.find((row) => row.pace === 100)).toMatchObject({ median: null, medianThin: 130 })
    expect(all.find((row) => row.pace === 140)?.median).toBe(140)
    expect(all.find((row) => row.pace === 200)?.median).toBe(110)
    expect(all).toHaveLength((200 - 100) / 5 + 1)
  })
})

describe('SWOLF evolution', () => {
  it('weights SWOLF by length, keeps pool lengths apart, and centers a five-session trend', () => {
    const session = (id: string, date: string, swolfSeconds: number, meters = 25): Activity => swim({
      id,
      name: id,
      date,
      poolLengthM: meters,
      laps: [lap({
        timerSec: swolfSeconds * 4 - 40,
        distanceM: 100,
        lengths: 4,
        strokes: 40,
      })],
    })
    const series = [
      session('a', '2026-01-01', 30),
      session('b', '2026-01-08', 40),
      session('c', '2026-01-15', 50),
      session('d', '2026-01-22', 40),
      session('e', '2026-01-29', 30),
      session('long', '2026-01-10', 70, 50),
    ]
    expect(poolLengthsOf(series).map((group) => group.meters)).toEqual([25, 50])
    expect(poolLengthLabel(poolLengthsOf(series)[0])).toBe('25 m')
    const points = buildSwolfSeries(series, 25)
    expect(points.map((point) => point.swolf)).toEqual([30, 40, 50, 40, 30])
    expect(points.map((point) => point.pace100)).toEqual([80, 120, 160, 120, 80])
    expect(points.map((point) => point.trend)).toEqual([40, 40, 38, 40, 40])
    expect(buildSwolfSeries(series, 50).map((point) => point.name)).toEqual(['long'])
  })

  it('keeps 25 m and 50 m pools and drops a 25 yd pool, a 14 m pool and open water', () => {
    const groups = poolLengthsOf([
      swim({ id: 'short', poolLengthM: 25 }),
      swim({ id: 'long', poolLengthM: 50 }),
      swim({ id: 'yd', poolLengthM: 22.86, poolUnit: 'yd' }),
      swim({ id: 'odd', poolLengthM: 14 }),
      swim({ id: 'sea', poolLengthM: null, laps: [lap()] }),
    ])
    expect(groups.map((group) => poolLengthLabel(group))).toEqual(['25 m', '50 m'])
  })

  it('uses a stored SWOLF only when the session has no laps, and drops outlier sessions', () => {
    const activities = [
      swim({ id: 'stored', name: 'Stored', laps: undefined, metrics: { swim: { swolf: 42, pace100: 95 } } }),
      swim({ id: 'wild', name: 'Wild', laps: undefined, metrics: { swim: { swolf: 200, pace100: 95 } } }),
      swim({
        id: 'drill-only',
        name: 'Drills',
        metrics: { swim: { swolf: 40, pace100: 100 } },
        laps: [lap({ timerSec: 60, distanceM: 100, stroke: 'drill' })],
      }),
    ]
    const points = buildSwolfSeries(activities, 25)
    expect(points).toEqual([
      expect.objectContaining({ name: 'Stored', swolf: 42, pace100: 95, trend: 42 }),
    ])
  })
})
