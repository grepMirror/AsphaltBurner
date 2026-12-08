import crypto from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { appDbPath, ensureRoot } from '../paths.js'

let db

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(password, salt, 64).toString('hex')
  return `${salt}:${hash}`
}

function verifyPassword(password, stored) {
  const [salt, hash] = String(stored).split(':')
  if (!salt || !hash) return false
  const next = crypto.scryptSync(password, salt, 64).toString('hex')
  return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(next, 'hex'))
}

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex')
}

export function openAppDb() {
  if (db) return db
  ensureRoot()
  db = new DatabaseSync(appDbPath())
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS invites (
      code TEXT PRIMARY KEY,
      created_at TEXT NOT NULL,
      used_by_user_id TEXT,
      used_at TEXT
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS shares (
      owner_id TEXT NOT NULL,
      grantee_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (owner_id, grantee_id)
    );
  `)
  return db
}

export function ensureBootstrapInvite() {
  const database = openAppDb()
  const count = database.prepare('SELECT COUNT(*) AS n FROM invites').get().n
  if (count > 0) return null
  const code = process.env.BOOTSTRAP_INVITE || 'asphalt-friends'
  database.prepare('INSERT OR IGNORE INTO invites (code, created_at) VALUES (?, ?)').run(code, new Date().toISOString())
  return code
}

export function createInvite(code) {
  const database = openAppDb()
  database.prepare('INSERT INTO invites (code, created_at) VALUES (?, ?)').run(code, new Date().toISOString())
}

/** Unused invite for sharing with a friend. */
export function mintInvite() {
  const code = `invite-${crypto.randomBytes(4).toString('hex')}`
  createInvite(code)
  return code
}

export function registerUser({ invite, username, password }) {
  const database = openAppDb()
  const name = String(username || '')
    .trim()
    .toLowerCase()
  if (!/^[a-z0-9._-]{3,32}$/.test(name)) throw Object.assign(new Error('Invalid username'), { status: 400 })
  if (typeof password !== 'string' || password.length < 8) throw Object.assign(new Error('Password too short'), { status: 400 })

  const row = database.prepare('SELECT code, used_by_user_id FROM invites WHERE code = ?').get(String(invite || '').trim())
  if (!row) throw Object.assign(new Error('Unknown invite'), { status: 400 })
  if (row.used_by_user_id) throw Object.assign(new Error('Invite already used'), { status: 400 })

  const existing = database.prepare('SELECT id FROM users WHERE username = ?').get(name)
  if (existing) throw Object.assign(new Error('Username taken'), { status: 409 })

  const id = crypto.randomUUID()
  const now = new Date().toISOString()
  database.exec('BEGIN')
  try {
    database.prepare('INSERT INTO users (id, username, password_hash, created_at) VALUES (?, ?, ?, ?)').run(id, name, hashPassword(password), now)
    database.prepare('UPDATE invites SET used_by_user_id = ?, used_at = ? WHERE code = ?').run(id, now, row.code)
    database.exec('COMMIT')
  } catch (error) {
    database.exec('ROLLBACK')
    throw error
  }
  return { id, username: name }
}

export function loginUser({ username, password }) {
  const database = openAppDb()
  const name = String(username || '')
    .trim()
    .toLowerCase()
  const user = database.prepare('SELECT id, username, password_hash FROM users WHERE username = ?').get(name)
  if (!user || !verifyPassword(password, user.password_hash)) {
    throw Object.assign(new Error('Bad credentials'), { status: 401 })
  }
  const token = crypto.randomBytes(32).toString('hex')
  const now = new Date()
  const expires = new Date(now.getTime() + 1000 * 60 * 60 * 24 * 30)
  database
    .prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
    .run(hashToken(token), user.id, now.toISOString(), expires.toISOString())
  return { token, user: { id: user.id, username: user.username }, expiresAt: expires.toISOString() }
}

export function changePassword(userId, { currentPassword, newPassword }) {
  if (typeof newPassword !== 'string' || newPassword.length < 8) {
    throw Object.assign(new Error('Password too short'), { status: 400 })
  }
  const database = openAppDb()
  const user = database.prepare('SELECT id, password_hash FROM users WHERE id = ?').get(userId)
  if (!user || typeof currentPassword !== 'string' || !verifyPassword(currentPassword, user.password_hash)) {
    throw Object.assign(new Error('Current password is incorrect'), { status: 401 })
  }
  database.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(newPassword), userId)
  return { ok: true }
}

export function userFromAuth(header) {
  if (!header || typeof header !== 'string' || !header.toLowerCase().startsWith('bearer ')) return null
  const token = header.slice(7).trim()
  if (!token) return null
  const database = openAppDb()
  const row = database
    .prepare(
      `SELECT s.user_id AS id, u.username AS username, s.expires_at AS expires_at
       FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`,
    )
    .get(hashToken(token))
  if (!row) return null
  if (Date.parse(row.expires_at) < Date.now()) {
    database.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token))
    return null
  }
  return { id: row.id, username: row.username }
}

/** Grants `granteeUsername` the right to act as `ownerId` (the grantee must already have an account). */
export function addShare(ownerId, granteeUsername) {
  const database = openAppDb()
  const name = String(granteeUsername || '')
    .trim()
    .toLowerCase()
  const grantee = database.prepare('SELECT id, username FROM users WHERE username = ?').get(name)
  if (!grantee) throw Object.assign(new Error('No account with that username'), { status: 404 })
  if (grantee.id === ownerId) throw Object.assign(new Error('You cannot share with yourself'), { status: 400 })
  database
    .prepare('INSERT OR IGNORE INTO shares (owner_id, grantee_id, created_at) VALUES (?, ?, ?)')
    .run(ownerId, grantee.id, new Date().toISOString())
  return { id: grantee.id, username: grantee.username }
}

/** Removes the grant from `ownerId` to `granteeId`. Either side may call it. */
export function removeShare(ownerId, granteeId) {
  openAppDb().prepare('DELETE FROM shares WHERE owner_id = ? AND grantee_id = ?').run(ownerId, granteeId)
}

/** Who has access to whom, for the sharing panel: `givenTo` are the grantees of `userId`, `receivedFrom` the owners. */
export function listShares(userId) {
  const database = openAppDb()
  const givenTo = database
    .prepare('SELECT u.id AS id, u.username AS username FROM shares s JOIN users u ON u.id = s.grantee_id WHERE s.owner_id = ? ORDER BY u.username')
    .all(userId)
  const receivedFrom = database
    .prepare('SELECT u.id AS id, u.username AS username FROM shares s JOIN users u ON u.id = s.owner_id WHERE s.grantee_id = ? ORDER BY u.username')
    .all(userId)
  return { givenTo, receivedFrom }
}

/** The athlete `granteeId` may act as, or null when `ownerId` never shared with them. */
export function sharedAthlete(granteeId, ownerId) {
  return (
    openAppDb()
      .prepare(
        `SELECT u.id AS id, u.username AS username FROM shares s JOIN users u ON u.id = s.owner_id
         WHERE s.owner_id = ? AND s.grantee_id = ?`,
      )
      .get(ownerId, granteeId) ?? null
  )
}

export function logoutToken(header) {
  if (!header || typeof header !== 'string' || !header.toLowerCase().startsWith('bearer ')) return
  const token = header.slice(7).trim()
  if (!token) return
  openAppDb().prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token))
}
