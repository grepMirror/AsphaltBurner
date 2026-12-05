/**
 * Temporary capacity seed. Use a throwaway DATA_DIR.
 * Usage: DATA_DIR=./data/perf-test node --experimental-sqlite scripts/perf-seed.js [users] [activitiesPerUser]
 */
import fs from 'node:fs'
import path from 'node:path'
import { registerUser, openAppDb, createInvite, loginUser } from '../src/db/app.js'
import { upsertActivities, writeProfile } from '../src/db/user.js'
import { dataRoot, ensureRoot } from '../src/paths.js'

const users = Number(process.argv[2] || 4)
const activitiesPerUser = Number(process.argv[3] || 200)

function streamFor(km) {
  const points = []
  const meters = km * 1000
  for (let d = 0; d <= meters; d += 20) {
    const t = d / 3.2
    points.push({ t, d, alt: 50 + Math.sin(d / 200) * 8, hr: 140 + (d % 30), cad: 85, speed: 3.2 })
  }
  return points
}

function trackFor(n) {
  const track = []
  for (let i = 0; i < n; i += 1) track.push([48.85 + i * 0.0001, 2.35 + i * 0.0001])
  return track
}

ensureRoot()
openAppDb()

const results = []
for (let u = 0; u < users; u += 1) {
  const username = `perfuser${u}`
  const password = 'perf-pass-1234'
  const invite = `perf-invite-${u}`
  try {
    createInvite(invite)
  } catch {
    /* exists */
  }
  try {
    registerUser({ invite, username, password })
  } catch (error) {
    const msg = String(error.message || '')
    if (!msg.includes('taken') && !msg.includes('already used')) {
      // username may already exist from a previous seed in this DATA_DIR
      if (!msg.includes('Invite')) throw error
    }
  }
  let session
  try {
    session = loginUser({ username, password })
  } catch {
    const fresh = `perf-invite-${u}-${Date.now()}`
    createInvite(fresh)
    registerUser({ invite: fresh, username: `${username}_${u}`, password })
    session = loginUser({ username: `${username}_${u}`, password })
  }
  writeProfile(session.user.id, {
    schema: 1,
    updatedAt: new Date().toISOString(),
    settings: { name: username, maxHr: 190, restHr: 50, method: 'karvonen', zones: [60, 70, 80, 90], settingsAt: new Date().toISOString() },
    plans: [{ id: 'main', name: 'Base', objective: '', raceDate: null, createdBy: username }],
    sessions: [],
    blocks: { custom: [], tags: {} },
    tombstones: { plans: {}, sessions: {} },
  })
  const rows = []
  for (let i = 0; i < activitiesPerUser; i += 1) {
    const day = new Date(Date.UTC(2024, 0, 1 + i))
    const stream = streamFor(8 + (i % 5))
    rows.push({
      id: `${username}:run:${i}`,
      name: `Run ${i}`,
      type: 'Run',
      sport: 'run',
      date: day.toISOString(),
      movingSec: stream[stream.length - 1].t,
      elapsedSec: stream[stream.length - 1].t,
      distanceM: stream[stream.length - 1].d,
      elevationM: 80,
      avgHr: 145,
      source: 'zip',
      updatedAt: day.toISOString(),
      track: trackFor(60),
      stream,
      force: true,
    })
  }
  // Upsert in chunks to limit peak RAM
  let written = 0
  for (let i = 0; i < rows.length; i += 25) {
    const result = upsertActivities(session.user.id, rows.slice(i, i + 25))
    written = result.written
  }
  results.push({ username, token: session.token })
  console.error(`seeded ${username}: ${activitiesPerUser} activities (last batch wrote ${written})`)
}

const payload = { users: results.length, activitiesPerUser, tokens: results }
const out = path.join(dataRoot(), 'perf-tokens.json')
fs.writeFileSync(out, JSON.stringify(payload))
console.log(out)
console.log(JSON.stringify(payload))
