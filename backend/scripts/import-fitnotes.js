/**
 * Imports a FitNotes CSV into one account's strength library and calendar (manual activities).
 *
 * Usage (backend container):
 *   node --experimental-sqlite scripts/import-fitnotes.js /tmp/fitnotes.csv lapanik
 */
import fs from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { appDbPath } from '../src/paths.js'
import { createExercise, listExercises, updateExercise } from '../src/db/exercises.js'
import { upsertActivities } from '../src/db/user.js'

const csvPath = process.argv[2]
const username = (process.argv[3] || 'lapanik').trim().toLowerCase()
if (!csvPath || !fs.existsSync(csvPath)) {
  console.error('usage: node --experimental-sqlite scripts/import-fitnotes.js <csv> [username]')
  process.exit(1)
}

/** FitNotes exercise name → library fields. */
const LIBRARY = {
  Plongeur: { name: 'Plongeur', muscleGroup: 'hamstrings', mode: 'reps', legs: 'bipodal' },
  'Hip trust': { name: 'Hip trust', muscleGroup: 'glutes', mode: 'reps', legs: 'bipodal' },
  'Élévation Mollet': { name: 'Élévation Mollet', muscleGroup: 'calves', mode: 'reps', legs: 'bipodal' },
  'presse mollet 1 jambe': { name: 'presse mollet 1 jambe', muscleGroup: 'calves', mode: 'reps', legs: 'unipodal' },
  'Presse Mollet': { name: 'Presse Mollet', muscleGroup: 'calves', mode: 'reps', legs: 'bipodal' },
  'Push Press': { name: 'Push Press', muscleGroup: 'shoulders', mode: 'reps', legs: 'bipodal' },
  'Coiffe Rotateur mix 2 exo': { name: 'Coiffe Rotateur mix 2 exo', muscleGroup: 'shoulders', mode: 'reps', legs: 'bipodal' },
  'Traction biceps': { name: 'Traction biceps', muscleGroup: 'biceps', mode: 'reps', legs: 'bipodal' },
  Squat: { name: 'Squat', muscleGroup: 'quads', mode: 'reps', legs: 'bipodal' },
  'Presse Quadri isometrique': { name: 'Presse Quadri isometrique', muscleGroup: 'quads', mode: 'isometric', legs: 'bipodal' },
  'Tirage vertical machine (Low row)': { name: 'Tirage vertical machine (Low row)', muscleGroup: 'back', mode: 'reps', legs: 'bipodal' },
  'Leg Extension (statique)': { name: 'Leg Extension (statique)', muscleGroup: 'quads', mode: 'isometric', legs: 'bipodal' },
  'Traction dos': { name: 'Traction dos', muscleGroup: 'back', mode: 'reps', legs: 'bipodal' },
  'Leg Extension Machine': { name: 'Leg Extension Machine', muscleGroup: 'quads', mode: 'reps', legs: 'bipodal' },
  'Abducteurs banc': { name: 'Abducteurs de hanches', muscleGroup: 'glutes', mode: 'reps', legs: 'bipodal' },
  'Squat haltere': { name: 'Squat haltere', muscleGroup: 'quads', mode: 'reps', legs: 'bipodal' },
  'Fente bulgare': { name: 'Fente bulgare', muscleGroup: 'quads', mode: 'reps', legs: 'unipodal' },
  'Leg press 1 jambe': { name: 'Leg press 1 jambe', muscleGroup: 'quads', mode: 'reps', legs: 'unipodal' },
  'Squat machine 1 jambe': { name: 'Squat machine 1 jambe', muscleGroup: 'quads', mode: 'reps', legs: 'unipodal' },
  'Presse quadri retourné 1 jambe': { name: 'Presse quadri retourné 1 jambe', muscleGroup: 'quads', mode: 'reps', legs: 'unipodal' },
  'Leg Press': { name: 'Leg Press', muscleGroup: 'quads', mode: 'reps', legs: 'bipodal' },
  'chaise unipodalz': { name: 'Chaise', muscleGroup: 'quads', mode: 'isometric', legs: 'unipodal' },
}

function parseCsv(text) {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter((line) => line.length)
  const headers = splitCsvLine(lines[0])
  return lines.slice(1).map((line) => {
    const cells = splitCsvLine(line)
    const row = {}
    headers.forEach((header, index) => {
      row[header] = cells[index] ?? ''
    })
    return row
  })
}

function splitCsvLine(line) {
  const out = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i]
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        cell += '"'
        i += 1
      } else if (ch === '"') quoted = false
      else cell += ch
    } else if (ch === '"') quoted = true
    else if (ch === ',') {
      out.push(cell)
      cell = ''
    } else cell += ch
  }
  out.push(cell)
  return out
}

function parseTime(value) {
  const text = String(value ?? '').trim()
  if (!text) return null
  const parts = text.split(':').map(Number)
  if (parts.some((n) => !Number.isFinite(n))) return null
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2]
  if (parts.length === 2) return parts[0] * 60 + parts[1]
  return null
}

function dayStamp(day) {
  const [year, month, date] = day.split('-').map(Number)
  return new Date(year, (month || 1) - 1, date || 1, 12, 0, 0, 0).toISOString()
}

function specOf(csvName) {
  const known = LIBRARY[csvName]
  if (known) return known
  const lower = csvName.toLowerCase()
  const iso = /statique|isom[eé]trique|chaise/.test(lower)
  const uni = /1 jambe|unipod/.test(lower)
  return {
    name: csvName,
    muscleGroup: 'other',
    mode: iso ? 'isometric' : 'reps',
    legs: uni ? 'unipodal' : 'bipodal',
  }
}

function findExisting(library, spec, csvName) {
  const names = new Set([spec.name.toLowerCase(), csvName.toLowerCase()])
  return library.find((item) => names.has(item.name.toLowerCase())) ?? null
}

const app = new DatabaseSync(appDbPath(), { readOnly: true })
const user = app.prepare('SELECT id, username FROM users WHERE username = ?').get(username)
app.close()
if (!user) {
  console.error(`no account named ${username}`)
  process.exit(1)
}

const rows = parseCsv(fs.readFileSync(csvPath, 'utf8'))
const byCsvName = new Map()
for (const row of rows) {
  const csvName = String(row.Exercise || '').trim()
  if (!csvName) continue
  if (!byCsvName.has(csvName)) byCsvName.set(csvName, specOf(csvName))
}

let library = listExercises(user.id)
let created = 0
let reused = 0
let renamed = 0
const idByCsv = new Map()
const specById = new Map()

for (const [csvName, spec] of byCsvName) {
  let item = findExisting(library, spec, csvName)
  if (!item) {
    item = createExercise(user.id, { ...spec, description: null })
    library.push(item)
    created += 1
  } else {
    reused += 1
    const same =
      item.name === spec.name && item.muscleGroup === spec.muscleGroup && item.mode === spec.mode && item.legs === spec.legs
    if (!same) {
      const next = updateExercise(user.id, item.id, { ...spec, description: item.description })
      if (next) {
        item = next
        library = library.map((row) => (row.id === item.id ? item : row))
        renamed += 1
      }
    }
  }
  idByCsv.set(csvName, item.id)
  specById.set(item.id, spec)
}

const days = new Map()
for (const row of rows) {
  const day = String(row.Date || '').trim()
  const csvName = String(row.Exercise || '').trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !csvName) continue
  const spec = specByCsv(csvName)
  const exerciseId = idByCsv.get(csvName)
  const weight = Number(String(row.Weight || '0').replace(',', '.'))
  const weightKg = Number.isFinite(weight) && weight > 0 ? Math.round(weight * 10) / 10 : 0
  const timed = parseTime(row.Time)
  const repsRaw = row.Reps === '' || row.Reps == null ? null : Number(row.Reps)
  const isometric = spec.mode === 'isometric'
  let reps = null
  let durationSec = null
  if (timed != null && timed > 0) {
    durationSec = Math.round(timed)
  } else if (isometric && repsRaw != null && Number.isFinite(repsRaw) && repsRaw > 0) {
    durationSec = Math.round(repsRaw)
  } else if (repsRaw != null && Number.isFinite(repsRaw) && repsRaw > 0) {
    reps = Math.round(repsRaw)
  } else {
    continue
  }
  if (!days.has(day)) days.set(day, [])
  days.get(day).push({ exerciseId, name: spec.name, reps, durationSec, weightKg })
}

function specByCsv(csvName) {
  return byCsvName.get(csvName) ?? specOf(csvName)
}

function loadOf(sets) {
  let totalSets = 0
  let totalReps = 0
  let volumeKg = 0
  for (const set of sets) {
    totalSets += 1
    const count = set.reps ?? (set.durationSec ? 1 : 0)
    totalReps += set.reps ?? 0
    volumeKg += count * set.weightKg
  }
  return { totalSets, totalReps, totalVolumeKg: Math.round(volumeKg * 10) / 10 }
}

const activities = []
for (const [day, rawSets] of [...days.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
  const sets = rawSets.map((set, index) => ({
    index,
    exercise: set.name,
    category: null,
    kind: 'active',
    reps: set.reps,
    weightKg: set.weightKg,
    durationSec: set.durationSec ?? 0,
    startSec: 0,
    rir: null,
    exerciseId: set.exerciseId,
  }))
  const names = []
  for (const set of rawSets) {
    if (!names.includes(set.name)) names.push(set.name)
  }
  const totals = loadOf(sets)
  const movingSec = sets.reduce((sum, set) => sum + (set.durationSec || 0), 0)
  activities.push({
    id: `manual:fitnotes:${day}`,
    name: names.slice(0, 3).join(', ') || 'Strength',
    type: 'Strength',
    sport: 'strength',
    date: dayStamp(day),
    movingSec,
    elapsedSec: movingSec,
    distanceM: 0,
    elevationM: 0,
    avgHr: null,
    track: [],
    stream: [],
    source: 'manual',
    updatedAt: new Date().toISOString(),
    force: true,
    metrics: {
      strength: {
        totalSets: totals.totalSets,
        totalReps: totals.totalReps,
        totalVolumeKg: totals.totalVolumeKg,
        sets,
      },
    },
  })
}

const result = upsertActivities(user.id, activities)
const dates = [...days.keys()].sort()
console.log(
  JSON.stringify(
    {
      user: user.username,
      csvExercises: byCsvName.size,
      created,
      reused,
      renamed,
      days: days.size,
      from: dates[0] ?? null,
      to: dates[dates.length - 1] ?? null,
      written: result.written,
    },
    null,
    2,
  ),
)
