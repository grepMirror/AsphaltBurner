/**
 * One-shot: copy Lapanik's FitNotes strength library + manual activities into this backend.
 *
 * Idempotent — safe on every deploy. Skips when the marker exists or every activity id is already present.
 *
 * Usage (backend container):
 *   node --experimental-sqlite scripts/migrate-lapanik-strength.js
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { openAppDb } from '../src/db/app.js'
import { upsertActivities } from '../src/db/user.js'
import { appDbPath, ensureUserDir, userDir } from '../src/paths.js'

const USERNAME = 'lapanik'
const MARKER = 'lapanik-strength-v1.done'
const FIXTURE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'data', 'lapanik-strength-v1.json')

function markerPath(userId) {
  return path.join(userDir(userId), 'migrations', MARKER)
}

function loadFixture() {
  if (!fs.existsSync(FIXTURE)) {
    throw new Error(`missing fixture ${FIXTURE}`)
  }
  const data = JSON.parse(fs.readFileSync(FIXTURE, 'utf8'))
  if (!Array.isArray(data.exercises) || !Array.isArray(data.activities)) {
    throw new Error('fixture must include exercises[] and activities[]')
  }
  return data
}

function upsertExercise(db, userId, exercise) {
  const id = String(exercise.id)
  const name = String(exercise.name)
  const description = exercise.description == null || String(exercise.description).trim() === '' ? null : String(exercise.description)
  const muscleGroup = String(exercise.muscleGroup)
  const mode = String(exercise.mode)
  const legs = String(exercise.legs || 'bipodal')
  const existing = db.prepare('SELECT id, user_id FROM strength_exercises WHERE id = ?').get(id)
  if (existing) {
    if (existing.user_id !== userId) {
      throw new Error(`exercise ${id} belongs to another account`)
    }
    db.prepare(
      'UPDATE strength_exercises SET name = ?, description = ?, muscle_group = ?, mode = ?, legs = ? WHERE id = ? AND user_id = ?',
    ).run(name, description, muscleGroup, mode, legs, id, userId)
    return 'updated'
  }
  db.prepare(
    'INSERT INTO strength_exercises (id, user_id, name, description, muscle_group, mode, legs) VALUES (?, ?, ?, ?, ?, ?, ?)',
  ).run(id, userId, name, description, muscleGroup, mode, legs)
  return 'created'
}

const fixture = loadFixture()
const appRead = new DatabaseSync(appDbPath(), { readOnly: true })
const user = appRead.prepare('SELECT id, username FROM users WHERE username = ?').get(USERNAME)
appRead.close()

if (!user) {
  console.log(JSON.stringify({ skipped: true, reason: `no account named ${USERNAME}` }))
  process.exit(0)
}

ensureUserDir(user.id)
const marker = markerPath(user.id)
if (fs.existsSync(marker)) {
  console.log(JSON.stringify({ skipped: true, reason: 'marker present', marker: MARKER, user: user.username }))
  process.exit(0)
}

const userDb = new DatabaseSync(path.join(userDir(user.id), 'user.sqlite'), { readOnly: true })
const existingIds = new Set(
  userDb
    .prepare('SELECT id FROM activities WHERE id LIKE ?')
    .all('manual:fitnotes:%')
    .map((row) => row.id),
)
userDb.close()

const allPresent = fixture.activities.every((activity) => existingIds.has(activity.id))
if (allPresent && fixture.activities.length > 0) {
  fs.mkdirSync(path.dirname(marker), { recursive: true })
  fs.writeFileSync(marker, new Date().toISOString())
  console.log(
    JSON.stringify({
      skipped: true,
      reason: 'all fitnotes activities already present',
      activities: fixture.activities.length,
      user: user.username,
    }),
  )
  process.exit(0)
}

const app = openAppDb()
let exercisesCreated = 0
let exercisesUpdated = 0
for (const exercise of fixture.exercises) {
  const result = upsertExercise(app, user.id, exercise)
  if (result === 'created') exercisesCreated += 1
  else exercisesUpdated += 1
}

const activities = fixture.activities.map((activity) => ({
  ...activity,
  force: true,
  source: activity.source || 'manual',
  track: activity.track || [],
  stream: activity.stream || [],
}))
const result = upsertActivities(user.id, activities)

fs.mkdirSync(path.dirname(marker), { recursive: true })
fs.writeFileSync(marker, new Date().toISOString())

console.log(
  JSON.stringify(
    {
      user: user.username,
      userId: user.id,
      exercises: fixture.exercises.length,
      exercisesCreated,
      exercisesUpdated,
      activities: fixture.activities.length,
      written: result.written,
      marker: MARKER,
    },
    null,
    2,
  ),
)
