import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { dataRoot, ensureUserDir, userDir } from '../paths.js'

const PROVIDERS = new Set(['garmin', 'coros'])

function secretKey() {
  const fromEnv = process.env.CREDENTIALS_SECRET
  if (fromEnv && fromEnv.trim()) {
    return crypto.createHash('sha256').update(fromEnv.trim()).digest()
  }
  const keyPath = path.join(dataRoot(), 'credentials.key')
  if (fs.existsSync(keyPath)) {
    return Buffer.from(fs.readFileSync(keyPath, 'utf8').trim(), 'hex')
  }
  const key = crypto.randomBytes(32)
  fs.mkdirSync(dataRoot(), { recursive: true })
  fs.writeFileSync(keyPath, key.toString('hex'), { mode: 0o600 })
  return key
}

export function credentialsPath(userId) {
  return path.join(userDir(userId), 'credentials.enc')
}

function emptyDoc() {
  return { garmin: null, coros: null, refused: {}, updatedAt: '' }
}

function encrypt(plain) {
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv('aes-256-gcm', secretKey(), iv)
  const body = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return Buffer.concat([Buffer.from('v1'), iv, tag, body])
}

function decrypt(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 3 + 12 + 16) throw new Error('Corrupt credentials')
  if (buf.subarray(0, 2).toString('utf8') !== 'v1') throw new Error('Unknown credentials version')
  const iv = buf.subarray(2, 14)
  const tag = buf.subarray(14, 30)
  const data = buf.subarray(30)
  const decipher = crypto.createDecipheriv('aes-256-gcm', secretKey(), iv)
  decipher.setAuthTag(tag)
  return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8')
}

function readDoc(userId) {
  ensureUserDir(userId)
  const file = credentialsPath(userId)
  if (!fs.existsSync(file)) return emptyDoc()
  try {
    const parsed = JSON.parse(decrypt(fs.readFileSync(file)))
    return {
      garmin: parsed?.garmin && typeof parsed.garmin === 'object' ? parsed.garmin : null,
      coros: parsed?.coros && typeof parsed.coros === 'object' ? parsed.coros : null,
      refused: parsed?.refused && typeof parsed.refused === 'object' ? parsed.refused : {},
      updatedAt: typeof parsed?.updatedAt === 'string' ? parsed.updatedAt : '',
    }
  } catch {
    return emptyDoc()
  }
}

function writeDoc(userId, doc) {
  ensureUserDir(userId)
  const next = {
    garmin: doc.garmin ?? null,
    coros: doc.coros ?? null,
    refused: doc.refused ?? {},
    updatedAt: new Date().toISOString(),
  }
  fs.writeFileSync(credentialsPath(userId), encrypt(JSON.stringify(next)), { mode: 0o600 })
}

function looksGarmin(row) {
  return row && typeof row === 'object' && typeof row.apiKey === 'string' && row.apiKey.trim() !== ''
}

function looksCoros(row) {
  return (
    row &&
    typeof row === 'object' &&
    typeof row.clientId === 'string' &&
    typeof row.refreshToken === 'string' &&
    typeof row.accessToken === 'string' &&
    typeof row.host === 'string'
  )
}

/** What stays the same for as long as a login does: renewed COROS tokens keep their client. */
function loginId(provider, state) {
  return provider === 'garmin' ? state?.apiKey : state?.clientId
}

const TOKEN_KEYS = { garmin: ['token', 'tokenExpiresAt'], coros: ['accessToken', 'refreshToken', 'tokenExpiresAt'] }

/** Private connector secrets for one account. Never part of profile.json. `refused` marks a login the service no longer accepts. */
export function readCredentials(userId) {
  const doc = readDoc(userId)
  const out = (provider) => (doc[provider] && doc.refused[provider] ? { ...doc[provider], refused: true } : doc[provider])
  return { garmin: out('garmin'), coros: out('coros'), updatedAt: doc.updatedAt }
}

/** Changes a login only while `isSame` still recognises it, so an answer about an old login never touches a new one. */
function changeLogin(userId, provider, isSame, change) {
  const doc = readDoc(userId)
  if (!doc[provider] || !isSame(doc[provider])) return false
  change(doc)
  writeDoc(userId, doc)
  return true
}

/** Saves renewed tokens. They prove that the login works. */
export function updateLogin(userId, provider, id, patch) {
  return changeLogin(userId, provider, (state) => loginId(provider, state) === id, (doc) => {
    doc[provider] = { ...doc[provider], ...patch }
    delete doc.refused[provider]
  })
}

/**
 * Remembers that the service refused a login, until the athlete reconnects. `secret` is what was refused: the Garmin key
 * or the COROS refresh token. A login that was renewed meanwhile is left alone.
 */
export function markRefused(userId, provider, secret) {
  const isSame = (state) => (provider === 'garmin' ? state.apiKey : state.refreshToken) === secret
  return changeLogin(userId, provider, isSame, (doc) => {
    doc.refused[provider] = new Date().toISOString()
  })
}

export function putCredential(userId, provider, state) {
  if (!PROVIDERS.has(provider)) throw Object.assign(new Error('Unknown provider'), { status: 400 })
  if (provider === 'garmin' && !looksGarmin(state)) throw Object.assign(new Error('Invalid Garmin credentials'), { status: 400 })
  if (provider === 'coros' && !looksCoros(state)) throw Object.assign(new Error('Invalid COROS credentials'), { status: 400 })
  const doc = readDoc(userId)
  const stored = doc[provider]
  const { refused: _derived, ...next } = state
  const sameLogin = stored && loginId(provider, stored) === loginId(provider, next)
  const age = (Number(next.tokenExpiresAt) || 0) - (Number(stored?.tokenExpiresAt) || 0)
  // The server may have renewed the login for a coach: a browser with older tokens must not bring them back.
  if (sameLogin && age < 0) for (const key of TOKEN_KEYS[provider]) next[key] = stored[key]
  if (!sameLogin || age > 0) delete doc.refused[provider]
  doc[provider] = next
  writeDoc(userId, doc)
  return readCredentials(userId)
}

export function deleteCredential(userId, provider) {
  if (!PROVIDERS.has(provider)) throw Object.assign(new Error('Unknown provider'), { status: 400 })
  const doc = readDoc(userId)
  doc[provider] = null
  delete doc.refused[provider]
  writeDoc(userId, doc)
  return readCredentials(userId)
}
