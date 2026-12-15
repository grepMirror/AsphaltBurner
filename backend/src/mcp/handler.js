/**
 * Streamable HTTP endpoint for the MCP server (`POST /mcp`).
 * Stateless: every request carries its bearer token and gets a fresh server bound to that account.
 * Hardening: bearer check before anything else, per-IP limit on failed tokens, a small body cap, and a cap on tool inputs.
 */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { userFromMcpAuth } from '../db/app.js'
import { registerTools } from './tools.js'

/** Largest request body the endpoint reads. A tool call is a few hundred bytes. */
export const MCP_BODY_LIMIT = 64 * 1024
/** Failed bearer attempts an IP may make in one window before it is refused without a token check. */
const MAX_FAILURES = 30
const FAILURE_WINDOW_MS = 15 * 60 * 1000
const MAX_TRACKED_IPS = 10000
const failures = new Map()

const INSTRUCTIONS = [
  'Access to one athlete\'s training log in AsphaltBurner, plus tools to add a strength exercise and plan a session.',
  'Start with get_athlete_overview: it gives the heart-rate settings, lifetime totals per sport, recent weeks, records and plans.',
  'Then use list_activities (by local day range, optional sport) to find activity ids, and get_activity_detail for laps, splits, strength sets, or the stream on request.',
  'Use get_training_load for load over weeks or months (every sport unless sports is set; swim SWOLF is averaged per pool length), get_records for best run and swim times, get_planner for planned sessions, get_exercises for the strength exercise library, get_exercise_history for past logged sets of one exercise, and get_hr_profile for heart-rate zones.',
  'plan_session adds one planned session, or updates one when sessionId is set. Only strength is accepted for now. delete_session removes one planned session. create_exercise adds one exercise. update_exercise and delete_exercise change or remove one. An exercise description is a short how-to, what the exercise is and how to perform it correctly. A note on a planned exercise is optional advice for that session only. Leave it empty unless there is a reason to give. createdBy is "ai" or "user". "ai" means the MCP created that exercise or session. It is not a person. An athlete whose username is "ai" is still that person. Use the athlete argument to name them. The MCP can update or delete only rows it created (createdBy "ai").',
  'Units: distances in metres, durations in seconds, heart rate in bpm, power in watts, weight in kg, elevation in metres, run pace in seconds per km, swim pace in seconds per 100 m. Swim SWOLF is the watch figure, or the one computed from the lengths.',
  'Dates are local calendar days YYYY-MM-DD in the athlete\'s time zone. Date windows (from, to) include both days.',
  'The optional athlete argument reads, or for the planning and exercise writes, an athlete who shared their training with this account, by username.',
].join(' ')

/** A fresh MCP server for one request, with the tools bound to `actor`. */
export function createMcpServer(actor) {
  const server = new McpServer(
    { name: 'asphaltburner', version: '1.0.0' },
    { instructions: INSTRUCTIONS, maxToolInputElements: 500 },
  )
  registerTools(server, actor)
  return server
}

function clientIp(req) {
  // Caddy appends the address it saw, so the last entry is the client. The socket is the fallback for direct access.
  const forwarded = req.headers['x-forwarded-for']
  if (typeof forwarded === 'string' && forwarded.trim()) return forwarded.split(',').pop().trim()
  return req.socket.remoteAddress || 'unknown'
}

function refused(ip) {
  const entry = failures.get(ip)
  if (!entry) return false
  if (Date.now() - entry.since > FAILURE_WINDOW_MS) {
    failures.delete(ip)
    return false
  }
  return entry.count >= MAX_FAILURES
}

function recordFailure(ip) {
  if (failures.size > MAX_TRACKED_IPS) failures.clear()
  const entry = failures.get(ip)
  if (!entry || Date.now() - entry.since > FAILURE_WINDOW_MS) failures.set(ip, { count: 1, since: Date.now() })
  else entry.count += 1
}

/** Reads the body up to `limit` bytes. A larger body is rejected with status 413 and its bytes are dropped. */
function readBounded(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    let tooLarge = false
    req.on('data', (chunk) => {
      if (tooLarge) return
      size += chunk.length
      if (size > limit) {
        tooLarge = true
        reject(Object.assign(new Error('Request body too large'), { status: 413 }))
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (!tooLarge) resolve(Buffer.concat(chunks))
    })
    req.on('error', reject)
  })
}

function rpcError(res, status, code, message, headers = {}) {
  res.writeHead(status, { 'content-type': 'application/json', ...headers })
  res.end(JSON.stringify({ jsonrpc: '2.0', error: { code, message }, id: null }))
}

/** Handles one `/mcp` request. Auth first, then the MCP transport for the account behind the token. */
export async function handleMcpHttp(req, res) {
  if (req.method !== 'POST') {
    rpcError(res, 405, -32000, 'Method not allowed. Send JSON-RPC requests with POST.', { allow: 'POST' })
    return
  }

  const ip = clientIp(req)
  if (refused(ip)) {
    rpcError(res, 429, -32029, 'Too many failed attempts. Try again later.', { 'retry-after': String(FAILURE_WINDOW_MS / 1000) })
    return
  }

  const actor = userFromMcpAuth(req.headers.authorization)
  if (!actor) {
    recordFailure(ip)
    rpcError(res, 401, -32001, 'Unauthorized', { 'www-authenticate': 'Bearer realm="asphaltburner-mcp"' })
    return
  }

  let raw
  try {
    raw = await readBounded(req, MCP_BODY_LIMIT)
  } catch (error) {
    if (error.status === 413) rpcError(res, 413, -32600, 'Request body too large')
    else rpcError(res, 400, -32600, 'Could not read the request')
    return
  }

  let parsed
  try {
    parsed = JSON.parse(raw.toString('utf8') || 'null')
  } catch {
    rpcError(res, 400, -32700, 'Parse error')
    return
  }
  if (!parsed || typeof parsed !== 'object') {
    rpcError(res, 400, -32600, 'Invalid request')
    return
  }

  const server = createMcpServer(actor)
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
  res.on('close', () => {
    transport.close()
    server.close()
  })
  await server.connect(transport)
  await transport.handleRequest(req, res, parsed)
}
