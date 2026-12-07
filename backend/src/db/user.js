import fs from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { distanceSplits } from '../splits.js'
import { ensureUserDir, metaPath, profilePath, userDbPath } from '../paths.js'
import { credentialsPath } from './credentials.js'

const openDbs = new Map()

function openUserDb(userId) {
  ensureUserDir(userId)
  let db = openDbs.get(userId)
  if (db) return db
  db = new DatabaseSync(userDbPath(userId))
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
  const detailColumns = db.prepare('PRAGMA table_info(activity_detail)').all().map((column) => column.name)
  if (!detailColumns.includes('extra_json')) db.exec('ALTER TABLE activity_detail ADD COLUMN extra_json TEXT')
  openDbs.set(userId, db)
  return db
}

/** FIT figures kept beside the track and the stream: laps (with swim intervals and rests), pool length, sub sport. */
const EXTRA_KEYS = ['laps', 'poolLengthM', 'poolUnit', 'subSport', 'maxHr', 'avgCadence', 'sessionPace100', 'sessionSwolf', 'sessionStrokesPerLength']

function extraOf(activity) {
  const extra = {}
  for (const key of EXTRA_KEYS) {
    if (activity[key] === undefined) continue
    if (key === 'laps' && !Array.isArray(activity.laps)) continue
    extra[key] = activity[key]
  }
  return Object.keys(extra).length ? JSON.stringify(extra) : null
}

function withExtra(activity, json) {
  if (!json) return activity
  try {
    return { ...activity, ...JSON.parse(json) }
  } catch {
    return activity
  }
}

const EMPTY_META = { profileVersion: 0, profileUpdatedAt: '', activitiesWatermark: '', activitiesCount: 0 }

/**
 * Activities that came from an imported zip (Strava, Garmin export) or from before connectors existed.
 * Rows from the live Garmin / COROS sync are not the archive.
 */
const ARCHIVE_WHERE = `(source IS NULL OR source NOT IN ('garmin', 'coros'))`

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

function summaryOf(activity) {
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
  }
}

function replaceSplitLaps(db, summary, stream) {
  db.prepare(`DELETE FROM activity_laps WHERE activity_id = ? AND kind = 'split_1k'`).run(summary.id)
  const splits = distanceSplits(Array.isArray(stream) ? stream : [], 1000)
  const insert = db.prepare(`
    INSERT INTO activity_laps (
      id, activity_id, idx, name, type, sport, date, moving_sec, elapsed_sec, distance_m, elevation_m,
      avg_hr, source, kind, partial, pace_sec_per_km, start_t_s, end_t_s, avg_cadence, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `)
  splits.forEach((split, idx) => {
    insert.run(
      `${summary.id}:split_1k:${idx}`,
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
      'split_1k',
      split.partial ? 1 : 0,
      split.pace,
      split.startT,
      split.endT,
      null,
      summary.updatedAt,
    )
  })
}

export function upsertActivities(userId, activities) {
  const db = openUserDb(userId)
  const upsert = db.prepare(`
    INSERT INTO activities (
      id, name, type, sport, date, moving_sec, elapsed_sec, distance_m, elevation_m, avg_hr, source, updated_at, import_report_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
      import_report_json = COALESCE(excluded.import_report_json, activities.import_report_json)
  `)
  const detail = db.prepare(`
    INSERT INTO activity_detail (activity_id, track_json, stream_json, extra_json) VALUES (?, ?, ?, ?)
    ON CONFLICT(activity_id) DO UPDATE SET track_json = excluded.track_json, stream_json = excluded.stream_json, extra_json = excluded.extra_json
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
      )
      const track = Array.isArray(raw.track) ? raw.track : []
      const stream = Array.isArray(raw.stream) ? raw.stream : []
      if (raw.track !== undefined || raw.stream !== undefined || raw.laps !== undefined) {
        detail.run(summary.id, JSON.stringify(track), JSON.stringify(stream), extraOf(raw))
        replaceSplitLaps(db, summary, stream)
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

export function listActivities(userId, { from, to, limit = 200, offset = 0, updatedSince } = {}) {
  const db = openUserDb(userId)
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
  if (updatedSince) {
    where.push('updated_at > ?')
    params.push(updatedSince)
  }
  const sql = `SELECT id, name, type, sport, date, moving_sec AS movingSec, elapsed_sec AS elapsedSec,
    distance_m AS distanceM, elevation_m AS elevationM, avg_hr AS avgHr, source, updated_at AS updatedAt
    FROM activities ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
    ORDER BY date DESC LIMIT ? OFFSET ?`
  params.push(Math.min(Number(limit) || 200, 500), Number(offset) || 0)
  return db.prepare(sql).all(...params)
}

export function listActivityIds(userId) {
  return openUserDb(userId)
    .prepare('SELECT id, updated_at AS updatedAt FROM activities ORDER BY date DESC')
    .all()
}

export function getActivity(userId, id, { includeLaps = false, includeStream = false } = {}) {
  const db = openUserDb(userId)
  const row = db
    .prepare(
      `SELECT id, name, type, sport, date, moving_sec AS movingSec, elapsed_sec AS elapsedSec,
        distance_m AS distanceM, elevation_m AS elevationM, avg_hr AS avgHr, source, updated_at AS updatedAt
       FROM activities WHERE id = ?`,
    )
    .get(id)
  if (!row) return null
  const out = { ...row }
  if (includeLaps) {
    out.laps = db
      .prepare(
        `SELECT id, activity_id AS activityId, idx, name, type, sport, date, moving_sec AS movingSec,
          elapsed_sec AS elapsedSec, distance_m AS distanceM, elevation_m AS elevationM, avg_hr AS avgHr,
          source, kind, partial, pace_sec_per_km AS paceSecPerKm, start_t_s AS startTS, end_t_s AS endTS,
          avg_cadence AS avgCadence, updated_at AS updatedAt
         FROM activity_laps WHERE activity_id = ? ORDER BY kind, idx`,
      )
      .all(id)
      .map((lap) => ({ ...lap, partial: Boolean(lap.partial) }))
  }
  if (includeStream) {
    const detail = db.prepare('SELECT track_json, stream_json, extra_json FROM activity_detail WHERE activity_id = ?').get(id)
    out.track = detail ? JSON.parse(detail.track_json) : []
    out.stream = detail ? JSON.parse(detail.stream_json) : []
    return withExtra(out, detail?.extra_json)
  }
  return out
}

export function deleteActivity(userId, id) {
  const db = openUserDb(userId)
  db.exec('BEGIN')
  try {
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

/** Batch full activities for device sync (summary + track + stream). */
export function exportActivitiesBatch(userId, { limit = 20, offset = 0, updatedSince } = {}) {
  const summaries = listActivities(userId, { limit, offset, updatedSince })
  const db = openUserDb(userId)
  const detail = db.prepare('SELECT track_json, stream_json, extra_json FROM activity_detail WHERE activity_id = ?')
  return summaries.map((summary) => {
    const row = detail.get(summary.id)
    return withExtra(
      {
        ...summary,
        track: row ? JSON.parse(row.track_json) : [],
        stream: row ? JSON.parse(row.stream_json) : [],
      },
      row?.extra_json,
    )
  })
}
