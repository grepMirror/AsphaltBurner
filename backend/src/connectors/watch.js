/**
 * Garmin and COROS calls made by the server with an athlete's stored login, for a coach.
 * The coach's browser names one of the few reads below and gets workout data back. It never sees a key or a token.
 */
import { parseFitUrls } from '../../shared/corosText.js'
import { markRefused, readCredentials, updateLogin } from '../db/credentials.js'
import { coros, isCorosFileUrl } from './coros.js'
import { garmin } from './garmin.js'
import { fetchUpstream } from './upstream.js'

const TIMEOUT_MS = 60 * 1000
/** Garmin tokens live 24 hours. */
const GARMIN_TOKEN_MS = 23 * 60 * 60 * 1000
const COROS_MARGIN_MS = 60 * 1000

/** `code` tells the browser what happened. The message never quotes Garmin or COROS. */
export class WatchError extends Error {
  constructor(status, code, message) {
    super(message)
    this.status = status
    this.code = code
  }
}
const badRequest = () => new WatchError(400, 'bad_request', 'Bad request')
const refusedError = () => new WatchError(409, 'login_refused', 'The connection must be renewed')
const limitError = () => new WatchError(429, 'limit', 'Limit reached')
const unavailable = () => new WatchError(502, 'unavailable', 'The service did not answer')

async function call(connector, url, init = {}) {
  try {
    return await fetchUpstream(connector, url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) })
  } catch {
    throw unavailable()
  }
}

/** Runs one login renewal at a time per key. Callers that arrive meanwhile share its result. */
const renewals = new Map()
function once(key, renew) {
  const running = renewals.get(key)
  if (running) return running
  const started = renew().finally(() => renewals.delete(key))
  renewals.set(key, started)
  return started
}

/** The stored login. A refused one is not tried again until the athlete reconnects. */
function loginOf(userId, provider) {
  const state = readCredentials(userId)[provider]
  if (!state) throw new WatchError(404, 'not_connected', 'Not connected')
  if (state.refused) throw refusedError()
  return state
}

/* Garmin */

/** `stale` is a token Garmin just rejected: a new one is made from the key. */
async function garminToken(userId, stale = null) {
  const state = loginOf(userId, 'garmin')
  if (state.token && state.token !== stale && Date.now() < state.tokenExpiresAt) return state.token
  return once(`garmin:${userId}`, async () => {
    const response = await call(garmin, `${garmin.host}/personalapitoken-service/personal-api/personal-api-key/token`, {
      method: 'POST',
      headers: { authorization: `ApiKey ${state.apiKey}` },
    })
    if (response.status === 401 || response.status === 403) {
      markRefused(userId, 'garmin', state.apiKey)
      throw refusedError()
    }
    if (response.status === 429) throw limitError()
    if (!response.ok) throw unavailable()
    let token = (await response.text()).trim()
    if (token.startsWith('{') || token.startsWith('"')) {
      try {
        const body = JSON.parse(token)
        token = typeof body === 'string' ? body : String(body.access_token ?? '')
      } catch {
        throw unavailable()
      }
    }
    if (!token.startsWith('eyJ')) throw unavailable()
    updateLogin(userId, 'garmin', state.apiKey, { token, tokenExpiresAt: Date.now() + GARMIN_TOKEN_MS })
    return token
  })
}

async function garminGet(userId, path) {
  const get = (token) => call(garmin, `${garmin.host}${path}`, { headers: { authorization: `Bearer ${token}` } })
  const token = await garminToken(userId)
  let response = await get(token)
  if (response.status === 401) response = await get(await garminToken(userId, token))
  if (response.status === 429) throw limitError()
  if (!response.ok) throw unavailable()
  return response
}

/* COROS */

/** The stored host is used only when it is one of COROS's own, since the login is sent to it. */
const corosHost = (state) => (coros.hosts.includes(state.host) ? state.host : coros.host)

async function corosLogin(userId, stale = null) {
  const state = loginOf(userId, 'coros')
  if (state.accessToken !== stale && Date.now() < state.tokenExpiresAt - COROS_MARGIN_MS) return state
  return once(`coros:${userId}`, async () => {
    const host = corosHost(state)
    const discovery = await call(coros, `${host}/.well-known/oauth-authorization-server`)
    if (!discovery.ok) throw unavailable()
    let endpoint
    try {
      endpoint = new URL((await discovery.json()).token_endpoint)
    } catch {
      throw unavailable()
    }
    const response = await call(coros, `${host}${endpoint.pathname}${endpoint.search}`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: state.refreshToken, client_id: state.clientId }).toString(),
    })
    const body = await response.json().catch(() => ({}))
    if (response.status === 401 || response.status === 403 || ['invalid_grant', 'invalid_client', 'unauthorized_client'].includes(body.error)) {
      // The athlete's own browser may have renewed the login meanwhile, which ends the old one.
      const latest = loginOf(userId, 'coros')
      if (latest.refreshToken !== state.refreshToken) return latest
      markRefused(userId, 'coros', state.refreshToken)
      throw refusedError()
    }
    if (response.status === 429) throw limitError()
    if (!response.ok || !body.access_token) throw unavailable()
    // Saved before it is used: COROS may have ended the previous refresh token already.
    const patch = {
      accessToken: body.access_token,
      refreshToken: body.refresh_token || state.refreshToken,
      tokenExpiresAt: Date.now() + Math.max(60, Number(body.expires_in) || 30 * 24 * 3600) * 1000,
    }
    updateLogin(userId, 'coros', state.clientId, patch)
    return { ...state, ...patch }
  })
}

/** The last JSON-RPC message of a plain or event-stream answer. */
function parseRpc(text) {
  const lines = text.split(/\r?\n/).filter((line) => line.startsWith('data:'))
  try {
    return JSON.parse(lines.length ? lines[lines.length - 1].slice(5) : text)
  } catch {
    throw unavailable()
  }
}

/** Open COROS sessions, one per account, reused while the access token stays the same. */
const sessions = new Map()

async function rpc(session, message) {
  const headers = { authorization: `Bearer ${session.token}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' }
  if (session.protocol) headers['mcp-protocol-version'] = session.protocol
  if (session.id) headers['mcp-session-id'] = session.id
  return call(coros, `${session.host}/mcp`, { method: 'POST', headers, body: JSON.stringify({ jsonrpc: '2.0', ...message }) })
}

/** Null when COROS rejects the access token. */
async function openSession(state) {
  const session = { host: corosHost(state), token: state.accessToken, id: null, protocol: null }
  const response = await rpc(session, {
    id: 1,
    method: 'initialize',
    params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'asphaltburner', version: '1.0' } },
  })
  if (response.status === 401) return null
  if (response.status === 429) throw limitError()
  if (!response.ok) throw unavailable()
  session.protocol = parseRpc(await response.text())?.result?.protocolVersion || '2025-03-26'
  session.id = response.headers.get('mcp-session-id')
  await rpc(session, { method: 'notifications/initialized' })
  return session
}

async function corosTool(userId, name, args) {
  let stale = null
  // At most: a session COROS forgot, then an access token it rejects, then the renewed login.
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const state = await corosLogin(userId, stale)
    let session = sessions.get(userId)
    if (session?.token !== state.accessToken) session = await openSession(state)
    if (!session) {
      stale = state.accessToken
      continue
    }
    sessions.set(userId, session)
    const response = await rpc(session, { id: 2, method: 'tools/call', params: { name, arguments: args } })
    if (response.status === 401 || response.status === 404) {
      sessions.delete(userId)
      if (response.status === 401) stale = state.accessToken
      continue
    }
    if (response.status === 429) throw limitError()
    if (!response.ok) throw unavailable()
    const body = parseRpc(await response.text())
    const text = (body?.result?.content ?? []).map((part) => part.text ?? '').join('\n')
    if (body?.error || body?.result?.isError) {
      if (/daily limit|quota|rate limit|\b429\b/i.test(`${body.error?.message ?? ''} ${text}`)) throw limitError()
      throw unavailable()
    }
    return text
  }
  throw unavailable()
}

/* What a coach may ask */

const DAY = /^\d{4}-\d{2}-\d{2}$/

function checked(value, shape) {
  if (typeof value !== 'string' || !shape.test(value)) throw badRequest()
  return value
}

function corosActivity(params) {
  return { labelId: checked(params.get('labelId'), /^[\w-]{1,64}$/), sportType: Number(checked(params.get('sportType'), /^\d{1,6}$/)) }
}

/** Sync progress without the login. */
function progressOf(state) {
  if (!state) return null
  const { lastSync = null, newestDay = null, oldestDay = null, historyComplete = false } = state
  return { lastSync, newestDay, oldestDay, historyComplete: Boolean(historyComplete), refused: Boolean(state.refused) }
}

/**
 * Answers `GET /api/me/watch<route>` for one athlete: `{ json }`, or `{ file }` with an upstream response to stream.
 * Null for an unknown route.
 */
export async function answerWatch(userId, route, params) {
  if (route === '') {
    const stored = readCredentials(userId)
    return { json: { garmin: progressOf(stored.garmin), coros: progressOf(stored.coros) } }
  }
  if (route === '/garmin/activities') {
    const query = new URLSearchParams({ start: checked(params.get('start') ?? '0', /^\d{1,6}$/), limit: '20' })
    for (const name of ['startDate', 'endDate']) if (params.has(name)) query.set(name, checked(params.get(name), DAY))
    const response = await garminGet(userId, `/activitylist-service/activities/search/activities?${query}`)
    return { json: await response.json().catch(() => Promise.reject(unavailable())) }
  }
  const file = /^\/garmin\/files\/(\d{1,20})$/.exec(route)
  if (file) return { file: await garminGet(userId, `/download-service/files/activity/${file[1]}`) }

  if (route === '/coros/records') {
    const [startDate, endDate] = ['startDate', 'endDate'].map((name) => checked(params.get(name), /^\d{8}$/))
    return { json: { text: await corosTool(userId, 'querySportRecords', { startDate, endDate, limit: 50 }) } }
  }
  if (route === '/coros/detail') return { json: { text: await corosTool(userId, 'getActivityDetail', corosActivity(params)) } }
  if (route === '/coros/file') {
    const [url] = parseFitUrls(await corosTool(userId, 'queryActivityFitFileDownloadUrls', { ...corosActivity(params), limit: 1 }))
    if (!url || !isCorosFileUrl(url)) throw new WatchError(404, 'no_file', 'No file')
    const response = await call(coros, url)
    if (!response.ok) throw unavailable()
    return { file: response }
  }
  return null
}
