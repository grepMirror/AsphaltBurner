import { describe, expect, it } from 'vitest'
import { normalizePlan } from './plan'
import { defaultDoneDay, epley1rm, exerciseTitle, exercisesFromActivity, firstSetFromLast, lastDone, previousStrength, setsByWeight, strengthActivity, strengthLoad, strengthMuscleGroups, withStrengthExercises } from './strengthLog'
import type { Activity } from '../types'

describe('strength log', () => {
  it('builds the exercise title as name type legs', () => {
    expect(exerciseTitle('Squat', 'reps', 'bipodal')).toBe('Squat Reps Bilateral')
    expect(exerciseTitle('Wall sit', 'isometric', 'unipodal')).toBe('Wall sit Isometric Unipodal')
  })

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
    expect(session.createdBy).toBe('user')
    const [ai] = normalizePlan([{ id: 'ai1', week: '2026-12-16', sport: 'strength', blocks: [], strength: [], createdBy: 'ai' }])
    expect(ai.createdBy).toBe('ai')
    expect(strengthLoad(session.strength ?? [])).toEqual({ sets: 1, reps: 5, volumeKg: 400 })
    expect(epley1rm(80, 5)).toBe(93.3)
    expect(epley1rm(0, 8)).toBeNull()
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
    expect(firstSetFromLast('reps', found?.sets)).toEqual({ reps: 5, durationSec: null, weightKg: 80, rir: null })
    expect(firstSetFromLast('reps', null)).toEqual({ reps: 8, durationSec: null, weightKg: 0, rir: null })
    expect(firstSetFromLast('isometric', [{ reps: null, durationSec: 45, weightKg: 0, rir: 2 }])).toEqual({ reps: null, durationSec: 45, weightKg: 0, rir: null })
    expect(lastDone([activity as Activity], 'ex1', activity.id)).toBeNull()
    expect(previousStrength([activity as Activity], activity.id)).toBeNull()
    expect(previousStrength([activity as Activity])?.id).toBe(activity.id)
    expect(strengthMuscleGroups(activity as Activity, [{ id: 'ex1', muscleGroup: 'quads' }])).toEqual(['quads'])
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

  it('keeps the rest between sets on the planned exercise and on the logged activity', () => {
    const [session] = normalizePlan([
      {
        id: 's1',
        week: '2026-12-07',
        sport: 'strength',
        blocks: [],
        strength: [{ exerciseId: 'ex1', name: 'Squat', note: null, restSec: 90, sets: [{ reps: 5, durationSec: null, weightKg: 80, rir: null }] }],
      },
    ])
    expect(session.strength?.[0].restSec).toBe(90)
    const back = exercisesFromActivity(strengthActivity(session, '2026-12-09') as Activity)
    expect(back[0].restSec).toBe(90)
    expect(back[0].note).toBeNull()
  })

  it('keeps a per-set note on the plan and on the logged activity', () => {
    const [session] = normalizePlan([
      {
        id: 's1',
        week: '2026-12-07',
        sport: 'strength',
        blocks: [],
        strength: [{ exerciseId: 'ex1', name: 'Squat', note: null, sets: [{ reps: 5, durationSec: null, weightKg: 80, rir: 1, note: 'slow 3s' }] }],
      },
    ])
    expect(session.strength?.[0].sets[0].note).toBe('slow 3s')
    expect(exercisesFromActivity(strengthActivity(session, '2026-12-09') as Activity)[0].sets[0].note).toBe('slow 3s')
  })

  it('keeps the activity id when exercises are edited after the session is done', () => {
    const [session] = normalizePlan([
      {
        id: 's1',
        week: '2026-12-07',
        sport: 'strength',
        blocks: [],
        strength: [{ exerciseId: 'ex1', name: 'Squat', note: null, sets: [{ reps: 5, durationSec: null, weightKg: 80, rir: null }] }],
      },
    ])
    const activity = strengthActivity(session, '2026-12-09')
    const next = withStrengthExercises(activity as Activity, [
      {
        exerciseId: 'ex1',
        name: 'Squat',
        note: null,
        sets: [{ reps: 5, durationSec: null, weightKg: 80, rir: null }],
      },
      {
        exerciseId: 'ex2',
        name: 'Row',
        note: 'chest up',
        sets: [{ reps: 10, durationSec: null, weightKg: 40, rir: 2 }],
      },
    ])
    expect(next.id).toBe(activity.id)
    expect(next.date).toBe(activity.date)
    expect(next.name).toBe('Squat, Row')
    expect(next.metrics?.strength?.totalSets).toBe(2)
    expect(exercisesFromActivity(next).map((item) => item.name)).toEqual(['Squat', 'Row'])
    expect(exercisesFromActivity(next)[1].note).toBe('chest up')
  })
})

describe('setsByWeight', () => {
  const set = (weightKg: number, reps: number) => ({ reps, durationSec: null, weightKg, rir: null })

  it('joins sets while the weight stays the same and keeps their order', () => {
    expect(setsByWeight([set(40, 8), set(45, 8), set(45, 6), set(40, 10)])).toEqual([
      { weightKg: 40, values: [8] },
      { weightKg: 45, values: [8, 6] },
      { weightKg: 40, values: [10] },
    ])
  })

  it('reads seconds for a hold', () => {
    expect(setsByWeight([{ reps: null, durationSec: 40, weightKg: 0, rir: null }])).toEqual([{ weightKg: 0, values: [40] }])
  })
})
