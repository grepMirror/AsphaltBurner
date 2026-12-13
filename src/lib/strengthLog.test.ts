import { describe, expect, it } from 'vitest'
import { normalizePlan } from './plan'
import { defaultDoneDay, exercisesFromActivity, lastDone, strengthActivity, strengthLoad } from './strengthLog'
import type { Activity } from '../types'

describe('strength log', () => {
  it('keeps a strength session with empty run blocks', () => {
    const [session] = normalizePlan([
      {
        id: 's1',
        week: '2026-12-16',
        sport: 'strength',
        tag: 'ef',
        blocks: [],
        status: 'planned',
        strength: [
          {
            exerciseId: 'ex1',
            name: 'Squat',
            note: 'deep',
            sets: [{ reps: 5, durationSec: null, weightKg: 80, rir: 2 }],
          },
        ],
      },
    ])
    expect(session.sport).toBe('strength')
    expect(session.blocks).toEqual([])
    expect(session.strength?.[0].note).toBe('deep')
    expect(strengthLoad(session.strength ?? [])).toEqual({ sets: 1, reps: 5, volumeKg: 400 })
  })

  it('dates the calendar activity only from the day the session was marked done', () => {
    const [session] = normalizePlan([{ id: 's1', week: '2026-12-07', sport: 'strength', blocks: [], status: 'planned', strength: [] }])
    const activity = strengthActivity(session, '2026-12-09')
    expect(activity.source).toBe('manual')
    expect(activity.id).toBe('manual:s1')
    expect(activity.sport).toBe('strength')
    expect(new Date(activity.date).getDate()).toBe(9)
    expect(defaultDoneDay('2026-12-07', new Date(2026, 11, 9))).toBe('2026-12-09')
    expect(defaultDoneDay('2026-12-07', new Date(2026, 11, 20))).toBe('2026-12-07')
  })

  it('reads the last performance of an exercise from a logged activity', () => {
    const [session] = normalizePlan([
      {
        id: 's1',
        week: '2026-12-07',
        sport: 'strength',
        blocks: [],
        strength: [{ exerciseId: 'ex1', name: 'Squat', note: null, sets: [{ reps: 5, durationSec: null, weightKg: 80, rir: 1 }] }],
      },
    ])
    const activity = strengthActivity(session, '2026-12-09')
    const found = lastDone([activity as Activity], 'ex1')
    expect(found?.sets[0]).toMatchObject({ reps: 5, weightKg: 80, rir: 1 })
  })

  it('rebuilds the planned exercise list from a logged strength activity', () => {
    const [session] = normalizePlan([
      {
        id: 's1',
        week: '2026-12-07',
        sport: 'strength',
        blocks: [],
        strength: [
          {
            exerciseId: 'ex1',
            name: 'Squat',
            note: 'deep',
            sets: [
              { reps: 5, durationSec: null, weightKg: 80, rir: 1 },
              { reps: 5, durationSec: null, weightKg: 80, rir: 0 },
            ],
          },
          { exerciseId: 'ex2', name: 'Plongeur', note: null, sets: [{ reps: 8, durationSec: null, weightKg: 12, rir: null }] },
        ],
      },
    ])
    const activity = strengthActivity(session, '2026-12-09')
    expect(exercisesFromActivity(activity as Activity)).toEqual([
      {
        exerciseId: 'ex1',
        name: 'Squat',
        note: 'deep',
        sets: [
          { reps: 5, durationSec: null, weightKg: 80, rir: 1 },
          { reps: 5, durationSec: null, weightKg: 80, rir: 0 },
        ],
      },
      {
        exerciseId: 'ex2',
        name: 'Plongeur',
        note: null,
        sets: [{ reps: 8, durationSec: null, weightKg: 12, rir: null }],
      },
    ])
  })
})
