import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

// paths.js reads DATA_DIR when it is first imported, so the temp folder is set before the imports below.
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'asphalt-userdb-'))
process.env.DATA_DIR = dataDir

const USER = '11111111-2222-4333-8444-555555555555'
const LAZY_USER = '66666666-7777-4888-8999-aaaaaaaaaaaa'

let db
let userDb

beforeAll(async () => {
  userDb = await import('../src/db/user.js')
  const paths = await import('../src/paths.js')
  paths.ensureRoot()
})

afterAll(() => {
  userDb.closeUserDbs()
  fs.rmSync(dataDir, { recursive: true, force: true })
})

/** An activity as version 0 stored it: swim keys and laps in `extra_json`. */
function legacyRows() {
  return [
    {
      id: 'swim-1',
      date: '2026-11-20T07:00:00.000Z',
      sport: 'swim',
      type: 'Swim',
      extra: {
        subSport: 'lap_swimming',
        poolLengthM: 25,
        poolUnit: 'm',
        maxHr: 170,
        avgCadence: null,
        sessionSwolf: 44,
        sessionPace100: 124,
        sessionStrokesPerLength: 12.5,
        laps: [{ kind: 'active', startSec: 0, timerSec: 90, elapsedSec: 90, distanceM: 100, lengths: 4, strokes: 46 }],
      },
    },
    { id: 'run-1', date: '2026-11-21T07:00:00.000Z', sport: 'run', type: 'Run', extra: null },
    { id: 'run-2', date: '2026-11-22T07:00:00.000Z', sport: 'run', type: 'Run', extra: { laps: [] } },
  ]
}

function seedVersionZero(file, rows) {
  const old = new DatabaseSync(file)
  userDb.__testing.createBaseSchema(old)
  for (const row of rows) {
    old.prepare(
      `INSERT INTO activities (id, name, type, sport, date, moving_sec, elapsed_sec, distance_m, elevation_m, avg_hr, source, updated_at)
       VALUES (?, 'Session', ?, ?, ?, 1800, 1800, 3000, 10, 140, 'zip', '2026-11-30T00:00:00.000Z')`,
    ).run(row.id, row.type, row.sport, row.date)
    old
      .prepare('INSERT INTO activity_detail (activity_id, track_json, stream_json, extra_json) VALUES (?, ?, ?, ?)')
      .run(row.id, '[]', '[]', row.extra ? JSON.stringify(row.extra) : null)
  }
  return old
}

describe('migrateUserDb', () => {
  it('moves version 0 extra_json into columns and metrics, then is a no-op', () => {
    db = seedVersionZero(path.join(dataDir, 'migrate-test.sqlite'), legacyRows())
    expect(userDb.userDbVersion(db)).toBe(0)

    // run-1 has no extra_json, so only the two rows that had one are backfilled.
    const result = userDb.migrateUserDb(db)
    expect(result).toEqual({ from: 0, to: 3, migrated: 2, records: 1 })
    expect(userDb.userDbVersion(db)).toBe(3)

    const swim = db.prepare('SELECT sub_sport, pool_length_m, pool_unit, max_hr, metrics_json FROM activities WHERE id = ?').get('swim-1')
    expect(swim).toEqual({
      sub_sport: 'lap_swimming',
      pool_length_m: 25,
      pool_unit: 'm',
      max_hr: 170,
      metrics_json: JSON.stringify({ swim: { pace100: 124, swolf: 44, strokesPerLength: 12.5 } }),
    })
    const detail = db.prepare('SELECT laps_json, extra_json FROM activity_detail WHERE activity_id = ?').get('swim-1')
    expect(JSON.parse(detail.laps_json)).toEqual(legacyRows()[0].extra.laps)
    expect(detail.extra_json).toBeNull()

    expect(db.prepare('SELECT sport, distance_m AS distanceM, time_sec AS timeSec FROM activity_records').all()).toEqual([{ sport: 'swim', distanceM: 100, timeSec: 90 }])
    expect(userDb.migrateUserDb(db)).toEqual({ from: 3, to: 3, migrated: 0, records: 0 })
    db.close()
  })

  it('fills activity_records from the stored streams when moving to version 2', () => {
    const file = path.join(dataDir, 'records-migrate.sqlite')
    const old = seedVersionZero(file, [{ id: 'run-r', date: '2026-11-20T07:00:00.000Z', sport: 'run', type: 'Run', extra: null }])
    old.prepare('UPDATE activity_detail SET stream_json = ? WHERE activity_id = ?').run(JSON.stringify(runStream()), 'run-r')
    expect(userDb.migrateUserDb(old, { batchSize: 1 })).toEqual({ from: 0, to: 3, migrated: 0, records: 2 })
    expect(old.prepare('SELECT distance_m AS distanceM, time_sec AS timeSec FROM activity_records ORDER BY distance_m').all()).toEqual([
      { distanceM: 1000, timeSec: 360 },
      { distanceM: 5000, timeSec: 1800 },
    ])
    old.close()
  })

  it('backfills in batches of the given size', () => {
    const file = path.join(dataDir, 'batch-test.sqlite')
    const rows = Array.from({ length: 5 }, (_, index) => ({ id: `run-${index}`, date: '2026-11-20T07:00:00.000Z', sport: 'run', type: 'Run', extra: { maxHr: 180 } }))
    const batched = seedVersionZero(file, rows)
    expect(userDb.migrateUserDb(batched, { batchSize: 2 }).migrated).toBe(5)
    expect(batched.prepare('SELECT COUNT(*) AS n FROM activities WHERE max_hr = 180').get().n).toBe(5)
    batched.close()
  })
})

/** 51 points, one every 100 m, 36 s apart: a steady 10 km/h run of 5 km. */
function runStream() {
  return Array.from({ length: 51 }, (_, index) => ({ t: index * 36, d: index * 100, alt: 100, hr: 140, cad: null, speed: 2.8 }))
}

describe('upsert and read back', () => {
  const at = (minute) => new Date(Date.UTC(2026, 11, 2, 10, minute)).toISOString()

  /** A 12 km ride, one point every 100 m at 4 m/s, with 200 W. */
  const rideStream = Array.from({ length: 121 }, (_, index) => ({
    t: index * 25,
    d: index * 100,
    alt: 100,
    hr: 140,
    cad: 85,
    speed: 4,
    power: 200,
  }))

  it('stores run, ride, swim and strength with their own figures', () => {
    const result = userDb.upsertActivities(USER, [
      {
        id: 'ride-1',
        name: 'Gravel',
        type: 'GravelRide',
        sport: 'ride',
        date: at(0),
        movingSec: 3000,
        elapsedSec: 3100,
        distanceM: 12000,
        elevationM: 120,
        avgHr: 140,
        maxHr: 165,
        avgCadence: 85,
        avgPower: 200,
        subSport: 'gravel',
        track: [],
        stream: rideStream,
        updatedAt: at(1),
        metrics: { ride: { maxPower: 320, normalizedPower: 210, workKj: 600, indoor: false } },
      },
      {
        id: 'swim-2',
        name: 'Pool',
        type: 'Swim',
        sport: 'swim',
        date: at(2),
        movingSec: 238,
        elapsedSec: 238,
        distanceM: 150,
        elevationM: 0,
        avgHr: 125,
        poolLengthM: 22.86,
        poolUnit: 'yd',
        subSport: 'lap_swimming',
        track: [],
        stream: [],
        laps: [{ kind: 'active', startSec: 0, timerSec: 238, elapsedSec: 238, distanceM: 150, lengths: 6, strokes: 70 }],
        updatedAt: at(3),
        metrics: { swim: { swolf: 44, pace100: 124, strokesPerLength: 12.5 } },
      },
      {
        id: 'gym-1',
        name: 'Session',
        type: 'StrengthTraining',
        sport: 'strength',
        date: at(4),
        movingSec: 2400,
        elapsedSec: 2700,
        distanceM: 0,
        elevationM: 0,
        avgHr: 118,
        track: [],
        stream: [],
        updatedAt: at(5),
        metrics: {
          strength: {
            totalSets: 2,
            totalReps: 20,
            sets: [
              { index: 0, exercise: 'Squat', category: 'squat', kind: 'active', reps: 10, weightKg: 60, durationSec: 40, startSec: 0 },
              { index: 1, exercise: 'Squat', category: 'squat', kind: 'active', reps: 10, weightKg: 60, durationSec: 40, startSec: 100 },
            ],
          },
        },
      },
      {
        id: 'run-3',
        name: 'Easy',
        type: 'Run',
        sport: 'run',
        date: at(6),
        movingSec: 1800,
        elapsedSec: 1800,
        distanceM: 5000,
        elevationM: 20,
        avgHr: 140,
        track: [],
        // 5 km of 1 km splits.
        stream: runStream(),
        updatedAt: at(7),
      },
    ])
    expect(result.written).toBe(4)
  })

  it('returns pool, ride and strength figures in the list, and the detail on request', () => {
    const list = userDb.listActivities(USER, { limit: 50 })
    const byId = Object.fromEntries(list.map((row) => [row.id, row]))

    expect(byId['swim-2']).toMatchObject({ poolLengthM: 22.86, poolUnit: 'yd', subSport: 'lap_swimming', avgCadence: null })
    expect(byId['swim-2'].metrics).toEqual({ swim: { swolf: 44, pace100: 124, strokesPerLength: 12.5 } })
    expect(byId['ride-1']).toMatchObject({ avgPower: 200, subSport: 'gravel', maxHr: 165 })
    expect(byId['ride-1'].metrics.ride).toEqual({ maxPower: 320, normalizedPower: 210, workKj: 600, indoor: false })
    expect(byId['gym-1'].metrics).toEqual({ strength: { totalSets: 2, totalReps: 20 } })
    expect(byId['run-3'].metrics).toBeUndefined()
  })

  it('returns laps and strength sets with the full activity', () => {
    const swim = userDb.getActivity(USER, 'swim-2', { includeStream: true })
    expect(swim.laps).toHaveLength(1)
    expect(swim.metrics.swim.swolf).toBe(44)

    const gym = userDb.getActivity(USER, 'gym-1', { includeStream: true })
    expect(gym.metrics.strength.sets).toHaveLength(2)
    expect(gym.metrics.strength.sets[0]).toMatchObject({ exercise: 'Squat', weightKg: 60 })
    expect(gym.metrics.strength.totalSets).toBe(2)

    const batch = userDb.exportActivitiesBatch(USER, { limit: 50 })
    expect(batch.find((row) => row.id === 'gym-1').metrics.strength.sets).toHaveLength(2)
  })

  it('splits by sport: 1 km for runs, 5 km with power for rides, none for swim or strength', () => {
    const splits = (activityId) => userDb.getActivity(USER, activityId, { includeLaps: true }).laps.map((lap) => lap.kind)
    expect(splits('run-3').every((kind) => kind === 'split_1k')).toBe(true)
    expect(splits('run-3').length).toBeGreaterThan(0)
    // 12 km: two full 5 km splits and a 2 km partial one.
    const ride = userDb.getActivity(USER, 'ride-1', { includeLaps: true }).laps
    expect(ride.length).toBe(3)
    expect(ride.every((lap) => lap.kind === 'split_5k')).toBe(true)
    expect(ride[0].avgPower).toBe(200)
    expect(ride[2].partial).toBe(true)
    expect(splits('swim-2')).toEqual([])
    expect(splits('gym-1')).toEqual([])
  })

  it('keeps best run times per record distance, only for runs', () => {
    const rows = userDb.listRecordRows(USER).filter((row) => row.activityId === 'run-3')
    expect(rows.map((row) => [row.distanceM, row.timeSec])).toEqual([
      [1000, 360],
      [5000, 1800],
    ])
    expect(userDb.listRecordRows(USER).some((row) => ['ride-1', 'swim-2', 'gym-1'].includes(row.activityId))).toBe(false)
  })

  it('keeps the stored records when a push has no stream, and refreshes the date', () => {
    userDb.upsertActivities(USER, [{ id: 'run-3', name: 'Easy', type: 'Run', sport: 'run', date: at(6), movingSec: 1800, elapsedSec: 1800, distanceM: 5000, elevationM: 20, avgHr: 140, updatedAt: at(9) }])
    expect(userDb.listRecordRows(USER, { from: at(0), to: at(59) }).filter((row) => row.activityId === 'run-3')).toHaveLength(2)
  })

  it('removes the records with the activity', () => {
    userDb.deleteActivity(USER, 'run-3')
    expect(userDb.listRecordRows(USER).some((row) => row.activityId === 'run-3')).toBe(false)
  })
})

describe('lazy migration on first open', () => {
  it('migrates a version 0 file when the account is opened, without keeping a copy', () => {
    const dir = path.join(dataDir, 'users', LAZY_USER)
    fs.mkdirSync(dir, { recursive: true })
    const file = path.join(dir, 'user.sqlite')
    seedVersionZero(file, legacyRows()).close()

    const list = userDb.listActivities(LAZY_USER, { limit: 10 })
    expect(list.find((row) => row.id === 'swim-1').poolLengthM).toBe(25)
    expect(fs.readdirSync(dir).filter((name) => name.includes('.bak'))).toEqual([])

    const check = new DatabaseSync(file, { readOnly: true })
    expect(userDb.userDbVersion(check)).toBe(3)
    check.close()
  })
})
