import crypto from 'node:crypto'
import { openAppDb } from './app.js'

/** An account keeps at most this many exercises. */
export const EXERCISE_LIMIT = 40

const GROUPS = ['chest', 'back', 'shoulders', 'biceps', 'triceps', 'quads', 'hamstrings', 'glutes', 'calves', 'core', 'full_body', 'other']
const MODES = ['reps', 'isometric']
const LEGS = ['bipodal', 'unipodal']
const NAME_MAX = 80
const DESCRIPTION_MAX = 400

function rowOf(row) {
  return {
    id: row.id,
    name: row.name,
    description: row.description ?? null,
    muscleGroup: row.muscle_group,
    mode: row.mode,
    legs: row.legs,
  }
}

function clean(body) {
  const name = String(body?.name ?? '').trim()
  if (!name || name.length > NAME_MAX) throw Object.assign(new Error('Invalid exercise name'), { status: 400 })
  const description = body?.description == null || String(body.description).trim() === '' ? null : String(body.description).trim()
  if (description && description.length > DESCRIPTION_MAX) throw Object.assign(new Error('Description is too long'), { status: 400 })
  const muscleGroup = String(body?.muscleGroup ?? '')
  if (!GROUPS.includes(muscleGroup)) throw Object.assign(new Error('Invalid muscle group'), { status: 400 })
  const mode = String(body?.mode ?? '')
  if (!MODES.includes(mode)) throw Object.assign(new Error('Invalid exercise mode'), { status: 400 })
  const legs = body?.legs == null || body.legs === '' ? 'bipodal' : String(body.legs)
  if (!LEGS.includes(legs)) throw Object.assign(new Error('Invalid legs'), { status: 400 })
  return { name, description, muscleGroup, mode, legs }
}

/** The account's exercises, name order. */
export function listExercises(userId) {
  return openAppDb()
    .prepare('SELECT id, name, description, muscle_group, mode, legs FROM strength_exercises WHERE user_id = ? ORDER BY name COLLATE NOCASE, id')
    .all(userId)
    .map(rowOf)
}

/** Adds one exercise. 409 when the account already holds 40. */
export function createExercise(userId, body) {
  const fields = clean(body)
  const database = openAppDb()
  const count = database.prepare('SELECT COUNT(*) AS n FROM strength_exercises WHERE user_id = ?').get(userId).n
  if (count >= EXERCISE_LIMIT) throw Object.assign(new Error('Too many exercises'), { status: 409 })
  const id = crypto.randomUUID()
  database
    .prepare('INSERT INTO strength_exercises (id, user_id, name, description, muscle_group, mode, legs) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(id, userId, fields.name, fields.description, fields.muscleGroup, fields.mode, fields.legs)
  return { id, ...fields }
}

/** Replaces one exercise of this account. False when it is not theirs. */
export function updateExercise(userId, id, body) {
  const fields = clean(body)
  const result = openAppDb()
    .prepare('UPDATE strength_exercises SET name = ?, description = ?, muscle_group = ?, mode = ?, legs = ? WHERE id = ? AND user_id = ?')
    .run(fields.name, fields.description, fields.muscleGroup, fields.mode, fields.legs, String(id), userId)
  return Number(result.changes) > 0 ? { id: String(id), ...fields } : null
}

/** Removes one exercise of this account. False when it is not theirs. */
export function deleteExercise(userId, id) {
  const result = openAppDb().prepare('DELETE FROM strength_exercises WHERE id = ? AND user_id = ?').run(String(id), userId)
  return Number(result.changes) > 0
}

/** Drops the library when the account's stored data is erased. */
export function deleteUserExercises(userId) {
  openAppDb().prepare('DELETE FROM strength_exercises WHERE user_id = ?').run(userId)
}
