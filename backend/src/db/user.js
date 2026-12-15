import fs from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { distanceSplits } from '../splits.js'
import { ensureUserDir, metaPath, profilePath, userDbPath } from '../paths.js'
import { credentialsPath } from './credentials.js'
import { RECORD_DISTANCES_M, bestTimesOf } from '../../shared/bestTimes.js'
import { bestSwimTimes } from '../../shared/swim.js'

/** Version of the per-user SQLite schema, stored in `PRAGMA user_version`. */
export const USER_DB_VERSION = 3
/** Rows the backfill reads and writes per transaction. Keeps memory and lock time small on the 1 GB box. */
export const MIGRATE_BATCH = 50

const openDbs = new Map()

/** The tables as version 0 created them. Version 1 adds columns on top with `migrateUserDb`. */
function createBaseSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS activities (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      type TEXT NOT NULL,
      sport TEXT NOT NULL,
      date TEXT NOT NULL,
      moving_sec REAL NOT NULL,
      elapsed_sec REAL NOT NULL,
      distance_m REAL NOT NULL,
      elevation_m REAL NOT NULL,
      avg_hr REAL,
      source TEXT,
      updated_at TEXT NOT NULL,
      import_report_json TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_activities_date ON activities(date);
    CREATE INDEX IF NOT EXISTS idx_activities_sport ON activities(sport);
    CREATE INDEX IF NOT EXISTS idx_activities_updated ON activities(updated_at);
    CREATE INDEX IF NOT EXISTS idx_activities_source ON activities(source);

    CREATE TABLE IF NOT EXISTS activity_laps (
      id TEXT PRIMARY KEY,
      activity_id TEXT NOT NULL,
      idx INTEGER NOT NULL,
      name TEXT NOT NULL,
      type TEXT NOT NULL,
      sport TEXT NOT NULL,
      date TEXT NOT NULL,
      moving_sec REAL NOT NULL,
      elapsed_sec REAL NOT NULL,
      distance_m REAL NOT NULL,
      elevation_m REAL NOT NULL,
      avg_hr REAL,
      source TEXT,
      kind TEXT NOT NULL,
      partial INTEGER NOT NULL DEFAULT 0,
      pace_sec_per_km REAL,
      start_t_s REAL,
      end_t_s REAL,
      avg_cadence REAL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_laps_activity ON activity_laps(activity_id);
    CREATE INDEX IF NOT EXISTS idx_laps_kind ON activity_laps(kind);
    CREATE INDEX IF NOT EXISTS idx_laps_date ON activity_laps(date);
    CREATE INDEX IF NOT EXISTS idx_laps_sport ON activity_laps(sport);

    CREATE TABLE IF NOT EXISTS activity_detail (
      activity_id TEXT PRIMARY KEY,
      track_json TEXT NOT NULL,
      stream_json TEXT NOT NULL,
      extra_json TEXT
    );
  `)
}

const ACTIVITY_COLUMNS = [
  ['sub_sport', 'TEXT'],
  ['max_hr', 'REAL'],
  ['avg_cadence', 'REAL'],
  ['pool_length_m', 'REAL'],
  ['pool_unit', 'TEXT'],
  ['avg_power', 'REAL'],
  ['metrics_json', 'TEXT'],
]
const DETAIL_COLUMNS = [
  ['laps_json', 'TEXT'],
  ['sets_json', 'TEXT'],
]
const LAP_COLUMNS = [['avg_power', 'REAL']]

/** Best time per record distance of each run (version 2). `date` repeats the activity's date so windows need no join. */
const RECORDS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS activity_records (
    id TEXT PRIMARY KEY,
    activity_id TEXT NOT NULL,
    distance_m REAL NOT NULL,
    time_sec REAL NOT NULL,
    date TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_records_activity ON activity_records(activity_id);
  CREATE INDEX IF NOT EXISTS idx_records_distance ON activity_records(distance_m, time_sec);
  CREATE INDEX IF NOT EXISTS idx_records_date ON activity_records(date);
`

export function userDbVersion(db) {
  return Number(db.prepare('PRAGMA user_version').get().user_version) || 0
}

function addMissingColumns(db, table, columns) {
  const have = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((column) => column.name))
  for (const [name, type] of columns) {
    if (!have.has(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`)
  }
}

/** The `extra_json` keys that version 1 moves into columns or `metrics_json` / `laps_json`. */
function backfillRow(db, row) {
  let extra
  try {
    extra = JSON.parse(row.extra_json)
  } catch {
    extra = {}
  }
  const swim = definedOnly({ pace100: extra.sessionPace100, swolf: extra.sessionSwolf, strokesPerLength: extra.sessionStrokesPerLength })
  const metrics = Object.keys(swim).length ? { swim } : null
  db.prepare(
    `UPDATE activities SET sub_sport = ?, max_hr = ?, avg_cadence = ?, pool_length_m = ?, pool_unit = ?, metrics_json = ? WHERE id = ?`,
  ).run(
    extra.subSport ?? null,
    numOrNull(extra.maxHr),
    numOrNull(extra.avgCadence),
    numOrNull(extra.poolLengthM),
    extra.poolUnit ?? null,
    metrics ? JSON.stringify(metrics) : null,
    row.activity_id,
  )
  db.prepare('UPDATE activity_detail SET laps_json = ?, extra_json = NULL WHERE activity_id = ?').run(
    Array.isArray(extra.laps) ? JSON.stringify(extra.laps) : null,
    row.activity_id,
  )
}

/**
 * Moves a user database to version 1. Adds the columns, then copies the old `extra_json` figures into them in
 * batches of `batchSize` rows (one transaction per batch). Safe to run again: columns are added only when missing,
 * and a row already moved has no `extra_json` left to read.
 */
export function migrateUserDb(db, { batchSize = MIGRATE_BATCH } = {}) {
  const from = userDbVersion(db)
  if (from >= USER_DB_VERSION) return { from, to: from, migrated: 0, records: 0 }

  const migrated = from < 1 ? migrateToV1(db, batchSize) : 0
  const records = (from < 2 ? migrateToV2(db, batchSize) : 0) + (from < 3 ? migrateToV3(db, batchSize) : 0)
  db.exec(`PRAGMA user_version = ${USER_DB_VERSION}`)
  return { from, to: USER_DB_VERSION, migrated, records }
}

function migrateToV1(db, batchSize) {
  db.exec('BEGIN')
  try {
    addMissingColumns(db, 'activities', ACTIVITY_COLUMNS)
    addMissingColumns(db, 'activity_detail', DETAIL_COLUMNS)
    addMissingColumns(db, 'activity_laps', LAP_COLUMNS)
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }

  const select = db.prepare('SELECT activity_id, extra_json FROM activity_detail WHERE activity_id > ? AND extra_json IS NOT NULL ORDER BY activity_id LIMIT ?')
  let after = ''
  let migrated = 0
  for (;;) {
    const rows = select.all(after, batchSize)
    if (rows.length === 0) break
    db.exec('BEGIN')
    try {
      for (const row of rows) backfillRow(db, row)
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
    migrated += rows.length
    after = rows[rows.length - 1].activity_id
  }
  return migrated
}

/**
 * Version 2: `activity_records`, the best time per record distance of every run. Filled from the stored streams in
 * batches of `batchSize` runs, so the MCP tools can answer records without reading each activity.
 */
function migrateToV2(db, batchSize) {
  db.exec('BEGIN')
  try {
    db.exec(RECORDS_SCHEMA)
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }

  const select = db.prepare(`
    SELECT a.id AS id, a.date AS date, d.stream_json AS streamJson
    FROM activities a JOIN activity_detail d ON d.activity_id = a.id
    WHERE a.sport = 'run' AND a.id > ? ORDER BY a.id LIMIT ?
  `)
  let after = ''
  let records = 0
  for (;;) {
    const rows = select.all(after, batchSize)
    if (rows.length === 0) break
    db.exec('BEGIN')
    try {
      for (const row of rows) records += replaceRecords(db, row.id, row.date, runHits(parseStream(row.streamJson)))
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
    after = rows[rows.length - 1].id
  }
  return records
}

/** Version 3: `sport` on each record, then swim best times from stored laps. Run rows already written stay `run`. */
function migrateToV3(db, batchSize) {
  addMissingColumns(db, 'activity_records', [['sport', "TEXT NOT NULL DEFAULT 'run'"]])
  const select = db.prepare(`
    SELECT a.id AS id, a.date AS date, a.pool_length_m AS poolLengthM, d.laps_json AS lapsJson
    FROM activities a JOIN activity_detail d ON d.activity_id = a.id
    WHERE a.sport = 'swim' AND d.laps_json IS NOT NULL AND a.id > ?
    ORDER BY a.id LIMIT ?
  `)
  let after = ''
  let records = 0
  for (;;) {
    const rows = select.all(after, batchSize)
    if (rows.length === 0) break
    db.exec('BEGIN')
    try {
      for (const row of rows) records += replaceRecords(db, row.id, row.date, swimHits(parseLaps(row.lapsJson), row.poolLengthM))
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
    after = rows[rows.length - 1].id
  }
  return records
}

function parseStream(json) {
  try {
    const stream = JSON.parse(json)
    return Array.isArray(stream) ? stream : []
  } catch {
    return []
  }
}

function parseLaps(json) {
  try {
    const laps = JSON.parse(json)
    return Array.isArray(laps) ? laps : []
  } catch {
    return []
  }
}

function runHits(stream) {
  return bestTimesOf({ stream }, RECORD_DISTANCES_M).map((hit) => ({ ...hit, sport: 'run' }))
}

function swimHits(laps, poolLengthM) {
  return bestSwimTimes({ laps, poolLengthM }).map((hit) => ({ ...hit, sport: 'swim' }))
}

function openUserDb(userId) {
  ensureUserDir(userId)
  let db = openDbs.get(userId)
  if (db) return db
  db = new DatabaseSync(userDbPath(userId))
  createBaseSchema(db)
  // Each schema step runs in its own transaction, so a failed step rolls back and no file copy is kept.
  if (userDbVersion(db) < USER_DB_VERSION) migrateUserDb(db)
  openDbs.set(userId, db)
  return db
}

function definedOnly(values) {
  return Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined && value !== null))
}

function numOrNull(value) {
  if (value === null || value === undefined || value === '') return null
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

function record(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : null
}

/**
 * Sport figures of an incoming activity as they are stored in `metrics_json`. Flat swim keys from older app
 * versions are read too. Strength sets are left out: they go to `sets_json`.
 */
function metricsOf(raw) {
  const input = record(raw.metrics) ?? {}
  const swim = definedOnly({
    pace100: raw.sessionPace100 ?? input.swim?.pace100,
    swolf: raw.sessionSwolf ?? input.swim?.swolf,
    strokesPerLength: raw.sessionStrokesPerLength ?? input.swim?.strokesPerLength,
  })
  const out = {}
  if (record(input.run)) out.run = input.run
  if (record(input.ride)) out.ride = input.ride
  if (Object.keys(swim).length) out.swim = swim
  if (record(input.strength)) {
    const { sets: _sets, ...totals } = input.strength
    if (Object.keys(totals).length) out.strength = totals
  }
  return Object.keys(out).length ? out : null
}

function setsOf(raw) {
  const sets = raw.metrics?.strength?.sets
  return Array.isArray(sets) && sets.length > 0 ? sets : null
}

const EMPTY_META = { profileVersion: 0, profileUpdatedAt: '', activitiesWatermark: '', activitiesCount: 0 }

/**
 * Activities that came from an imported zip (Strava, Garmin export) or from before connectors existed.
 * Rows from the live Garmin / COROS sync are not the archive.
 */
const ARCHIVE_WHERE = `(source IS NULL OR source NOT IN ('garmin', 'coros', 'manual'))`

function countArchiveActivities(userId) {
  return openUserDb(userId).prepare(`SELECT COUNT(*) AS n FROM activities WHERE ${ARCHIVE_WHERE}`).get().n || 0
}

function readStoredMeta(userId) {
  ensureUserDir(userId)
  const file = metaPath(userId)
  if (!fs.existsSync(file)) return { ...EMPTY_META }
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return { ...EMPTY_META }
  }
}

/** The stored counters, plus `archiveCount` read live from the activities. */
export function readMeta(userId) {
  return { ...readStoredMeta(userId), archiveCount: countArchiveActivities(userId) }
}

function writeMeta(userId, meta) {
  ensureUserDir(userId)
  // `archiveCount` is derived on every read, so it is never stored.
  const { archiveCount: _derived, ...stored } = meta
  fs.writeFileSync(metaPath(userId), JSON.stringify(stored, null, 2))
}

function refreshActivityMeta(userId) {
  const db = openUserDb(userId)
  const row = db.prepare('SELECT COUNT(*) AS n, MAX(updated_at) AS watermark FROM activities').get()
  const meta = readMeta(userId)
  meta.activitiesCount = row.n || 0
  meta.activitiesWatermark = row.watermark || ''
  writeMeta(userId, meta)
  return meta
}

export function readProfile(userId) {
  ensureUserDir(userId)
  const file = profilePath(userId)
  if (!fs.existsSync(file)) return null
  return JSON.parse(fs.readFileSync(file, 'utf8'))
}

export function writeProfile(userId, doc) {
  ensureUserDir(userId)
  const now = new Date().toISOString()
  const payload = { ...doc, updatedAt: doc.updatedAt || now }
  fs.writeFileSync(profilePath(userId), JSON.stringify(payload))
  const meta = readMeta(userId)
  meta.profileVersion = Number(meta.profileVersion || 0) + 1
  meta.profileUpdatedAt = payload.updatedAt
  writeMeta(userId, meta)
  return { doc: payload, meta }
}

/** Columns of an activity summary, as the API names them. */
const SUMMARY_COLUMNS = `id, name, type, sport, date, moving_sec AS movingSec, elapsed_sec AS elapsedSec,
    distance_m AS distanceM, elevation_m AS elevationM, avg_hr AS avgHr, source, updated_at AS updatedAt,
    sub_sport AS subSport, max_hr AS maxHr, avg_cadence AS avgCadence, pool_length_m AS poolLengthM,
    pool_unit AS poolUnit, avg_power AS avgPower, metrics_json AS metricsJson`

function hydrateSummary(row) {
  const { metricsJson, ...rest } = row
  if (!metricsJson) return rest
  try {
    return { ...rest, metrics: JSON.parse(metricsJson) }
  } catch {
    return rest
  }
}

function summaryOf(activity) {
  const metrics = metricsOf(activity)
  return {
    id: String(activity.id),
    name: String(activity.name || 'Session'),
    type: String(activity.type || 'Run'),
    sport: String(activity.sport || 'run'),
    date: String(activity.date),
    movingSec: Number(activity.movingSec) || 0,
    elapsedSec: Number(activity.elapsedSec) || 0,
    distanceM: Number(activity.distanceM) || 0,
    elevationM: Number(activity.elevationM) || 0,
    avgHr: activity.avgHr == null ? null : Number(activity.avgHr),
    source: activity.source ?? null,
    updatedAt: activity.updatedAt || new Date().toISOString(),
    subSport: activity.subSport ?? null,
    maxHr: numOrNull(activity.maxHr),
    avgCadence: numOrNull(activity.avgCadence),
    poolLengthM: numOrNull(activity.poolLengthM),
    poolUnit: activity.poolUnit === 'yd' || activity.poolUnit === 'm' ? activity.poolUnit : null,
    avgPower: numOrNull(activity.avgPower),
    metricsJson: metrics ? JSON.stringify(metrics) : null,
  }
}

/** Replaces the record rows of one activity. Returns how many were written. Times are kept to 0.1 s. */
function replaceRecords(db, activityId, date, hits) {
  db.prepare('DELETE FROM activity_records WHERE activity_id = ?').run(activityId)
  const withSport = db.prepare('PRAGMA table_info(activity_records)').all().some((column) => column.name === 'sport')
  const insert = withSport
    ? db.prepare('INSERT INTO activity_records (id, activity_id, distance_m, time_sec, date, sport) VALUES (?, ?, ?, ?, ?, ?)')
    : db.prepare('INSERT INTO activity_records (id, activity_id, distance_m, time_sec, date) VALUES (?, ?, ?, ?, ?)')
  for (const hit of hits) {
    const seconds = Math.round(hit.seconds * 10) / 10
    const id = `${activityId}:${hit.sport ?? 'run'}:${hit.meters}`
    if (withSport) insert.run(id, activityId, hit.meters, seconds, date, hit.sport ?? 'run')
    else insert.run(id, activityId, hit.meters, seconds, date)
  }
  return hits.length
}

/** Removes the record rows of the given activities. `where` is a SQL condition on `activity_records`. */
function deleteRecords(db, where, params = []) {
  db.prepare(`DELETE FROM activity_records WHERE ${where}`).run(...params)
}

/** Metres per split. Only these sports get distance splits; swim, strength and other sports get none. */
const SPLIT_M = { run: 1000, ride: 5000 }

function replaceSplitLaps(db, summary, stream) {
  db.prepare(`DELETE FROM activity_laps WHERE activity_id = ? AND kind LIKE 'split_%'`).run(summary.id)
  const splitM = SPLIT_M[summary.sport]
  if (!splitM) return
  const kind = splitM === 1000 ? 'split_1k' : 'split_5k'
  const splits = distanceSplits(Array.isArray(stream) ? stream : [], splitM)
  const insert = db.prepare(`
    INSERT INTO activity_laps (
      id, activity_id, idx, name, type, sport, date, moving_sec, elapsed_sec, distance_m, elevation_m,
      avg_hr, source, kind, partial, pace_sec_per_km, start_t_s, end_t_s, avg_cadence, avg_power, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `)
  splits.forEach((split, idx) => {
    insert.run(
      `${summary.id}:${kind}:${idx}`,
      summary.id,
      idx,
      split.label,
      summary.type,
      summary.sport,
      summary.date,
      split.movingSec,
      split.elapsedSec,
      split.distanceM,
      split.elevationM,
      split.hr,
      summary.source,
      kind,
      split.partial ? 1 : 0,
      summary.sport === 'run' ? split.pace : null,
      split.startT,
      split.endT,
      null,
      split.power ?? null,
      summary.updatedAt,
    )
  })
}

export function upsertActivities(userId, activities) {
  const db = openUserDb(userId)
  const upsert = db.prepare(`
    INSERT INTO activities (
      id, name, type, sport, date, moving_sec, elapsed_sec, distance_m, elevation_m, avg_hr, source, updated_at, import_report_json,
      sub_sport, max_hr, avg_cadence, pool_length_m, pool_unit, avg_power, metrics_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      type = excluded.type,
      sport = excluded.sport,
      date = excluded.date,
      moving_sec = excluded.moving_sec,
      elapsed_sec = excluded.elapsed_sec,
      distance_m = excluded.distance_m,
      elevation_m = excluded.elevation_m,
      avg_hr = excluded.avg_hr,
      source = excluded.source,
      updated_at = excluded.updated_at,
      import_report_json = COALESCE(excluded.import_report_json, activities.import_report_json),
      sub_sport = excluded.sub_sport,
      max_hr = excluded.max_hr,
      avg_cadence = excluded.avg_cadence,
      pool_length_m = excluded.pool_length_m,
      pool_unit = excluded.pool_unit,
      avg_power = excluded.avg_power,
      metrics_json = excluded.metrics_json
  `)
  const detail = db.prepare(`
    INSERT INTO activity_detail (activity_id, track_json, stream_json, extra_json, laps_json, sets_json) VALUES (?, ?, ?, NULL, ?, ?)
    ON CONFLICT(activity_id) DO UPDATE SET
      track_json = excluded.track_json,
      stream_json = excluded.stream_json,
      extra_json = NULL,
      laps_json = excluded.laps_json,
      sets_json = excluded.sets_json
  `)
  const getExisting = db.prepare('SELECT updated_at FROM activities WHERE id = ?')

  let written = 0
  db.exec('BEGIN')
  try {
    for (const raw of activities) {
      const summary = summaryOf(raw)
      const prev = getExisting.get(summary.id)
      if (prev && prev.updated_at && summary.updatedAt < prev.updated_at && !raw.force) continue
      upsert.run(
        summary.id,
        summary.name,
        summary.type,
        summary.sport,
        summary.date,
        summary.movingSec,
        summary.elapsedSec,
        summary.distanceM,
        summary.elevationM,
        summary.avgHr,
        summary.source,
        summary.updatedAt,
        raw.importReport ? JSON.stringify(raw.importReport) : null,
        summary.subSport,
        summary.maxHr,
        summary.avgCadence,
        summary.poolLengthM,
        summary.poolUnit,
        summary.avgPower,
        summary.metricsJson,
      )
      const track = Array.isArray(raw.track) ? raw.track : []
      const stream = Array.isArray(raw.stream) ? raw.stream : []
      const sets = setsOf(raw)
      if (raw.track !== undefined || raw.stream !== undefined || raw.laps !== undefined || sets) {
        detail.run(
          summary.id,
          JSON.stringify(track),
          JSON.stringify(stream),
          Array.isArray(raw.laps) ? JSON.stringify(raw.laps) : null,
          sets ? JSON.stringify(sets) : null,
        )
        replaceSplitLaps(db, summary, stream)
      }
      // A push that does not carry the source of the records (the stream for a run, the laps for a swim) keeps them.
      if (summary.sport === 'run') {
        if (raw.stream !== undefined) replaceRecords(db, summary.id, summary.date, runHits(stream))
        else db.prepare('UPDATE activity_records SET date = ? WHERE activity_id = ?').run(summary.date, summary.id)
      } else if (summary.sport === 'swim') {
        if (raw.laps !== undefined) replaceRecords(db, summary.id, summary.date, swimHits(Array.isArray(raw.laps) ? raw.laps : [], summary.poolLengthM))
        else db.prepare('UPDATE activity_records SET date = ? WHERE activity_id = ?').run(summary.date, summary.id)
      } else {
        deleteRecords(db, 'activity_id = ?', [summary.id])
      }
      written += 1
    }
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
  const meta = refreshActivityMeta(userId)
  return { written, meta }
}

/**
 * WHERE clause on `activities` for a window. `from` / `to` compare raw `date` strings (the app's own sync uses them);
 * `fromIso` (inclusive) and `toIso` (exclusive) are UTC timestamps, used for local-day windows.
 */
function windowWhere({ from, to, fromIso, toIso, sport, sports, updatedSince } = {}) {
  const where = []
  const params = []
  if (from) {
    where.push('date >= ?')
    params.push(from)
  }
  if (to) {
    where.push('date <= ?')
    params.push(to)
  }
  if (fromIso) {
    where.push('date >= ?')
    params.push(fromIso)
  }
  if (toIso) {
    where.push('date < ?')
    params.push(toIso)
  }
  if (sport) {
    where.push('sport = ?')
    params.push(sport)
  }
  if (sports?.length) {
    where.push(`sport IN (${sports.map(() => '?').join(', ')})`)
    params.push(...sports)
  }
  if (updatedSince) {
    where.push('updated_at > ?')
    params.push(updatedSince)
  }
  return { sql: where.length ? `WHERE ${where.join(' AND ')}` : '', params }
}

export function listActivities(userId, { limit = 200, offset = 0, ...window } = {}) {
  const db = openUserDb(userId)
  const { sql: where, params } = windowWhere(window)
  const sql = `SELECT ${SUMMARY_COLUMNS} FROM activities ${where} ORDER BY date DESC LIMIT ? OFFSET ?`
  params.push(Math.min(Number(limit) || 200, 500), Number(offset) || 0)
  return db.prepare(sql).all(...params).map(hydrateSummary)
}

/** Number of activities in a window, to tell the caller whether there are more pages. */
export function countActivities(userId, window = {}) {
  const { sql: where, params } = windowWhere(window)
  return openUserDb(userId).prepare(`SELECT COUNT(*) AS n FROM activities ${where}`).get(...params).n || 0
}

/** Every activity summary of a window, oldest first. For the training load, which needs them all. */
export function activitiesBetween(userId, window = {}) {
  const { sql: where, params } = windowWhere(window)
  return openUserDb(userId)
    .prepare(`SELECT ${SUMMARY_COLUMNS} FROM activities ${where} ORDER BY date`)
    .all(...params)
    .map(hydrateSummary)
}

/** Per sport: sessions, distance, moving time, elevation, first and last date, and total strength volume. */
export function sportTotals(userId, window = {}) {
  const { sql: where, params } = windowWhere(window)
  return openUserDb(userId)
    .prepare(
      `SELECT sport, COUNT(*) AS sessions, COALESCE(SUM(distance_m), 0) AS distanceM, COALESCE(SUM(moving_sec), 0) AS movingSec,
        COALESCE(SUM(elevation_m), 0) AS elevationM, MIN(date) AS firstDate, MAX(date) AS lastDate,
        COALESCE(SUM(json_extract(metrics_json, '$.strength.totalVolumeKg')), 0) AS volumeKg
       FROM activities ${where} GROUP BY sport ORDER BY sport`,
    )
    .all(...params)
}

/**
 * Best run times per record distance, for activities whose `date` is in [from, to) (ISO timestamps, UTC).
 * One row per activity and distance, oldest first. The caller picks the best of them.
 */
export function listRecordRows(userId, { from, to } = {}) {
  const where = []
  const params = []
  if (from) {
    where.push('date >= ?')
    params.push(from)
  }
  if (to) {
    where.push('date < ?')
    params.push(to)
  }
  const sql = `SELECT activity_id AS activityId, sport, distance_m AS distanceM, time_sec AS timeSec, date
    FROM activity_records ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
    ORDER BY date, distance_m`
  return openUserDb(userId).prepare(sql).all(...params)
}

export function listActivityIds(userId) {
  return openUserDb(userId)
    .prepare('SELECT id, updated_at AS updatedAt FROM activities ORDER BY date DESC')
    .all()
}

/** Laps, track, stream, strength sets: the parts of an activity that are not in the summary. */
function readDetail(db, id) {
  return db.prepare('SELECT track_json, stream_json, laps_json, sets_json FROM activity_detail WHERE activity_id = ?').get(id)
}

function withDetail(out, detail) {
  out.track = detail ? JSON.parse(detail.track_json) : []
  out.stream = detail ? JSON.parse(detail.stream_json) : []
  if (detail?.laps_json) out.laps = JSON.parse(detail.laps_json)
  if (detail?.sets_json) out.metrics = { ...out.metrics, strength: { ...out.metrics?.strength, sets: JSON.parse(detail.sets_json) } }
  return out
}

export function getActivity(userId, id, { includeLaps = false, includeStream = false } = {}) {
  const db = openUserDb(userId)
  const row = db.prepare(`SELECT ${SUMMARY_COLUMNS} FROM activities WHERE id = ?`).get(id)
  if (!row) return null
  const out = hydrateSummary(row)
  if (includeLaps) {
    out.laps = db
      .prepare(
        `SELECT id, activity_id AS activityId, idx, name, type, sport, date, moving_sec AS movingSec,
          elapsed_sec AS elapsedSec, distance_m AS distanceM, elevation_m AS elevationM, avg_hr AS avgHr,
          source, kind, partial, pace_sec_per_km AS paceSecPerKm, start_t_s AS startTS, end_t_s AS endTS,
          avg_cadence AS avgCadence, avg_power AS avgPower, updated_at AS updatedAt
         FROM activity_laps WHERE activity_id = ? ORDER BY kind, idx`,
      )
      .all(id)
      .map((lap) => ({ ...lap, partial: Boolean(lap.partial) }))
  }
  if (includeStream) return withDetail(out, readDetail(db, id))
  return out
}

/** Laps of the given activities, for swim pace and SWOLF when the summary did not store them. */
export function lapsByActivity(userId, ids) {
  const map = new Map()
  if (!ids?.length) return map
  const db = openUserDb(userId)
  const rows = db.prepare(`SELECT activity_id AS id, laps_json AS lapsJson FROM activity_detail WHERE activity_id IN (${ids.map(() => '?').join(',')})`).all(...ids)
  for (const row of rows) {
    const laps = parseLaps(row.lapsJson)
    if (laps.length > 0) map.set(row.id, laps)
  }
  return map
}

/**
 * Newest strength activities that stored sets, without the stream or the track.
 * ponytail: the caller caps the scan. Raise it if one exercise's last set sits further back than the cap.
 */
export function recentStrengthSets(userId, scan = 200) {
  return openUserDb(userId)
    .prepare(
      `SELECT a.id AS activityId, a.date AS date, d.sets_json AS setsJson
       FROM activities a
       JOIN activity_detail d ON d.activity_id = a.id
       WHERE a.sport = 'strength' AND d.sets_json IS NOT NULL
       ORDER BY a.date DESC
       LIMIT ?`,
    )
    .all(scan)
}

/** The stream (time, distance, heart rate, ...) of one activity. Read one at a time, so long windows stay small in memory. */
export function streamOf(userId, id) {
  const row = openUserDb(userId).prepare('SELECT stream_json FROM activity_detail WHERE activity_id = ?').get(id)
  return row ? parseStream(row.stream_json) : []
}

/**
 * One activity split into its parts, for the MCP tools: summary, device laps, distance splits, strength sets,
 * and (only when asked) the track and the stream. Null when the activity does not exist.
 */
export function activityParts(userId, id, { stream = false, track = false } = {}) {
  const db = openUserDb(userId)
  const row = db.prepare(`SELECT ${SUMMARY_COLUMNS} FROM activities WHERE id = ?`).get(id)
  if (!row) return null
  const detail = readDetail(db, id)
  const splits = db
    .prepare(
      `SELECT idx, name, kind, partial, moving_sec AS movingSec, elapsed_sec AS elapsedSec, distance_m AS distanceM,
        elevation_m AS elevationM, avg_hr AS avgHr, pace_sec_per_km AS paceSecPerKm, start_t_s AS startTS, end_t_s AS endTS,
        avg_power AS avgPower
       FROM activity_laps WHERE activity_id = ? AND kind LIKE 'split_%' ORDER BY kind, idx`,
    )
    .all(id)
    .map((split) => ({ ...split, partial: Boolean(split.partial) }))
  const parse = (json, fallback) => {
    if (!json) return fallback
    try {
      return JSON.parse(json)
    } catch {
      return fallback
    }
  }
  return {
    summary: hydrateSummary(row),
    laps: parse(detail?.laps_json, []),
    splits,
    sets: parse(detail?.sets_json, []),
    stream: stream ? parse(detail?.stream_json, []) : undefined,
    track: track ? parse(detail?.track_json, []) : undefined,
  }
}

export function deleteActivity(userId, id) {
  const db = openUserDb(userId)
  db.exec('BEGIN')
  try {
    deleteRecords(db, 'activity_id = ?', [id])
    db.prepare('DELETE FROM activity_laps WHERE activity_id = ?').run(id)
    db.prepare('DELETE FROM activity_detail WHERE activity_id = ?').run(id)
    db.prepare('DELETE FROM activities WHERE id = ?').run(id)
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
  return refreshActivityMeta(userId)
}

function deleteActivitiesWhere(db, where) {
  db.exec('BEGIN')
  try {
    db.exec(`DELETE FROM activity_records WHERE activity_id IN (SELECT id FROM activities WHERE ${where})`)
    db.exec(`DELETE FROM activity_laps WHERE activity_id IN (SELECT id FROM activities WHERE ${where})`)
    db.exec(`DELETE FROM activity_detail WHERE activity_id IN (SELECT id FROM activities WHERE ${where})`)
    db.exec(`DELETE FROM activities WHERE ${where}`)
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

/** Removes the imported-zip history. Live Garmin / COROS activities stay. */
export function deleteArchiveActivities(userId) {
  deleteActivitiesWhere(openUserDb(userId), ARCHIVE_WHERE)
  return refreshActivityMeta(userId)
}

/** Removes everything the account stored: activities, profile, connector logins and counters. The login itself stays. */
export function deleteAllUserData(userId) {
  deleteActivitiesWhere(openUserDb(userId), '1 = 1')
  for (const file of [profilePath(userId), credentialsPath(userId)]) fs.rmSync(file, { force: true })
  writeMeta(userId, { ...EMPTY_META })
  return readMeta(userId)
}

export function importArchive(userId, archive) {
  const activities = Array.isArray(archive?.activities) ? archive.activities : []
  const now = archive?.updatedAt || new Date().toISOString()
  const rows = activities.map((activity) => ({
    ...activity,
    updatedAt: activity.updatedAt || now,
    force: true,
    importReport: archive.report ?? null,
  }))
  return upsertActivities(userId, rows)
}

/** Batch full activities for device sync (summary + track + stream + laps + strength sets). */
export function exportActivitiesBatch(userId, { limit = 20, offset = 0, updatedSince } = {}) {
  const summaries = listActivities(userId, { limit, offset, updatedSince })
  const db = openUserDb(userId)
  return summaries.map((summary) => withDetail({ ...summary }, readDetail(db, summary.id)))
}

/** Closes every open per-user connection. Used by tests, so their folders can be removed. */
export function closeUserDbs() {
  for (const db of openDbs.values()) db.close()
  openDbs.clear()
}

/** Exposed for the migration script and tests. */
export const __testing = { createBaseSchema, metricsOf, setsOf, summaryOf }
