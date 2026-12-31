import http from 'node:http'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { gunzipSync } from 'node:zlib'
import { coros, isCorosFileUrl } from './connectors/coros.js'
import { garmin } from './connectors/garmin.js'
import { WatchError, answerWatch } from './connectors/watch.js'
import {
  addShare,
  changePassword,
  createMcpToken,
  ensureBootstrapInvite,
  listMcpTokens,
  listShares,
  loginUser,
  logoutToken,
  mintInvite,
  openAppDb,
  registerUser,
  removeShare,
  revokeMcpToken,
  sharedAthlete,
  userFromAuth,
} from './db/app.js'
import { handleMcpHttp } from './mcp/handler.js'
import { deleteCredential, markRefused, putCredential, readCredentials } from './db/credentials.js'
import { createExercise, deleteExercise, deleteUserExercises, listExercises, updateExercise } from './db/exercises.js'
import {
  deleteActivity,
  deleteAllUserData,
  deleteArchiveActivities,
  exportActivitiesBatch,
  getActivity,
  importArchive,
  listActivities,
  listActivityIds,
  readMeta,
  readProfile,
  upsertActivities,
  writeProfile,
} from './db/user.js'
import { readBody, readJson, sendJson } from './http.js'
import { ensureRoot } from './paths.js'
import { clientIp, failureLimiter } from './rateLimit.js'

const connectors = [garmin, coros]
const byName = new Map(connectors.map((connector) => [connector.name, connector]))
const port = Number(process.env.PORT || 3011)
const allowedOrigin = (process.env.CORS_ORIGIN || '*').trim()

const CORS = {
  'access-control-allow-origin': allowedOrigin,
  'access-control-allow-methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'access-control-allow-headers': 'authorization, content-type, accept, mcp-session-id, mcp-protocol-version, x-upstream-host, x-act-as',
  'access-control-expose-headers': 'mcp-session-id, www-authenticate, content-type',
  'access-control-max-age': '86400',
}

const PASS_REQ = ['authorization', 'content-type', 'accept', 'mcp-session-id', 'mcp-protocol-version']
const PASS_RES = ['content-type', 'mcp-session-id', 'www-authenticate']

function upstreamHost(connector, req) {
  const asked = req.headers['x-upstream-host']
  if (!asked || typeof asked !== 'string') return connector.host
  const allowed = connector.hosts ?? [connector.host]
  return allowed.includes(asked.replace(/\/$/, '')) ? asked.replace(/\/$/, '') : connector.host
}

const MINUTE_MS = 60 * 1000
/** Failed sign-ins and sign-ups from one address. */
const ipFailures = failureLimiter({ max: 20, windowMs: 15 * MINUTE_MS })
/** Failed sign-ins on one username from all addresses. Unknown usernames count too, so a refusal says nothing about them. */
const usernameFailures = failureLimiter({ max: 50, windowMs: 60 * MINUTE_MS })
/** Wrong current passwords when changing it, per account. */
const passwordFailures = failureLimiter({ max: 10, windowMs: 15 * MINUTE_MS })
/** Shares with a username that does not exist, per account. Keeps members from listing who has an account. */
const shareFailures = failureLimiter({ max: 10, windowMs: 60 * MINUTE_MS })

function sendTooMany(res) {
  sendJson(res, 429, { error: 'Too many attempts. Try again later.' }, CORS)
}

function requireUser(req, res) {
  const user = userFromAuth(req.headers.authorization)
  if (!user) {
    sendJson(res, 401, { error: 'Unauthorized' }, CORS)
    return null
  }
  return user
}

async function handleAuth(req, res, url) {
  if (req.method === 'POST' && url.pathname === '/auth/register') {
    const body = await readJson(req)
    const ip = clientIp(req)
    if (ipFailures.refused(ip)) {
      sendTooMany(res)
      return true
    }
    try {
      const user = registerUser(body)
      const session = loginUser({ username: user.username, password: body.password })
      sendJson(res, 201, session, CORS)
    } catch (error) {
      ipFailures.record(ip)
      sendJson(res, error.status || 500, { error: error.message || 'Register failed' }, CORS)
    }
    return true
  }
  if (req.method === 'POST' && url.pathname === '/auth/login') {
    const body = await readJson(req)
    const ip = clientIp(req)
    const name = String(body?.username || '').trim().toLowerCase().slice(0, 64)
    if (ipFailures.refused(ip) || usernameFailures.refused(name)) {
      sendTooMany(res)
      return true
    }
    try {
      sendJson(res, 200, loginUser(body), CORS)
    } catch (error) {
      ipFailures.record(ip)
      usernameFailures.record(name)
      sendJson(res, error.status || 500, { error: error.message || 'Login failed' }, CORS)
    }
    return true
  }
  if (req.method === 'POST' && url.pathname === '/auth/logout') {
    logoutToken(req.headers.authorization)
    sendJson(res, 200, { ok: true }, CORS)
    return true
  }
  if (req.method === 'POST' && url.pathname === '/auth/password') {
    const user = requireUser(req, res)
    if (!user) return true
    const body = await readJson(req)
    if (passwordFailures.refused(user.id)) {
      sendTooMany(res)
      return true
    }
    try {
      sendJson(res, 200, changePassword(user.id, body), CORS)
    } catch (error) {
      if (error.status === 401) passwordFailures.record(user.id)
      sendJson(res, error.status || 500, { error: error.message || 'Password update failed' }, CORS)
    }
    return true
  }
  return false
}

/** Routes a coach may call while acting as an athlete: reads (watch data through the server, never the watch logins), profile write (planner + HR only), and live watch activity pushes. */
function isActingRoute(method, pathname) {
  if (method === 'GET' && ['/api/me', '/api/me/meta', '/api/me/profile', '/api/me/activities', '/api/me/credentials', '/api/me/exercises'].includes(pathname)) return true
  if (method === 'GET' && /^\/api\/me\/activities\/[^/]+$/.test(pathname)) return true
  if (method === 'GET' && (pathname === '/api/me/watch' || pathname.startsWith('/api/me/watch/'))) return true
  if (pathname === '/api/me/exercises' && method === 'POST') return true
  if (/^\/api\/me\/exercises\/[^/]+$/.test(pathname) && (method === 'PUT' || method === 'DELETE')) return true
  return method === 'PUT' && (pathname === '/api/me/profile' || pathname === '/api/me/activities')
}

const HR_KEYS = ['maxHr', 'restHr', 'method', 'zones']

/**
 * Profile written by a coach: the planner data and the heart-rate settings come from the coach, the
 * name stays the athlete's. `settingsAt` moves only when a heart-rate value changed, so the athlete's
 * device takes the coach's HR through the newest-settings merge.
 */
function coachedDoc(athlete, body) {
  const stored = readProfile(athlete.id)
  const current = stored?.settings ?? {}
  const incoming = body.settings ?? {}
  const hrChanged = HR_KEYS.some((key) => JSON.stringify(incoming[key]) !== JSON.stringify(current[key]))
  const settings = { ...current, name: athlete.username, settingsAt: current.settingsAt ?? '' }
  for (const key of HR_KEYS) if (incoming[key] !== undefined) settings[key] = incoming[key]
  if (hrChanged) settings.settingsAt = new Date().toISOString()
  return {
    schema: 1,
    settings,
    plans: body.plans ?? stored?.plans ?? [],
    sessions: body.sessions ?? stored?.sessions ?? [],
    blocks: body.blocks ?? stored?.blocks ?? { custom: [], tags: {} },
    tombstones: body.tombstones ?? stored?.tombstones ?? { plans: {}, sessions: {} },
  }
}

/** Sharing routes always act as the signed-in account itself, never as an athlete. */
async function handleShares(req, res, url, actor) {
  if (url.pathname !== '/api/me/shares' && !url.pathname.startsWith('/api/me/shares/')) return false
  try {
    if (req.method === 'GET' && url.pathname === '/api/me/shares') {
      sendJson(res, 200, listShares(actor.id), CORS)
      return true
    }
    if (req.method === 'POST' && url.pathname === '/api/me/shares') {
      const body = await readJson(req)
      if (shareFailures.refused(actor.id)) {
        sendTooMany(res)
        return true
      }
      try {
        addShare(actor.id, body.username)
      } catch (error) {
        if (error.status === 404) shareFailures.record(actor.id)
        throw error
      }
      sendJson(res, 201, listShares(actor.id), CORS)
      return true
    }
    const match = url.pathname.match(/^\/api\/me\/shares\/(from\/)?([^/]+)$/)
    if (req.method === 'DELETE' && match) {
      const other = decodeURIComponent(match[2])
      // `from/<id>`: the signed-in account leaves an athlete. Otherwise it revokes a grantee.
      if (match[1]) removeShare(other, actor.id)
      else removeShare(actor.id, other)
      sendJson(res, 200, listShares(actor.id), CORS)
      return true
    }
  } catch (error) {
    sendJson(res, error.status || 500, { error: error.message || 'Share failed' }, CORS)
    return true
  }
  sendJson(res, 404, { error: 'Unknown shares route' }, CORS)
  return true
}

/** AI-assistant tokens of the signed-in account. Like sharing, always the account itself, never an athlete it acts as. */
async function handleMcpTokens(req, res, url, actor) {
  if (url.pathname !== '/api/me/mcp-tokens' && !url.pathname.startsWith('/api/me/mcp-tokens/')) return false
  try {
    if (req.method === 'GET' && url.pathname === '/api/me/mcp-tokens') {
      sendJson(res, 200, { items: listMcpTokens(actor.id) }, CORS)
      return true
    }
    if (req.method === 'POST' && url.pathname === '/api/me/mcp-tokens') {
      const body = await readJson(req)
      const created = createMcpToken(actor.id, { label: body.label, days: body.days })
      // The plain token is in this one response only. The list never contains it.
      sendJson(res, 201, { ...created, items: listMcpTokens(actor.id) }, CORS)
      return true
    }
    const match = url.pathname.match(/^\/api\/me\/mcp-tokens\/([^/]+)$/)
    if (req.method === 'DELETE' && match) {
      if (!revokeMcpToken(actor.id, decodeURIComponent(match[1]))) {
        sendJson(res, 404, { error: 'Unknown token' }, CORS)
        return true
      }
      sendJson(res, 200, { items: listMcpTokens(actor.id) }, CORS)
      return true
    }
  } catch (error) {
    sendJson(res, error.status || 500, { error: error.message || 'Token request failed' }, CORS)
    return true
  }
  sendJson(res, 404, { error: 'Unknown mcp-tokens route' }, CORS)
  return true
}

/** Garmin and COROS reads for a coach, made here with the athlete's stored login. */
async function handleWatch(res, url, athlete) {
  try {
    const answer = await answerWatch(athlete.id, url.pathname.slice('/api/me/watch'.length), url.searchParams)
    if (answer?.file) {
      res.writeHead(200, { ...CORS, 'content-type': 'application/octet-stream' })
      await pipeline(answer.file.body ? Readable.fromWeb(answer.file.body) : Readable.from([]), res)
      return
    }
    if (answer) sendJson(res, 200, answer.json, CORS)
    else sendJson(res, 404, { error: 'Unknown watch route' }, CORS)
  } catch (error) {
    if (!(error instanceof WatchError)) throw error
    sendJson(res, error.status, { error: error.message, code: error.code }, CORS)
  }
}

/** The signed-in account's exercise library, or the athlete's when acting as them. */
async function handleExercises(req, res, url, user) {
  if (url.pathname !== '/api/me/exercises' && !url.pathname.startsWith('/api/me/exercises/')) return false
  try {
    if (req.method === 'GET' && url.pathname === '/api/me/exercises') {
      sendJson(res, 200, { items: listExercises(user.id) }, CORS)
      return true
    }
    if (req.method === 'POST' && url.pathname === '/api/me/exercises') {
      const body = await readJson(req)
      sendJson(res, 201, createExercise(user.id, body), CORS)
      return true
    }
    const match = url.pathname.match(/^\/api\/me\/exercises\/([^/]+)$/)
    if (match && req.method === 'PUT') {
      const body = await readJson(req)
      const updated = updateExercise(user.id, decodeURIComponent(match[1]), body)
      if (!updated) {
        sendJson(res, 404, { error: 'Unknown exercise' }, CORS)
        return true
      }
      sendJson(res, 200, updated, CORS)
      return true
    }
    if (match && req.method === 'DELETE') {
      if (!deleteExercise(user.id, decodeURIComponent(match[1]))) {
        sendJson(res, 404, { error: 'Unknown exercise' }, CORS)
        return true
      }
      sendJson(res, 200, { ok: true }, CORS)
      return true
    }
  } catch (error) {
    sendJson(res, error.status || 500, { error: error.message || 'Exercise request failed' }, CORS)
    return true
  }
  sendJson(res, 404, { error: 'Unknown exercises route' }, CORS)
  return true
}

async function handleMe(req, res, url) {
  if (!url.pathname.startsWith('/api/me')) return false
  const actor = requireUser(req, res)
  if (!actor) return true

  if (await handleShares(req, res, url, actor)) return true
  if (await handleMcpTokens(req, res, url, actor)) return true

  // Acting as an athlete (`x-act-as: <athlete id>`): every data route below runs on the athlete's data.
  const askedAthlete = req.headers['x-act-as']
  const owner = askedAthlete ? sharedAthlete(actor.id, String(askedAthlete)) : null
  if (askedAthlete && !owner) {
    sendJson(res, 403, { error: 'Share revoked' }, CORS)
    return true
  }
  if (owner && !isActingRoute(req.method, url.pathname)) {
    sendJson(res, 403, { error: 'Read-only athlete account' }, CORS)
    return true
  }
  const user = owner ?? actor

  if (req.method === 'GET' && url.pathname === '/api/me') {
    sendJson(res, 200, { user: actor, actingAs: owner ?? null }, CORS)
    return true
  }

  if (req.method === 'GET' && url.pathname === '/api/me/meta') {
    sendJson(res, 200, readMeta(user.id), CORS)
    return true
  }

  if (req.method === 'POST' && url.pathname === '/api/me/invites') {
    try {
      sendJson(res, 201, { code: mintInvite() }, CORS)
    } catch (error) {
      sendJson(res, 500, { error: error.message || 'Could not create invite' }, CORS)
    }
    return true
  }

  // Only for a coach: an athlete's own browser still syncs with its own login.
  if (owner && (url.pathname === '/api/me/watch' || url.pathname.startsWith('/api/me/watch/'))) {
    await handleWatch(res, url, owner)
    return true
  }

  if (req.method === 'GET' && url.pathname === '/api/me/credentials') {
    // An athlete's logins never leave the server for a coach. An app from before that finds none and syncs nothing.
    sendJson(res, 200, owner ? { garmin: null, coros: null, updatedAt: '' } : readCredentials(user.id), CORS)
    return true
  }

  const credentialMatch = url.pathname.match(/^\/api\/me\/credentials\/(garmin|coros)$/)
  if (credentialMatch) {
    const provider = credentialMatch[1]
    if (req.method === 'PUT') {
      try {
        const body = await readJson(req)
        sendJson(res, 200, putCredential(user.id, provider, body), CORS)
      } catch (error) {
        sendJson(res, error.status || 500, { error: error.message || 'Could not save credentials' }, CORS)
      }
      return true
    }
    if (req.method === 'DELETE') {
      try {
        sendJson(res, 200, deleteCredential(user.id, provider), CORS)
      } catch (error) {
        sendJson(res, error.status || 500, { error: error.message || 'Could not delete credentials' }, CORS)
      }
      return true
    }
  }

  // The athlete's own browser found out that the service refuses a login. `login` is the one it tried.
  const refusedMatch = url.pathname.match(/^\/api\/me\/credentials\/(garmin|coros)\/refused$/)
  if (refusedMatch && req.method === 'POST') {
    const body = await readJson(req)
    markRefused(user.id, refusedMatch[1], String(body?.login ?? ''))
    sendJson(res, 200, readCredentials(user.id), CORS)
    return true
  }

  if (url.pathname === '/api/me/profile') {
    if (req.method === 'GET') {
      const doc = readProfile(user.id)
      sendJson(res, 200, { doc, meta: readMeta(user.id) }, CORS)
      return true
    }
    if (req.method === 'PUT') {
      const body = await readJson(req)
      if (!body || typeof body !== 'object' || body.schema !== 1) {
        sendJson(res, 400, { error: 'Invalid profile document' }, CORS)
        return true
      }
      sendJson(res, 200, writeProfile(user.id, owner ? coachedDoc(owner, body) : body), CORS)
      return true
    }
  }

  if (req.method === 'GET' && url.pathname === '/api/me/activities') {
    const idsOnly = url.searchParams.get('ids') === '1'
    if (idsOnly) {
      sendJson(res, 200, { items: listActivityIds(user.id) }, CORS)
      return true
    }
    const full = url.searchParams.get('full') === '1'
    const query = {
      from: url.searchParams.get('from') || undefined,
      to: url.searchParams.get('to') || undefined,
      limit: Number(url.searchParams.get('limit') || 50),
      offset: Number(url.searchParams.get('offset') || 0),
      updatedSince: url.searchParams.get('updatedSince') || undefined,
    }
    const items = full ? exportActivitiesBatch(user.id, query) : listActivities(user.id, query)
    sendJson(res, 200, { items, meta: readMeta(user.id) }, CORS)
    return true
  }

  if (req.method === 'PUT' && url.pathname === '/api/me/activities') {
    const body = await readJson(req)
    const raw = Array.isArray(body.activities) ? body.activities : Array.isArray(body) ? body : []
    // While acting as an athlete, only live watch rows and strength sessions logged in the app may be pushed.
    const activities = owner ? raw.filter((item) => item && (item.source === 'garmin' || item.source === 'coros' || item.source === 'manual')) : raw
    sendJson(res, 200, upsertActivities(user.id, activities), CORS)
    return true
  }

  if (req.method === 'DELETE' && url.pathname === '/api/me/activities') {
    if (url.searchParams.get('scope') !== 'archive') {
      sendJson(res, 400, { error: 'Only scope=archive can be deleted in bulk' }, CORS)
      return true
    }
    sendJson(res, 200, { meta: deleteArchiveActivities(user.id) }, CORS)
    return true
  }

  // Everything the account stored (activities, profile, connector logins, exercise library). The login stays.
  if (req.method === 'DELETE' && url.pathname === '/api/me/data') {
    deleteUserExercises(user.id)
    sendJson(res, 200, { meta: deleteAllUserData(user.id) }, CORS)
    return true
  }

  if (await handleExercises(req, res, url, user)) return true

  const one = url.pathname.match(/^\/api\/me\/activities\/([^/]+)$/)
  if (one) {
    const id = decodeURIComponent(one[1])
    if (req.method === 'GET') {
      const include = String(url.searchParams.get('include') || '')
      const activity = getActivity(user.id, id, {
        includeLaps: include.includes('laps'),
        includeStream: include.includes('stream') || include.includes('detail'),
      })
      if (!activity) {
        sendJson(res, 404, { error: 'Not found' }, CORS)
        return true
      }
      sendJson(res, 200, activity, CORS)
      return true
    }
    if (req.method === 'DELETE') {
      sendJson(res, 200, { meta: deleteActivity(user.id, id) }, CORS)
      return true
    }
  }

  if (req.method === 'GET' && url.pathname === '/api/me/activities/' && false) return true

  if (req.method === 'POST' && url.pathname === '/api/me/import/archive') {
    const raw = await readBody(req)
    const encoding = req.headers['content-encoding']
    let text
    try {
      const bytes = encoding === 'gzip' || (raw.length >= 2 && raw[0] === 0x1f && raw[1] === 0x8b) ? gunzipSync(raw) : raw
      text = bytes.toString('utf8')
    } catch {
      sendJson(res, 400, { error: 'Could not read archive' }, CORS)
      return true
    }
    let archive
    try {
      archive = JSON.parse(text)
    } catch {
      sendJson(res, 400, { error: 'Archive is not JSON' }, CORS)
      return true
    }
    sendJson(res, 200, importArchive(user.id, archive), CORS)
    return true
  }

  sendJson(res, 404, { error: 'Unknown /api/me route' }, CORS)
  return true
}

async function handleConnector(req, res, url) {
  const match = url.pathname.match(/^\/connectors\/([^/]+)(\/.*)?$/)
  const connector = match ? byName.get(match[1]) : undefined
  if (!connector) return false

  const body = await readBody(req)

  if (connector.name === 'coros' && req.method === 'POST' && (match[2] || '') === '/_download') {
    try {
      const { url: fileUrl } = JSON.parse(body.toString('utf8') || '{}')
      if (!isCorosFileUrl(fileUrl)) {
        sendJson(res, 400, { error: 'Only https coros.com download URLs are allowed' }, CORS)
        return true
      }
      const upstream = await fetch(fileUrl)
      const bytes = Buffer.from(await upstream.arrayBuffer())
      const contentType = upstream.headers.get('content-type') || 'application/octet-stream'
      console.log(`[coros] _download ${upstream.status} ${contentType} (${bytes.length} bytes)`)
      res.writeHead(upstream.status, {
        ...CORS,
        'content-type': contentType,
      })
      res.end(bytes)
    } catch (error) {
      console.error(`[coros] _download failed:`, error instanceof Error ? error.message : error)
      sendJson(res, 502, { error: 'Download failed' }, CORS)
    }
    return true
  }

  const headers = {}
  for (const name of PASS_REQ) {
    if (req.headers[name]) headers[name] = req.headers[name]
  }

  const target = upstreamHost(connector, req) + (match[2] || '/')
  try {
    const upstream = await fetch(target + url.search, {
      method: req.method,
      headers,
      body: req.method === 'GET' || req.method === 'HEAD' || body.length === 0 ? undefined : body,
      redirect: 'manual',
    })
    let response = upstream
    const location = upstream.headers.get('location')
    if ((upstream.status === 301 || upstream.status === 302 || upstream.status === 307 || upstream.status === 308) && location) {
      if (connector.name === 'coros') {
        console.log(`[coros] ${req.method} ${target} -> ${upstream.status} redirect to ${location.split('?')[0]}`)
      }
      response = await fetch(location, {
        method: req.method,
        headers,
        body: req.method === 'GET' || req.method === 'HEAD' || body.length === 0 ? undefined : body,
      })
    }
    const bytes = Buffer.from(await response.arrayBuffer())
    const out = { ...CORS }
    for (const name of PASS_RES) {
      const value = response.headers.get(name)
      if (value) out[name] = value
    }
    if (!out['content-type']) out['content-type'] = 'application/octet-stream'
    if (connector.name === 'coros') {
      // Never the body: it holds heart rate, start coordinates and sign-in tokens.
      console.log(`[coros] ${req.method} ${target} -> ${response.status} (${out['content-type']}, ${bytes.length} bytes)`)
    }
    res.writeHead(response.status, out)
    res.end(bytes)
  } catch (error) {
    console.error(`[${connector.name}] ${req.method} ${target} failed:`, error instanceof Error ? error.message : error)
    sendJson(res, 502, { error: 'Connector upstream failed' }, CORS)
  }
  return true
}

ensureRoot()
openAppDb()
const invite = ensureBootstrapInvite()

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, CORS)
    res.end()
    return
  }

  const started = Date.now()
  let url
  try {
    url = new URL(req.url ?? '/', 'http://localhost')
  } catch {
    sendJson(res, 400, { error: 'Bad request' }, CORS)
    return
  }
  res.on('finish', () => {
    console.log(`${new Date().toISOString()} ${req.method} ${url.pathname} ${res.statusCode} ${Date.now() - started}ms`)
  })

  if (req.method === 'GET' && url.pathname === '/health') {
    sendJson(res, 200, { ok: true, connectors: connectors.map((connector) => connector.name), invite: invite ? 'bootstrap' : undefined }, CORS)
    return
  }

  try {
    if (url.pathname === '/mcp') {
      await handleMcpHttp(req, res)
      return
    }
    if (await handleAuth(req, res, url)) return
    if (await handleMe(req, res, url)) return
    if (await handleConnector(req, res, url)) return
    sendJson(res, 404, { error: 'Not found' }, CORS)
  } catch (error) {
    // The client left, or part of the answer is already sent: nothing more can be answered.
    if (req.destroyed && !req.complete) return
    if (res.headersSent) {
      res.destroy()
      return
    }
    if (error.status) {
      sendJson(res, error.status, { error: error.message }, CORS)
      return
    }
    console.error(`${new Date().toISOString()} ${req.method} ${url.pathname} 500:`, error instanceof Error ? error.stack || error.message : error)
    sendJson(res, 500, { error: error.message || 'Server error' }, CORS)
  }
})

server.listen(port, '0.0.0.0', () => {
  console.log(`backend listening on ${port} (auth + sqlite + ${connectors.map((c) => c.name).join(', ')})`)
  if (invite) console.log(`bootstrap invite code: ${invite}`)
})
