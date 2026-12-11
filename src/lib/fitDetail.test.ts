import { describe, expect, it } from 'vitest'
import type { FitData } from 'fit-file-parser'
import { summaryFigures, summaryPoolLength, withFit } from './garmin'
import { activityOf } from './garminArchive'
import { fitDetail, fitSummary, sportFromType, strengthSetsOf, strengthTotals, type TrackFile } from './strava'
import type { Activity } from '../types'

const start = new Date('2026-12-02T12:09:00Z')
const at = (seconds: number) => new Date(start.getTime() + seconds * 1000)

/** A pool swim as a Garmin watch writes it: an interval, a rest, a drill interval. */
const poolSwim: FitData = {
  sessions: [{ start_time: start, sport: 'swimming', sub_sport: 'lap_swimming', pool_length: 25, pool_length_unit: 'metric', max_heart_rate: 167 }],
  laps: [
    { start_time: at(0), total_timer_time: 90, total_elapsed_time: 90, total_distance: 100, num_lengths: 4, first_length_index: 0, num_active_lengths: 4, total_cycles: 46, swim_stroke: 'freestyle', avg_heart_rate: 128, sport: 'swimming' },
    { start_time: at(90), total_timer_time: 30, total_elapsed_time: 30, total_distance: 0, num_lengths: 1, first_length_index: 4, num_active_lengths: 0, avg_heart_rate: 112, sport: 'swimming' },
    { start_time: at(120), total_timer_time: 118, total_elapsed_time: 118, total_distance: 50, num_active_lengths: 2, total_cycles: 0, swim_stroke: 4, sport: 'swimming' },
  ],
  lengths: [
    { length_type: 'active', total_strokes: 12, total_timer_time: 22 },
    { length_type: 'active', total_strokes: 11, total_timer_time: 22 },
    { length_type: 'active', total_strokes: 12, total_timer_time: 23 },
    { length_type: 'active', total_strokes: 12, total_timer_time: 23 },
    { length_type: 'idle', total_timer_time: 30 },
  ],
}

describe('fitDetail', () => {
  it('keeps every interval and rest of a pool swim, with the pool length', () => {
    const detail = fitDetail(poolSwim)
    expect(detail.poolLengthM).toBe(25)
    expect(detail.poolUnit).toBe('m')
    expect(detail.subSport).toBe('lap_swimming')
    expect(detail.maxHr).toBe(167)
    expect(detail.laps?.map((lap) => lap.kind)).toEqual(['active', 'rest', 'active'])
    const [first, rest, drill] = detail.laps ?? []
    // Strokes come from the length messages when the lap points at them.
    expect(first).toMatchObject({
      distanceM: 100,
      timerSec: 90,
      lengths: 4,
      strokes: 47,
      stroke: 'freestyle',
      avgHr: 128,
      startSec: 0,
      lengthItems: [
        { timerSec: 22, strokes: 12, stroke: null },
        { timerSec: 22, strokes: 11, stroke: null },
        { timerSec: 23, strokes: 12, stroke: null },
        { timerSec: 23, strokes: 12, stroke: null },
      ],
    })
    expect(rest).toMatchObject({ distanceM: 0, timerSec: 30, lengths: null, strokes: null, stroke: null, startSec: 90 })
    expect(rest?.lengthItems).toBeUndefined()
    // Without length messages the lap's own counters are used; the stroke can come as the enum number.
    expect(drill).toMatchObject({ distanceM: 50, lengths: 2, strokes: 0, stroke: 'drill', startSec: 120 })
    expect(drill?.lengthItems).toBeUndefined()
  })

  it('reads a yard pool and leaves land activities without a pool', () => {
    const yards = fitDetail({ ...poolSwim, sessions: [{ ...poolSwim.sessions![0], pool_length: 22.86, pool_length_unit: 'statute' }] })
    expect(yards).toMatchObject({ poolLengthM: 22.86, poolUnit: 'yd' })

    const run = fitDetail({
      sessions: [{ start_time: start, sport: 'running', sub_sport: 'trail', avg_cadence: 85, avg_fractional_cadence: 0.5 }],
      laps: [
        { start_time: at(0), total_timer_time: 300, total_distance: 1000, avg_cadence: 84, total_ascent: 12, sport: 'running' },
        { start_time: at(300), total_timer_time: 60, total_distance: 150, intensity: 'rest', sport: 'running' },
      ],
    })
    expect(run.poolLengthM).toBeNull()
    expect(run.poolUnit).toBeUndefined()
    expect(run.avgCadence).toBe(85.5)
    expect(run.laps?.map((lap) => [lap.kind, lap.distanceM, lap.stroke, lap.lengths])).toEqual([
      ['active', 1000, null, null],
      ['rest', 150, null, null],
    ])
  })

  it('keeps the watch session pace of a pool swim under metrics.swim', () => {
    // A real file: enhanced_avg_speed 0.806 m/s is 2:04 per 100 m.
    const detail = fitDetail({ ...poolSwim, sessions: [{ ...poolSwim.sessions![0], enhanced_avg_speed: 0.806 }] })
    expect(detail.metrics?.swim?.pace100).toBeCloseTo(124.07, 2)
    expect(fitDetail({ ...poolSwim, sessions: [{ ...poolSwim.sessions![0], avg_speed: 0.5 }] }).metrics?.swim?.pace100).toBeCloseTo(200, 5)
  })

  it('leaves the session pace empty when the file has none, and for land activities', () => {
    expect(fitDetail(poolSwim).metrics?.swim).toBeUndefined()
    expect(fitDetail({ sessions: [{ start_time: start, sport: 'running', avg_speed: 3 }], laps: [] }).metrics?.swim).toBeUndefined()
  })

  it('reads the power of a ride: session figures, work in kJ, lap power, indoor flag', () => {
    const ride = fitDetail({
      sessions: [{ start_time: start, sport: 'cycling', sub_sport: 'indoor_cycling', avg_power: 210, max_power: 480, normalized_power: 225, total_work: 1080000, intensity_factor: 0.8, training_stress_score: 65 }],
      laps: [{ start_time: at(0), total_timer_time: 600, total_distance: 5000, avg_power: 200, max_power: 400, sport: 'cycling' }],
    })
    expect(ride.avgPower).toBe(210)
    expect(ride.metrics?.ride).toEqual({ maxPower: 480, normalizedPower: 225, workKj: 1080, intensityFactor: 0.8, tss: 65, indoor: true })
    expect(ride.laps?.[0]).toMatchObject({ avgPower: 200, maxPower: 400 })
    expect(ride.metrics?.run).toBeUndefined()
  })

  it('reads the running power and leaves the bike figures out of a run', () => {
    const run = fitDetail({ sessions: [{ start_time: start, sport: 'running', avg_power: 260, max_power: 510, normalized_power: 275 }], laps: [] })
    expect(run.avgPower).toBe(260)
    expect(run.metrics).toEqual({ run: { maxPower: 510, normalizedPower: 275 } })
  })

  it('reads a strength session: set messages count active sets only, rest sets stay in the list', () => {
    const strength = fitDetail({
      sessions: [{ start_time: start, sport: 'training', sub_sport: 'strength_training' }],
      laps: [],
      sets: [
        { start_time: at(0), duration: 40, repetitions: 8, weight: 60, set_type: 'active', category: 'bench_press' },
        { start_time: at(40), duration: 90, set_type: 'rest' },
        { start_time: at(130), duration: 35, repetitions: 6, weight: 62.5, set_type: 1, category: 'bench_press' },
      ],
    })
    expect(strength.metrics?.strength).toMatchObject({ totalSets: 2, totalReps: 14, totalVolumeKg: 855 })
    expect(strength.metrics?.strength?.sets).toEqual([
      { index: 0, exercise: 'bench_press', category: 'bench_press', kind: 'active', reps: 8, weightKg: 60, durationSec: 40, startSec: 0 },
      { index: 1, exercise: 'Exercise', category: null, kind: 'rest', reps: null, weightKg: null, durationSec: 90, startSec: 40 },
      { index: 2, exercise: 'bench_press', category: 'bench_press', kind: 'active', reps: 6, weightKg: 62.5, durationSec: 35, startSec: 130 },
    ])
  })

  it('reads no strength figures from a file without set messages', () => {
    expect(fitDetail({ sessions: [{ start_time: start, sport: 'training', sub_sport: 'strength_training' }], laps: [] }).metrics).toEqual({})
    expect(strengthSetsOf({})).toEqual([])
    expect(strengthTotals([])).toEqual({ totalSets: 0, totalReps: 0, totalVolumeKg: 0, sets: [] })
  })

  it('maps the strength names of Strava, Garmin and French exports to strength', () => {
    for (const name of ['WeightTraining', 'Workout', 'CrossFit', 'StrengthTraining', 'FunctionalStrengthTraining', 'Renforcement musculaire', 'Musculation', 'Gainage']) {
      expect(sportFromType(name)).toBe('strength')
    }
    expect(sportFromType('Hike')).toBe('other')
  })

  it('gives an empty lap list for a file without laps', () => {
    expect(fitDetail({ records: [] }).laps).toEqual([])
  })

  it('extracts session totals and falls back to lap ascents for elevationM', () => {
    const withSession = fitSummary({
      sessions: [{ total_timer_time: 1806, total_elapsed_time: 2100, total_distance: 4142, total_ascent: 14, avg_heart_rate: 150 }],
      laps: [],
    })
    expect(withSession).toEqual({
      movingSec: 1806,
      elapsedSec: 2100,
      distanceM: 4142,
      elevationM: 14,
      avgHr: 150,
    })

    const fromLaps = fitSummary({
      sessions: [{ total_timer_time: 1806 }],
      laps: [{ total_ascent: 0 }, { total_ascent: 6 }, { total_ascent: 1 }, { total_ascent: 7 }],
    })
    expect(fromLaps.elevationM).toBe(14)
  })
})

describe('summaryPoolLength', () => {
  it('reads the Garmin summary in centimetres', () => {
    expect(summaryPoolLength(2500, { unitKey: 'meter', factor: 100 })).toBe(25)
    expect(summaryPoolLength(2500)).toBe(25)
    expect(summaryPoolLength(50)).toBe(50)
  })

  it('refuses yards, zero and nonsense', () => {
    expect(summaryPoolLength(2286, { unitKey: 'yard', factor: 91.44 })).toBeNull()
    expect(summaryPoolLength(0)).toBeNull()
    expect(summaryPoolLength(undefined)).toBeNull()
    expect(summaryPoolLength(5)).toBeNull()
  })
})

describe('withFit', () => {
  const summary = { id: 'garmin:1', name: 'Pool Swim', type: 'Swim', sport: 'swim', date: start.toISOString(), movingSec: 238, elapsedSec: 238, distanceM: 150, elevationM: 0, avgHr: 125, poolLengthM: 25, track: [], stream: [], source: 'garmin' } as Activity
  const parsed = (detail: TrackFile['detail']): TrackFile => ({ track: [], stream: [{ t: 0, d: 0, alt: null, hr: 120, cad: null, speed: null }], startedAt: start.getTime(), detail })

  it('adds the laps and keeps the summary pool length when the FIT has none', () => {
    const next = withFit(summary, parsed({ laps: [], poolLengthM: null, subSport: 'lap_swimming' }))
    expect(next).toMatchObject({ poolLengthM: 25, laps: [], subSport: 'lap_swimming', distanceM: 150 })
    expect(next.stream).toHaveLength(1)
  })

  it('prefers the FIT pool length', () => {
    expect(withFit(summary, parsed({ laps: [], poolLengthM: 50, poolUnit: 'm' })).poolLengthM).toBe(50)
  })

  it('keeps the summary swim figures and takes the FIT pace only when the summary has none', () => {
    const garmin = { ...summary, metrics: { swim: { pace100: 124, swolf: 44, strokesPerLength: 12.5 } } } as Activity
    expect(withFit(garmin, parsed({ laps: [], metrics: { swim: { pace100: 130 } } })).metrics?.swim).toEqual({ pace100: 124, swolf: 44, strokesPerLength: 12.5 })
    expect(withFit(summary, parsed({ laps: [], metrics: { swim: { pace100: 130 } } })).metrics?.swim?.pace100).toBe(130)
  })

  it('keeps the summary power and adds the FIT power where the summary has none', () => {
    const garminRide = { ...summary, sport: 'ride', type: 'Ride', avgPower: 210, metrics: { ride: { maxPower: 480 } } } as Activity
    const next = withFit(garminRide, parsed({ laps: [], avgPower: 199, metrics: { ride: { maxPower: 470, normalizedPower: 225, workKj: 1080 } } }))
    expect(next.avgPower).toBe(210)
    expect(next.metrics?.ride).toEqual({ maxPower: 480, normalizedPower: 225, workKj: 1080 })
    expect(withFit(summary, parsed({ laps: [], avgPower: 199 })).avgPower).toBe(199)
  })

  it('scales the FIT stream and laps when Connect summary distance disagrees with the file', () => {
    const run = { ...summary, sport: 'run', type: 'Run', distanceM: 4760, poolLengthM: null } as Activity
    const file: TrackFile = {
      track: [],
      stream: [
        { t: 0, d: 0, alt: null, hr: 140, cad: null, speed: 4 },
        { t: 800, d: 3100, alt: null, hr: 150, cad: null, speed: 4 },
        { t: 1600, d: 6212, alt: null, hr: 160, cad: null, speed: 4 },
      ],
      startedAt: start.getTime(),
      detail: {
        laps: [
          {
            kind: 'active',
            startSec: 0,
            timerSec: 800,
            elapsedSec: 800,
            distanceM: 3100,
            avgHr: 145,
            maxHr: null,
            avgSpeed: 3.875,
            avgCadence: null,
            ascentM: null,
            stroke: null,
            lengths: null,
            strokes: null,
          },
        ],
      },
    }
    const next = withFit(run, file)
    expect(next.stream[next.stream.length - 1].d).toBeCloseTo(4760, 5)
    expect(next.laps?.[0].distanceM).toBeCloseTo((3100 * 4760) / 6212, 5)
    expect(next.stream[1].speed).toBeCloseTo((4 * 4760) / 6212, 5)
  })
})

describe('summaryFigures', () => {
  it('reads the Garmin averages of a swim: pace from m/s, SWOLF, strokes per length', () => {
    // The real swim of 2026-12-02: 0.806 m/s, SWOLF 44, 12.5 strokes per length.
    expect(summaryFigures('swim', { speedMps: 0.806, swolf: 44, strokesPerLength: 12.5 }).metrics?.swim).toEqual({ pace100: expect.any(Number), swolf: 44, strokesPerLength: 12.5 })
    expect(summaryFigures('swim', { speedMps: 0.806 }).metrics?.swim?.pace100).toBeCloseTo(124.07, 2)
  })

  it('keeps missing and zero values out as null, so the computed figure is used', () => {
    expect(summaryFigures('swim', { speedMps: 0, swolf: 0 }).metrics?.swim).toEqual({ pace100: null, swolf: null, strokesPerLength: null })
    expect(summaryFigures('run', { speedMps: 3, swolf: 44 })).toEqual({ avgPower: null })
  })

  it('reads power for a run or ride, and the totals of a strength session', () => {
    expect(summaryFigures('ride', { avgPower: 210, maxPower: 480, normPower: 225 })).toEqual({ avgPower: 210, metrics: { ride: { maxPower: 480, normalizedPower: 225 } } })
    expect(summaryFigures('run', { maxPower: 510 }).metrics).toEqual({ run: { maxPower: 510, normalizedPower: null } })
    expect(summaryFigures('strength', { totalSets: 12, totalReps: 96 }).metrics).toEqual({ strength: { totalSets: 12, totalReps: 96 } })
  })

  it('reads the export, where speed is cm per ms', () => {
    const row = { activityId: 1, activityType: 'lap_swimming', startTimeGmt: start.getTime(), startTimeLocal: start.getTime(), duration: 2438000, distance: 147500, avgSpeed: 0.0806, avgSwolf: 44, avgStrokes: 12.5, poolLength: 2500 }
    const { activity } = activityOf(row)!
    expect(activity.metrics?.swim?.pace100).toBeCloseTo(124.07, 2)
    expect(activity.metrics?.swim).toMatchObject({ swolf: 44, strokesPerLength: 12.5 })
    expect(activity).toMatchObject({ poolLengthM: 25 })
  })

  it('reads a Garmin strength export: type, sport and totals', () => {
    const row = { activityId: 2, activityType: 'strength_training', startTimeGmt: start.getTime(), startTimeLocal: start.getTime(), duration: 2700000, distance: 0, totalSets: 12, totalReps: 96 }
    const { activity } = activityOf(row)!
    expect(activity).toMatchObject({ type: 'StrengthTraining', sport: 'strength' })
    expect(activity.metrics?.strength).toEqual({ totalSets: 12, totalReps: 96 })
  })
})
