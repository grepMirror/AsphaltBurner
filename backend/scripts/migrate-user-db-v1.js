/**
 * Moves every user database to schema version 1 (see `migrateUserDb` in src/db/user.js).
 *
 * Only accounts listed in app.sqlite are migrated; any other folder (for example `*.bak-before-*`) is skipped.
 * Before a file is changed, it is copied to `user.sqlite.bak-v0`. An existing backup is never overwritten: the
 * script stops instead. If a migration fails, the backup is copied back and the script stops.
 *
 * Usage (inside the backend container, ideally with the backend stopped so no request writes during the run):
 *   node --experimental-sqlite scripts/migrate-user-db-v1.js --dry-run   # report only
 *   node --experimental-sqlite scripts/migrate-user-db-v1.js             # migrate
 */
import fs from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { appDbPath, userDbPath } from '../src/paths.js'
import { migrateUserDb, userDbVersion, USER_DB_VERSION } from '../src/db/user.js'

const dryRun = process.argv.includes('--dry-run')
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function activityCount(file) {
  const db = new DatabaseSync(file, { readOnly: true })
  try {
    return db.prepare('SELECT COUNT(*) AS n FROM activities').get().n
  } finally {
    db.close()
  }
}

const app = new DatabaseSync(appDbPath(), { readOnly: true })
const accounts = app.prepare('SELECT id FROM users ORDER BY id').all().map((row) => row.id)
app.close()

let failed = false
for (const userId of accounts) {
  if (!UUID.test(userId)) {
    console.log(`skip ${userId}: not a user id`)
    continue
  }
  const file = userDbPath(userId)
  if (!fs.existsSync(file)) {
    console.log(`skip ${userId}: no user.sqlite`)
    continue
  }
  const before = userDbVersion(new DatabaseSync(file, { readOnly: true }))
  if (before >= USER_DB_VERSION) {
    console.log(`skip ${userId}: already version ${before}`)
    continue
  }
  if (dryRun) {
    console.log(`would migrate ${userId}: version ${before} -> ${USER_DB_VERSION}, ${activityCount(file)} activities`)
    continue
  }

  const backup = `${file}.bak-v0`
  if (fs.existsSync(backup)) {
    console.error(`stop ${userId}: ${backup} already exists. Move it away before running again.`)
    failed = true
    break
  }
  fs.copyFileSync(file, backup)
  const activitiesBefore = activityCount(file)

  try {
    const db = new DatabaseSync(file)
    const result = migrateUserDb(db)
    const version = userDbVersion(db)
    const integrity = db.prepare('PRAGMA integrity_check').get().integrity_check
    db.close()
    const activitiesAfter = activityCount(file)
    if (version !== USER_DB_VERSION || integrity !== 'ok' || activitiesAfter !== activitiesBefore) {
      throw new Error(`verification failed: version ${version}, integrity ${integrity}, activities ${activitiesBefore} -> ${activitiesAfter}`)
    }
    console.log(`migrated ${userId}: version ${result.from} -> ${result.to}, ${result.migrated} rows backfilled, ${activitiesAfter} activities`)
  } catch (error) {
    console.error(`failed ${userId}: ${error.message}. Restoring the backup.`)
    fs.copyFileSync(backup, file)
    failed = true
    break
  }
}

if (failed) process.exitCode = 1
console.log(dryRun ? 'dry run done' : 'done. Backups are kept as user.sqlite.bak-v0 until you delete them.')
