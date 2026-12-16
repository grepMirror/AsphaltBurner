import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'asphalt-exercises-'))
process.env.DATA_DIR = dataDir

const USER = '11111111-2222-4333-8444-555555555555'

let exercises

beforeAll(async () => {
  const paths = await import('../src/paths.js')
  paths.ensureRoot()
  exercises = await import('../src/db/exercises.js')
})

afterAll(async () => {
  const app = await import('../src/db/app.js')
  app.closeAppDb()
  fs.rmSync(dataDir, { recursive: true, force: true })
})

const draft = (name) => ({ name, muscleGroup: 'quads', mode: 'reps', legs: 'bipodal', description: null })

describe('strength exercises', () => {
  it('stores an exercise without dates and refuses the 41st', () => {
    const created = exercises.createExercise(USER, { ...draft('Squat'), description: 'Bar on the back' })
    expect(created).toMatchObject({ name: 'Squat', muscleGroup: 'quads', mode: 'reps', legs: 'bipodal', description: 'Bar on the back' })
    expect(created).not.toHaveProperty('createdAt')
    expect(created.createdBy).toBe('user')
    const ai = exercises.createExercise('ai-owner', { ...draft('Press'), description: 'Hands under the shoulders' }, 'ai')
    expect(ai.createdBy).toBe('ai')
    expect(exercises.updateExercise('ai-owner', ai.id, { ...draft('Press'), description: 'Hands under the shoulders' }).createdBy).toBe('ai')
    expect(exercises.listExercises(USER)).toHaveLength(1)

    for (let index = 0; index < 39; index += 1) exercises.createExercise(USER, draft(`Move ${index}`))
    expect(() => exercises.createExercise(USER, draft('One too many'))).toThrow(/Too many exercises/)

    const updated = exercises.updateExercise(USER, created.id, { ...draft('Front squat'), mode: 'isometric', legs: 'unipodal' })
    expect(updated.mode).toBe('isometric')
    expect(updated.legs).toBe('unipodal')
    expect(updated.createdBy).toBe('user')
    expect(exercises.deleteExercise(USER, created.id)).toBe(true)
    expect(exercises.listExercises(USER).some((item) => item.id === created.id)).toBe(false)
  })

  it('rejects an unknown muscle group', () => {
    expect(() => exercises.createExercise('other-user', { ...draft('Row'), muscleGroup: 'neck' })).toThrow(/muscle group/)
  })
})
