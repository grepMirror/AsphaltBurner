import { describe, expect, it } from 'vitest'
import { mergeMetrics, normalizeActivities, normalizeActivity } from './activityModel'
import type { Activity } from '../types'

const base = { id: 'x', name: 'Pool Swim', type: 'Swim', sport: 'swim', date: '2026-12-02T12:09:00Z', movingSec: 238, elapsedSec: 238, distanceM: 150, elevationM: 0, avgHr: 125, track: [], stream: [], source: 'garmin' } as Activity

describe('normalizeActivity', () => {
  it('moves the flat swim figures of an older save into metrics.swim', () => {
    const legacy = { ...base, sessionPace100: 124, sessionSwolf: 44, sessionStrokesPerLength: 12.5 } as Activity
    const next = normalizeActivity(legacy)
    expect(next.metrics?.swim).toEqual({ pace100: 124, swolf: 44, strokesPerLength: 12.5 })
    expect(next).not.toHaveProperty('sessionPace100')
    expect(next).not.toHaveProperty('sessionSwolf')
    expect(next).not.toHaveProperty('sessionStrokesPerLength')
    // The original object is left as it was.
    expect(legacy).toHaveProperty('sessionPace100', 124)
  })

  it('keeps figures already in metrics.swim and skips null legacy keys', () => {
    const mixed = { ...base, sessionPace100: 130, sessionSwolf: null, metrics: { swim: { pace100: 124 } } } as unknown as Activity
    expect(normalizeActivity(mixed).metrics?.swim).toEqual({ pace100: 124 })
    const onlyNull = { ...base, sessionSwolf: null } as unknown as Activity
    expect(normalizeActivity(onlyNull).metrics?.swim).toEqual({})
  })

  it('returns the same object when there is nothing to move', () => {
    const current = { ...base, metrics: { swim: { pace100: 124 } } } as Activity
    expect(normalizeActivity(current)).toBe(current)
    const run = { ...base, sport: 'run', type: 'Run' } as Activity
    expect(normalizeActivity(run)).toBe(run)
  })

  it('returns the same array when no row is legacy', () => {
    const rows = [{ ...base, metrics: { swim: { pace100: 124 } } } as Activity]
    expect(normalizeActivities(rows)).toBe(rows)
    const legacy = [{ ...base, sessionPace100: 124 } as unknown as Activity]
    expect(normalizeActivities(legacy)[0].metrics?.swim?.pace100).toBe(124)
  })
})

describe('mergeMetrics', () => {
  it('takes the own figures first and fills the gaps from the FIT', () => {
    expect(mergeMetrics({ swim: { pace100: 130, swolf: 40 } }, { swim: { pace100: 124, swolf: null } })).toEqual({ swim: { pace100: 124, swolf: 40 } })
  })

  it('returns undefined when neither source has a figure', () => {
    expect(mergeMetrics(undefined, undefined)).toBeUndefined()
    expect(mergeMetrics({}, { swim: { pace100: null } })).toBeUndefined()
  })

  it('keeps the sports of both sources', () => {
    expect(mergeMetrics({ ride: { workKj: 1080 } }, { strength: { totalSets: 12 } })).toEqual({ ride: { workKj: 1080 }, strength: { totalSets: 12 } })
  })
})
