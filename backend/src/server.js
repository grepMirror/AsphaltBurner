import http from 'node:http'
import { coros } from './connectors/coros.js'
import { garmin } from './connectors/garmin.js'

// ponytail: one host proxy per connector, registered below.
// A new connector is a file in connectors/ plus one line in this list.
// MCP, or a store for sessions, is a new route module when it exists. Nothing here persists.

const connectors = [garmin, coros]
const byName = new Map(connectors.map((connector) => [connector.name, connector]))
const port = Number(process.env.PORT || 3011)

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-allow-headers': 'authorization, content-type, accept, mcp-session-id, mcp-protocol-version, x-upstream-host',
  'access-control-expose-headers': 'mcp-session-id, www-authenticate, content-type',
  'access-control-max-age': '86400',
}

const PASS_REQ = ['authorization', 'content-type', 'accept', 'mcp-session-id', 'mcp-protocol-version']
const PASS_RES = ['content-type', 'mcp-session-id', 'www-authenticate']

function send(res, status, body, type = 'application/json') {
  res.writeHead(status, { ...CORS, 'content-type': type })
  res.end(body)
}

function upstreamHost(connector, req) {
  const asked = req.headers['x-upstream-host']
  if (!asked || typeof asked !== 'string') return connector.host
  const allowed = connector.hosts ?? [connector.host]
  return allowed.includes(asked.replace(/\/$/, '')) ? asked.replace(/\/$/, '') : connector.host
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, CORS)
    res.end()
    return
  }

  const url = new URL(req.url ?? '/', 'http://localhost')
  if (req.method === 'GET' && url.pathname === '/health') {
    send(res, 200, JSON.stringify({ ok: true, connectors: connectors.map((connector) => connector.name) }))
    return
  }

  const match = url.pathname.match(/^\/connectors\/([^/]+)(\/.*)?$/)
  const connector = match ? byName.get(match[1]) : undefined
  if (!connector) {
    send(res, 404, JSON.stringify({ error: 'Unknown connector' }))
    return
  }

  const chunks = []
  for await (const chunk of req) chunks.push(chunk)
  const body = Buffer.concat(chunks)

  // Optional: pull a FIT (or other) file from a COROS CDN URL the MCP returned.
  if (connector.name === 'coros' && req.method === 'POST' && (match[2] || '') === '/_download') {
    try {
      const { url: fileUrl } = JSON.parse(body.toString('utf8') || '{}')
      if (typeof fileUrl !== 'string' || !/^https:\/\/([\w.-]+\.)?coros\.com\//i.test(fileUrl)) {
        send(res, 400, JSON.stringify({ error: 'Only https coros.com download URLs are allowed' }))
        return
      }
      const upstream = await fetch(fileUrl)
      const bytes = Buffer.from(await upstream.arrayBuffer())
      res.writeHead(upstream.status, {
        ...CORS,
        'content-type': upstream.headers.get('content-type') || 'application/octet-stream',
      })
      res.end(bytes)
    } catch {
      send(res, 502, JSON.stringify({ error: 'Download failed' }))
    }
    return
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
    // Follow one hop if COROS redirects the apex MCP host to a region.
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
    send(res, 502, JSON.stringify({ error: 'Connector upstream failed' }))
  }
})

server.listen(port, '0.0.0.0', () => {
  console.log(`backend listening on ${port} (${connectors.map((connector) => connector.name).join(', ')})`)
})
