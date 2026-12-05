import http from 'node:http'
import { gunzipSync } from 'node:zlib'
import { coros } from './connectors/coros.js'
import { garmin } from './connectors/garmin.js'
import { ensureBootstrapInvite, loginUser, logoutToken, mintInvite, openAppDb, registerUser, userFromAuth } from './db/app.js'
import { deleteCredential, putCredential, readCredentials } from './db/credentials.js'
import {
  deleteActivity,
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
import { readBody, sendJson } from './http.js'
import { ensureRoot } from './paths.js'

const connectors = [garmin, coros]
const byName = new Map(connectors.map((connector) => [connector.name, connector]))
const port = Number(process.env.PORT || 3011)
const allowedOrigin = (process.env.CORS_ORIGIN || '*').trim()

const CORS = {
  'access-control-allow-origin': allowedOrigin,
  'access-control-allow-methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'access-control-allow-headers': 'authorization, content-type, accept, mcp-session-id, mcp-protocol-version, x-upstream-host',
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
    const body = JSON.parse((await readBody(req)).toString('utf8') || '{}')
    try {
      const user = registerUser(body)
      const session = loginUser({ username: user.username, password: body.password })
      sendJson(res, 201, session, CORS)
    } catch (error) {
      sendJson(res, error.status || 500, { error: error.message || 'Register failed' }, CORS)
    }
    return true
  }
  if (req.method === 'POST' && url.pathname === '/auth/login') {
    const body = JSON.parse((await readBody(req)).toString('utf8') || '{}')
    try {
      sendJson(res, 200, loginUser(body), CORS)
    } catch (error) {
      sendJson(res, error.status || 500, { error: error.message || 'Login failed' }, CORS)
    }
    return true
  }
  if (req.method === 'POST' && url.pathname === '/auth/logout') {
    logoutToken(req.headers.authorization)
    sendJson(res, 200, { ok: true }, CORS)
    return true
  }
  return false
}

async function handleMe(req, res, url) {
  if (!url.pathname.startsWith('/api/me')) return false
  const user = requireUser(req, res)
  if (!user) return true

  if (req.method === 'GET' && url.pathname === '/api/me') {
    sendJson(res, 200, { user }, CORS)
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

  if (req.method === 'GET' && url.pathname === '/api/me/credentials') {
    sendJson(res, 200, readCredentials(user.id), CORS)
    return true
  }

  const credentialMatch = url.pathname.match(/^\/api\/me\/credentials\/(garmin|coros)$/)
  if (credentialMatch) {
    const provider = credentialMatch[1]
    if (req.method === 'PUT') {
      try {
        const body = JSON.parse((await readBody(req)).toString('utf8') || '{}')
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

  if (url.pathname === '/api/me/profile') {
    if (req.method === 'GET') {
      const doc = readProfile(user.id)
      sendJson(res, 200, { doc, meta: readMeta(user.id) }, CORS)
      return true
    }
    if (req.method === 'PUT') {
      const body = JSON.parse((await readBody(req)).toString('utf8') || '{}')
      if (!body || typeof body !== 'object' || body.schema !== 1) {
        sendJson(res, 400, { error: 'Invalid profile document' }, CORS)
        return true
      }
      sendJson(res, 200, writeProfile(user.id, body), CORS)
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
    const body = JSON.parse((await readBody(req)).toString('utf8') || '{}')
    const activities = Array.isArray(body.activities) ? body.activities : Array.isArray(body) ? body : []
    sendJson(res, 200, upsertActivities(user.id, activities), CORS)
    return true
  }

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
      if (typeof fileUrl !== 'string' || !/^https:\/\/([\w.-]+\.)?coros\.com\//i.test(fileUrl)) {
        sendJson(res, 400, { error: 'Only https coros.com download URLs are allowed' }, CORS)
        return true
      }
      const upstream = await fetch(fileUrl)
      const bytes = Buffer.from(await upstream.arrayBuffer())
      res.writeHead(upstream.status, {
        ...CORS,
        'content-type': upstream.headers.get('content-type') || 'application/octet-stream',
      })
      res.end(bytes)
    } catch {
      sendJson(res, 502, { error: 'Download failed' }, CORS)
    }
    return true
  }

  const headers = {}
  for (const name of PASS_REQ) {
    if (req.headers[name]) headers[name] = req.headers[name]
  }

  try {
    const upstream = await fetch(upstreamHost(connector, req) + (match[2] || '/') + url.search, {
      method: req.method,
      headers,
      body: req.method === 'GET' || req.method === 'HEAD' || body.length === 0 ? undefined : body,
      redirect: 'manual',
    })
    let response = upstream
    const location = upstream.headers.get('location')
    if ((upstream.status === 301 || upstream.status === 302 || upstream.status === 307 || upstream.status === 308) && location) {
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
    res.writeHead(response.status, out)
    res.end(bytes)
  } catch {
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

  const url = new URL(req.url ?? '/', 'http://localhost')
  if (req.method === 'GET' && url.pathname === '/health') {
    sendJson(res, 200, { ok: true, connectors: connectors.map((connector) => connector.name), invite: invite ? 'bootstrap' : undefined }, CORS)
    return
  }

  try {
    if (await handleAuth(req, res, url)) return
    if (await handleMe(req, res, url)) return
    if (await handleConnector(req, res, url)) return
    sendJson(res, 404, { error: 'Not found' }, CORS)
  } catch (error) {
    sendJson(res, 500, { error: error.message || 'Server error' }, CORS)
  }
})

server.listen(port, '0.0.0.0', () => {
  console.log(`backend listening on ${port} (auth + sqlite + ${connectors.map((c) => c.name).join(', ')})`)
  if (invite) console.log(`bootstrap invite code: ${invite}`)
})
