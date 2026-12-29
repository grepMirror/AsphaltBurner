import { describe, expect, it } from 'vitest'
import { markExercise } from './exerciseDone'

const DAY = 24 * 60 * 60 * 1000

describe('markExercise', () => {
  it('marks once and unmarks', () => {
    const one = markExercise({}, 's1', 'squat', true, DAY)
    expect(markExercise(one, 's1', 'squat', true, DAY).s1.ids).toEqual(['squat'])
    expect(markExercise(one, 's1', 'squat', false, DAY)).toEqual({})
  })

  it('keeps other recent sessions and drops those older than a week', () => {
    const store = { old: { at: 0, ids: ['a'] }, recent: { at: 5 * DAY, ids: ['b'] } }
    expect(markExercise(store, 's1', 'squat', true, 8 * DAY)).toEqual({ recent: store.recent, s1: { at: 8 * DAY, ids: ['squat'] } })
  })
})
