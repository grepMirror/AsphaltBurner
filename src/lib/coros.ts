import type { Activity, CorosState } from '../types'
import { parseFitUrls, unwrapMcpText } from '../../backend/shared/corosText.js'
import { t } from './i18n'
import { backendOnline } from './backend'
import { RelaySignedOut, relayFetch } from './relay'
import * as api from './server/api'
import { parseFit, sportFromType } from './strava'

const SCOPES = 'openid mcp.tools offline_access'
const OAUTH_PATH = '/oauth/coros'
const PKCE_KEY = 'asphaltburner.coros.pkce'
const FIT_DAY_CAP = 50
const PAUSE_MS = 400
const WINDOW_DAYS = 14

/** What a stop means for the rest of the sync. `stop`: nothing else would work now either. */
type CorosStopKind = 'one' | 'stop' | 'expired' | 'refused'

export class CorosStop extends Error {
  kind: CorosStopKind

  constructor(message: string, kind: CorosStopKind = 'one') {
    super(message)
    this.name = 'CorosStop'
    this.kind = kind
  }

  /** COROS refuses the login itself: only connecting again helps. */
  get refused(): boolean {
    return this.kind === 'refused'
  }
}

export type CorosSyncHooks = {
  zipDays: Set<string>
  known: Set<string>
  add: (activities: Activity[]) => Promise<void>
  saveState: (state: CorosState) => Promise<void>
  /** Saves a renewed login on the account at once: COROS may have ended the previous one. */
  saveLogin: (state: CorosState) => Promise<void>
}

type PkcePending = {
  verifier: string
  state: string
  clientId: string
  host: string
  redirectUri: string
  tokenEndpoint: string
}

type AsMeta = {
  authorization_endpoint: string
  token_endpoint: string
  registration_endpoint: string
}

type RecordHit = {
  labelId: string
  sportType: number
  day: string
  startIso?: string
  name: string
  movingSec: number
  elapsedSec?: number
  distanceM: number
  elevationM?: number
  avgHr: number | null
}

/** Common COROS sportType codes → Garmin-ish type names. */
const COROS_TYPE: Record<number, string> = {
  100: 'Run',
  101: 'Run',
  102: 'TrailRun',
  103: 'Run',
  104: 'Hike',
  105: 'Walk',
  200: 'Ride',
  201: 'VirtualRide',
  202: 'MountainBikeRide',
  300: 'Swim',
  301: 'Swim',
  8: 'Swim',
  9: 'Swim',
  9807: 'TrailRun',
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const maxDay = (current: string | null, day: string) => (current === null || day > current ? day : current)
const minDay = (current: string | null, day: string) => (current === null || day < current ? day : current)

function ymd(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}${m}${d}`
}

function dayDash(compact: string): string {
  return `${compact.slice(0, 4)}-${compact.slice(4, 6)}-${compact.slice(6, 8)}`
}

function addDays(compact: string, delta: number): string {
  const date = new Date(`${dayDash(compact)}T12:00:00`)
  date.setDate(date.getDate() + delta)
  return ymd(date)
}

function redirectUri(): string {
  const base = (import.meta.env.BASE_URL || '/').replace(/\/$/, '')
  return `${window.location.origin}${base}${OAUTH_PATH}`
}

function randomUrlPart(bytes = 32): string {
  const buf = new Uint8Array(bytes)
  crypto.getRandomValues(buf)
  return btoa(String.fromCharCode(...buf)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

async function sha256Base64Url(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return btoa(String.fromCharCode(...new Uint8Array(digest)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '')
}

async function corosFetch(path: string, init: RequestInit): Promise<Response> {
  try {
    return await relayFetch(`/coros${path}`, init)
  } catch (cause) {
    if (cause instanceof RelaySignedOut) throw new CorosStop(t('You are not signed in.'), 'stop')
    if (!(await backendOnline())) {
      throw new CorosStop(t('Connector backend is not running. Start it with docker compose up backend. Zip import still works.'))
    }
    throw new CorosStop(t('Could not reach COROS. Sync stopped; try Sync again.'))
  }
}

function proxyFetch(host: string, path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers)
  headers.set('x-upstream-host', host)
  return corosFetch(path, { ...init, headers })
}

function parseWwwAuthenticate(header: string | null): string | null {
  if (!header) return null
  const match = /resource_metadata="([^"]+)"/i.exec(header)
  return match?.[1] ?? null
}

function hostOf(url: string): string {
  return new URL(url).origin
}

function pathOf(url: string): string {
  const parsed = new URL(url)
  return parsed.pathname + parsed.search
}

/** Resolve the regional COROS MCP host (EU / US / CN) via the 401 challenge. */
async function discoverHost(): Promise<string> {
  const probe = await proxyFetch('https://mcp.coros.com', '/mcp', {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'asphaltburner', version: '1.0' } },
    }),
  })
  if (probe.ok) return 'https://mcp.coros.com'
  const metaUrl = parseWwwAuthenticate(probe.headers.get('www-authenticate'))
  if (!metaUrl) {
    // Region cookie may already be sticky; try EU as a common default.
    return 'https://mcpeu.coros.com'
  }
  const metaHost = hostOf(metaUrl)
  const meta = await proxyFetch(metaHost, pathOf(metaUrl))
  if (!meta.ok) return metaHost
  const body = (await meta.json()) as { resource?: string; authorization_servers?: string[] }
  if (body.resource) return hostOf(body.resource)
  if (body.authorization_servers?.[0]) return hostOf(body.authorization_servers[0])
  return metaHost
}

async function authorizationServer(host: string): Promise<AsMeta> {
  const response = await proxyFetch(host, '/.well-known/oauth-authorization-server')
  if (!response.ok) throw new CorosStop(`COROS auth discovery failed (${response.status}).`)
  const body = (await response.json()) as AsMeta
  if (!body.authorization_endpoint || !body.token_endpoint || !body.registration_endpoint) {
    throw new CorosStop('COROS auth metadata is incomplete.')
  }
  return body
}

async function registerClient(host: string, registrationEndpoint: string): Promise<string> {
  const response = await proxyFetch(host, pathOf(registrationEndpoint), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      client_name: 'AsphaltBurner',
      redirect_uris: [redirectUri()],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
      scope: SCOPES,
    }),
  })
  if (!response.ok) throw new CorosStop(`COROS client registration failed (${response.status}).`)
  const body = (await response.json()) as { client_id?: string }
  if (!body.client_id) throw new CorosStop('COROS sent no client_id.')
  return body.client_id
}

/** Opens the COROS authorize page. Call from a user click. */
export async function beginCorosConnect(): Promise<void> {
  const host = await discoverHost()
  const as = await authorizationServer(host)
  const clientId = await registerClient(host, as.registration_endpoint)
  const verifier = randomUrlPart(32)
  const challenge = await sha256Base64Url(verifier)
  const state = randomUrlPart(16)
  const pending: PkcePending = {
    verifier,
    state,
    clientId,
    host,
    redirectUri: redirectUri(),
    tokenEndpoint: as.token_endpoint,
  }
  sessionStorage.setItem(PKCE_KEY, JSON.stringify(pending))
  const url = new URL(as.authorization_endpoint)
  url.searchParams.set('response_type', 'code')
  url.searchParams.set('client_id', clientId)
  url.searchParams.set('redirect_uri', pending.redirectUri)
  url.searchParams.set('scope', SCOPES)
  url.searchParams.set('state', state)
  url.searchParams.set('code_challenge', challenge)
  url.searchParams.set('code_challenge_method', 'S256')
  window.location.assign(url.toString())
}

async function exchangeToken(
  host: string,
  tokenEndpoint: string,
  body: Record<string, string>,
): Promise<{ accessToken: string; refreshToken: string; expiresAt: number }> {
  const response = await proxyFetch(host, pathOf(tokenEndpoint), {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(body).toString(),
  })
  const json = (await response.json().catch(() => ({}))) as {
    access_token?: string
    refresh_token?: string
    expires_in?: number
    error?: string
  }
  if (!response.ok) {
    const refused = response.status === 401 || response.status === 403 || ['invalid_grant', 'invalid_client', 'unauthorized_client'].includes(json.error ?? '')
    if (refused) throw new CorosStop('COROS session expired. Connect again.', 'refused')
    throw new CorosStop(`COROS token exchange failed (${response.status}).`, 'stop')
  }
  if (!json.access_token) throw new CorosStop('COROS sent no access token.', 'stop')
  return {
    accessToken: json.access_token,
    refreshToken: json.refresh_token ?? '',
    expiresAt: Date.now() + Math.max(60, json.expires_in ?? 30 * 24 * 3600) * 1000,
  }
}

/** Finishes OAuth after `/oauth/coros?code=&state=`. */
export async function finishCorosConnect(params: URLSearchParams): Promise<CorosState> {
  const raw = sessionStorage.getItem(PKCE_KEY)
  sessionStorage.removeItem(PKCE_KEY)
  if (!raw) throw new CorosStop('COROS login expired. Click Connect again.')
  const pending = JSON.parse(raw) as PkcePending
  if (params.get('error')) throw new CorosStop(`COROS denied access (${params.get('error')}).`)
  if (params.get('state') !== pending.state) throw new CorosStop('COROS login state mismatch. Try again.')
  const code = params.get('code')
  if (!code) throw new CorosStop('COROS sent no authorization code.')
  const tokens = await exchangeToken(pending.host, pending.tokenEndpoint, {
    grant_type: 'authorization_code',
    code,
    redirect_uri: pending.redirectUri,
    client_id: pending.clientId,
    code_verifier: pending.verifier,
  })
  return {
    clientId: pending.clientId,
    accessToken: tokens.accessToken,
    refreshToken: tokens.refreshToken,
    tokenExpiresAt: tokens.expiresAt,
    host: pending.host,
    lastSync: null,
    newestDay: null,
    oldestDay: null,
    historyComplete: false,
  }
}

async function refreshAccess(state: CorosState): Promise<CorosState> {
  if (!state.refreshToken) throw new CorosStop('COROS session expired. Connect again.', 'refused')
  const as = await authorizationServer(state.host)
  const tokens = await exchangeToken(state.host, as.token_endpoint, {
    grant_type: 'refresh_token',
    refresh_token: state.refreshToken,
    client_id: state.clientId,
  })
  return {
    ...state,
    accessToken: tokens.accessToken,
    refreshToken: tokens.refreshToken || state.refreshToken,
    tokenExpiresAt: tokens.expiresAt,
    refused: false,
  }
}

function parseSseOrJson(text: string): unknown {
  const trimmed = text.trim()
  if (trimmed.startsWith('data:')) {
    const lines = trimmed.split(/\r?\n/).filter((line) => line.startsWith('data:')).map((line) => line.slice(5).trim())
    const last = lines[lines.length - 1]
    return last ? JSON.parse(last) : null
  }
  return JSON.parse(trimmed)
}

type McpSession = { host: string; token: string; sessionId: string | null; protocol: string }

async function mcpInit(host: string, token: string): Promise<McpSession> {
  const response = await proxyFetch(host, '/mcp', {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2025-03-26',
        capabilities: {},
        clientInfo: { name: 'asphaltburner', version: '1.0' },
      },
    }),
  })
  if (response.status === 401) throw new CorosStop('COROS session expired. Sync again to refresh it.', 'expired')
  if (!response.ok) throw new CorosStop(`COROS MCP initialize failed (${response.status}).`)
  const bodyText = await response.text()
  const body = parseSseOrJson(bodyText) as { result?: { protocolVersion?: string }; error?: { message?: string } }
  if (body?.error) throw new CorosStop(body.error.message || 'COROS MCP initialize error.')
  const protocol = body?.result?.protocolVersion || '2025-03-26'
  const sessionId = response.headers.get('mcp-session-id')
  const headers: Record<string, string> = {
    authorization: `Bearer ${token}`,
    'content-type': 'application/json',
    accept: 'application/json, text/event-stream',
    'mcp-protocol-version': protocol,
  }
  if (sessionId) headers['mcp-session-id'] = sessionId
  await proxyFetch(host, '/mcp', {
    method: 'POST',
    headers,
    body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
  })
  return { host, token, sessionId, protocol }
}

async function mcpCall(session: McpSession, id: number, name: string, args: Record<string, unknown>): Promise<string> {
  const headers: Record<string, string> = {
    authorization: `Bearer ${session.token}`,
    'content-type': 'application/json',
    accept: 'application/json, text/event-stream',
    'mcp-protocol-version': session.protocol,
  }
  if (session.sessionId) headers['mcp-session-id'] = session.sessionId
  const response = await proxyFetch(session.host, '/mcp', {
    method: 'POST',
    headers,
    body: JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } }),
  })
  if (response.status === 401) throw new CorosStop('COROS session expired. Sync again to refresh it.', 'expired')
  if (!response.ok) throw new CorosStop(`COROS tool ${name} failed (${response.status}).`)
  const raw = parseSseOrJson(await response.text()) as {
    result?: { content?: { type?: string; text?: string }[]; isError?: boolean }
    error?: { message?: string }
  }
  if (raw?.error) throw new CorosStop(raw.error.message || `COROS tool ${name} error.`)
  if (raw?.result?.isError) throw new CorosStop(raw.result.content?.map((c) => c.text).join('\n') || `COROS tool ${name} error.`)
  return (raw?.result?.content ?? []).map((part) => part.text ?? '').join('\n')
}

function parseDuration(text: string): number {
  const hms = /(\d+):(\d{2}):(\d{2})/.exec(text)
  if (hms) return Number(hms[1]) * 3600 + Number(hms[2]) * 60 + Number(hms[3])
  const dur = /Duration:\s*(\d+):(\d{2})\b/i.exec(text)
  if (dur) return Number(dur[1]) * 60 + Number(dur[2])
  return 0
}

export function parseRecords(rawText: string): RecordHit[] {
  const text = unwrapMcpText(rawText)
  const hits: RecordHit[] = []
  // Prefer embedded JSON if the server returns it.
  const jsonMatch = /\[[\s\S]*\]/.exec(text)
  if (jsonMatch) {
    try {
      const rows = JSON.parse(jsonMatch[0]) as Record<string, unknown>[]
      for (const row of rows) {
        const labelId = String(row.labelId ?? row.label_id ?? row.id ?? '')
        const sportType = Number(row.sportType ?? row.sport_type ?? row.sportTypeCode ?? 0)
        const dayRaw = String(row.date ?? row.startDate ?? row.start_date ?? '')
        const day = dayRaw.includes('-') ? dayRaw.slice(0, 10) : dayRaw.length === 8 ? dayDash(dayRaw) : ''
        if (!labelId || !sportType || !/^\d{4}-\d{2}-\d{2}$/.test(day)) continue
        const hr = Number(row.avgHr ?? row.avg_hr ?? 0)
        hits.push({
          labelId,
          sportType,
          day,
          name: String(row.name ?? row.title ?? `Sport(${sportType})`),
          movingSec: Number(row.durationSec ?? row.moving_time ?? 0) || parseDuration(String(row.duration ?? '')),
          distanceM: Number(row.distanceM ?? row.distance_m ?? 0) || Number(row.distanceKm ?? row.distance_km ?? 0) * 1000,
          avgHr: hr > 0 ? hr : null,
        })
      }
      if (hits.length) return hits
    } catch {
      /* fall through to text parse */
    }
  }

  const blocks = text.split(/\n(?=\d+\.\s)/)
  for (const block of blocks) {
    if (!/^\d+\.\s/.test(block)) continue
    const sport = /SportType:\s*(\d+)/i.exec(block) ?? /Sport\((\d+)\)/.exec(block)
    const day = /(\d{4}-\d{2}-\d{2})/.exec(block) ?? /(\d{8})/.exec(block)
    const label = /labelId[:\s]+([A-Za-z0-9_-]+)/i.exec(block) ?? /\bid[:\s]+([A-Za-z0-9_-]{6,})/i.exec(block)
    if (!sport || !day) continue
    const sportType = Number(sport[1])
    const dayStr = day[1].includes('-') ? day[1] : dayDash(day[1])
    const labelId = label?.[1] ?? `${dayStr}-${sportType}-${hits.length}`
    const distance = /Distance:\s*([\d.]+)\s*km/i.exec(block)
    const location = /Location:\s*(.+)/i.exec(block)?.[1]?.trim()
    const title = /^\d+\.\s*(.+?)\s*[—–-]\s*\d{4}-\d{2}-\d{2}/.exec(block)?.[1]?.trim()
    const startTs = /startTimestamp=(\d{9,13})/i.exec(block)
    const endTs = /endTimestamp=(\d{9,13})/i.exec(block)
    const avgHrMatch = /Avg HR:\s*(\d+)\s*bpm/i.exec(block)
    const elevMatch = /Elevation(?:\s+Gain)?:\s*([\d.]+)\s*m/i.exec(block)
    const toSec = (n: number) => (n > 1e12 ? Math.round(n / 1000) : n)
    const startSec = startTs ? toSec(Number(startTs[1])) : 0
    const endSec = endTs ? toSec(Number(endTs[1])) : 0
    const startIso = startSec > 0 ? new Date(startSec * 1000).toISOString() : undefined
    const movingSec = parseDuration(block)
    const elapsedSec = startSec > 0 && endSec > startSec ? Math.max(movingSec, endSec - startSec) : undefined
    hits.push({
      labelId,
      sportType,
      day: dayStr,
      startIso,
      name: location || title || `Sport(${sportType})`,
      movingSec,
      elapsedSec,
      distanceM: distance ? Number(distance[1]) * 1000 : 0,
      elevationM: elevMatch ? Number(elevMatch[1]) : undefined,
      avgHr: avgHrMatch ? Number(avgHrMatch[1]) : null,
    })
  }
  return hits
}

export type CorosDetailSummary = {
  movingSec: number | null
  elapsedSec: number | null
  distanceM: number | null
  elevationM: number | null
  avgHr: number | null
}

/** Parses COROS MCP `getActivityDetail` text output as a fallback/enrichment when FIT lacks summary fields. */
export function parseActivityDetail(rawText: string): CorosDetailSummary {
  const text = unwrapMcpText(rawText)
  const durationLine = (label: string): number | null => {
    const match = new RegExp(`${label}:\\s*(?:(\\d+):)?(\\d{1,2}):(\\d{2})\\b`, 'i').exec(text)
    if (!match) return null
    const h = match[1] ? Number(match[1]) : 0
    return h * 3600 + Number(match[2]) * 60 + Number(match[3])
  }
  const distMatch = /Distance:\s*([\d.]+)\s*km/i.exec(text)
  const hrMatch = /Average Heart Rate:\s*(\d+)\s*bpm/i.exec(text)
  const elevMatch = /Elevation Gain(?:\s*\/\s*Loss)?:\s*([\d.]+)\s*m/i.exec(text)
  return {
    movingSec: durationLine('Workout Time'),
    elapsedSec: durationLine('Total Time'),
    distanceM: distMatch ? Number(distMatch[1]) * 1000 : null,
    elevationM: elevMatch ? Number(elevMatch[1]) : null,
    avgHr: hrMatch ? Number(hrMatch[1]) : null,
  }
}

async function downloadFit(url: string): Promise<ArrayBuffer> {
  const response = await corosFetch('/_download', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ url }),
  })
  if (!response.ok) throw new CorosStop(`COROS FIT download failed (${response.status}).`)
  return response.arrayBuffer()
}

/** Where the workouts come from: COROS with the athlete's own login, or the server for a coach. */
type CorosSource = {
  records: (startDate: string, endDate: string) => Promise<string>
  detail: (hit: RecordHit) => Promise<string>
  /** Null when COROS has no file for it. */
  fit: (hit: RecordHit) => Promise<ArrayBuffer | null>
}

function directSource(session: McpSession): CorosSource {
  return {
    records: (startDate, endDate) => mcpCall(session, 10, 'querySportRecords', { startDate, endDate, limit: 50 }),
    detail: ({ labelId, sportType }) => mcpCall(session, 21, 'getActivityDetail', { labelId, sportType }),
    fit: async ({ labelId, sportType }) => {
      const [url] = parseFitUrls(await mcpCall(session, 20, 'queryActivityFitFileDownloadUrls', { labelId, sportType, limit: 1 }))
      return url ? downloadFit(url) : null
    },
  }
}

async function watchCoros(path: string, params: Record<string, string>): Promise<Response> {
  try {
    return await api.watch(`/coros/${path}?${new URLSearchParams(params)}`)
  } catch (cause) {
    const code = cause instanceof api.WatchStop ? cause.code : 'unavailable'
    if (code === 'login_refused') throw new CorosStop(t('{service} no longer accepts this login. The athlete must reconnect it.', { service: 'COROS' }), 'refused')
    if (code === 'limit') throw new CorosStop(t('COROS limit reached. What was saved is kept; sync again later.'), 'stop')
    if (code === 'unavailable') throw new CorosStop(t('Could not reach COROS. Sync stopped; try Sync again.'))
    throw new CorosStop((cause as Error).message, code === 'no_file' ? 'one' : 'stop')
  }
}

const serverSource: CorosSource = {
  records: async (startDate, endDate) => (await (await watchCoros('records', { startDate, endDate })).json()).text,
  detail: async ({ labelId, sportType }) => (await (await watchCoros('detail', { labelId, sportType: String(sportType) })).json()).text,
  fit: async ({ labelId, sportType }) => (await watchCoros('file', { labelId, sportType: String(sportType) })).arrayBuffer(),
}

/** Renews the login when COROS needs it. `state` is the login to go on with. */
async function openSource(start: CorosState, saveLogin: CorosSyncHooks['saveLogin']): Promise<{ state: CorosState; source: CorosSource }> {
  if (start.viaServer) return { state: { ...start }, source: serverSource }
  const renew = async () => {
    const renewed = await refreshAccess(start)
    await saveLogin(renewed)
    return renewed
  }
  const fresh = Date.now() < start.tokenExpiresAt - 60_000
  const state = fresh ? { ...start } : await renew()
  try {
    return { state, source: directSource(await mcpInit(state.host, state.accessToken)) }
  } catch (cause) {
    if (!fresh || !(cause instanceof CorosStop) || cause.kind !== 'expired') throw cause
    const renewed = await renew()
    return { state: renewed, source: directSource(await mcpInit(renewed.host, renewed.accessToken)) }
  }
}

function isFatalCorosError(error: unknown): boolean {
  if (!(error instanceof CorosStop)) return false
  return error.kind !== 'one' || /daily limit|quota|rate limit|\b429\b|\b401\b/i.test(error.message)
}

async function fetchActivityDetail(source: CorosSource, hit: RecordHit): Promise<CorosDetailSummary | null> {
  try {
    return parseActivityDetail(await source.detail(hit))
  } catch (error) {
    if (isFatalCorosError(error)) throw error
    return null
  }
}

async function recordToActivity(source: CorosSource, hit: RecordHit): Promise<Activity> {
  const type = COROS_TYPE[hit.sportType] ?? `Sport${hit.sportType}`
  const base: Activity = {
    id: `coros:${hit.labelId}`,
    name: hit.name,
    type,
    sport: sportFromType(type),
    date: hit.startIso ?? `${hit.day}T12:00:00.000Z`,
    movingSec: hit.movingSec,
    elapsedSec: hit.elapsedSec ?? hit.movingSec,
    distanceM: hit.distanceM,
    elevationM: hit.elevationM ?? 0,
    avgHr: hit.avgHr,
    track: [],
    stream: [],
    source: 'coros',
  }
  let file: ArrayBuffer | null = null
  try {
    file = await source.fit(hit)
  } catch (error) {
    // Never swallow quota or auth failures: stop sync so incomplete skeletons are not saved as final.
    if (isFatalCorosError(error)) throw error
  }

  if (file) {
    try {
      const parsed = await parseFit(file)
      const summary = parsed.summary
      const streamEndT = parsed.stream.length ? Math.round(parsed.stream[parsed.stream.length - 1]?.t ?? 0) : 0
      const streamEndD = parsed.stream.length ? (parsed.stream[parsed.stream.length - 1]?.d ?? 0) : 0
      const movingSec = summary?.movingSec ? Math.round(summary.movingSec) : hit.movingSec
      const elapsedSec = summary?.elapsedSec
        ? Math.round(summary.elapsedSec)
        : Math.max(movingSec, streamEndT || (hit.elapsedSec ?? movingSec))
      let elevationM = summary?.elevationM ?? hit.elevationM ?? null
      if (elevationM === null) {
        const detail = await fetchActivityDetail(source, hit)
        elevationM = detail?.elevationM ?? 0
      }
      return {
        ...base,
        track: parsed.track,
        stream: parsed.stream,
        ...parsed.detail,
        movingSec,
        elapsedSec,
        distanceM: summary?.distanceM ?? (streamEndD || hit.distanceM),
        elevationM,
        avgHr: hit.avgHr ?? (summary?.avgHr ? Math.round(summary.avgHr) : null),
      }
    } catch (error) {
      if (isFatalCorosError(error)) throw error
    }
  }

  const detail = await fetchActivityDetail(source, hit)
  if (!detail) return base
  return {
    ...base,
    movingSec: detail.movingSec ?? base.movingSec,
    elapsedSec: detail.elapsedSec ?? base.elapsedSec,
    distanceM: detail.distanceM ?? base.distanceM,
    elevationM: detail.elevationM ?? base.elevationM,
    avgHr: detail.avgHr ?? base.avgHr,
  }
}

/**
 * Re-downloads one COROS activity and replaces the local copy.
 * Looks up the sport record around the activity day, then rebuilds from FIT / detail.
 * Null when COROS has no matching record.
 */
export async function refreshCorosActivity(state: CorosState, activity: Activity, saveLogin: CorosSyncHooks['saveLogin']): Promise<Activity | null> {
  const labelId = activity.id.startsWith('coros:') ? activity.id.slice('coros:'.length) : null
  if (!labelId) return null
  const day = activity.date.slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null
  const { source } = await openSource(state, saveLogin)
  const center = ymd(new Date(`${day}T12:00:00`))
  const startCompact = addDays(center, -3)
  const endCompact = addDays(center, 3)
  const text = await source.records(startCompact, endCompact)
  const hit = parseRecords(text).find((row) => row.labelId === labelId)
  if (!hit) return null
  return recordToActivity(source, hit)
}

/**
 * Pulls COROS activities through official MCP tools.
 * Walks newest windows first; stops cleanly on FIT quota / auth errors.
 */
export async function syncCoros(start: CorosState, hooks: CorosSyncHooks): Promise<void> {
  const { state, source } = await openSource(start, hooks.saveLogin)
  let pending: Activity[] = []
  let fitUsed = 0
  const flush = async () => {
    if (pending.length === 0) return
    const batch = pending
    pending = []
    await hooks.add(batch)
  }

  try {
    const today = ymd(new Date())

    const visitWindow = async (startCompact: string, endCompact: string) => {
      const text = await source.records(startCompact, endCompact)
      const records = parseRecords(text)
      for (const hit of records) {
        state.newestDay = maxDay(state.newestDay, hit.day)
        state.oldestDay = minDay(state.oldestDay, hit.day)
        const id = `coros:${hit.labelId}`
        if (hooks.zipDays.has(hit.day) || hooks.known.has(id)) continue
        if (fitUsed >= FIT_DAY_CAP) throw new CorosStop('COROS FIT daily limit (50) reached. Sync again tomorrow; what was saved is kept.', 'stop')
        pending.push(await recordToActivity(source, hit))
        fitUsed += 1
        hooks.known.add(id)
        if (pending.length >= 10) await flush()
        await pause(PAUSE_MS)
      }
    }

    // Zip already covers a range: seed so we only probe newer gaps, then older history.
    if (state.newestDay === null && hooks.zipDays.size > 0) {
      const days = [...hooks.zipDays].sort()
      state.oldestDay = days[0] ?? null
      state.newestDay = days[days.length - 1] ?? null
      await hooks.saveState({ ...state })
    }

    // Front / first pass: walk recent windows back from today until we catch up to `newestDay` (capped at 24 windows).
    const firstSync = state.newestDay === null
    const catchUpTo = state.newestDay ? state.newestDay.replace(/-/g, '') : null
    let cursorEnd = today
    for (let i = 0; i < 24; i++) {
      const cursorStart = addDays(cursorEnd, -(WINDOW_DAYS - 1))
      await visitWindow(cursorStart, cursorEnd)
      cursorEnd = addDays(cursorStart, -1)
      await pause(PAUSE_MS)
      if (!firstSync && catchUpTo && i >= 1 && cursorEnd < catchUpTo) break
    }
    state.lastSync = new Date().toISOString()
    await hooks.saveState({ ...state })

    if (firstSync && state.oldestDay) {
      // Continue older history in the same sync until empty windows or user stops later.
      for (let i = 0; i < 12; i++) {
        const before = state.oldestDay
        if (!before) break
        const endCompact = ymd(new Date(`${before}T12:00:00`))
        const startCompact = addDays(endCompact, -(WINDOW_DAYS - 1))
        const knownBefore = hooks.known.size
        await visitWindow(startCompact, addDays(endCompact, -1))
        if (hooks.known.size === knownBefore) {
          state.historyComplete = true
          break
        }
      }
    } else if (!state.historyComplete && state.oldestDay) {
      const endCompact = ymd(new Date(`${state.oldestDay}T12:00:00`))
      await visitWindow(addDays(endCompact, -(WINDOW_DAYS - 1)), addDays(endCompact, -1))
    }

    if (firstSync) state.historyComplete = state.historyComplete || Boolean(state.oldestDay)
    state.lastSync = new Date().toISOString()
  } finally {
    await flush()
    await hooks.saveState(state)
  }
}

const entry = (globalThis as { process?: { argv?: string[] } }).process?.argv?.[1]
if (entry?.endsWith('coros.ts')) {
  const sample = `Sport Records — 2026-09-19 to 2026-10-18 (1 records)\n1. Sport(100) — 2026-10-03\n   labelId: abc123\n   Duration: 0:45:00 | Distance: 10.00 km`
  const hits = parseRecords(sample)
  if (hits.length !== 1 || hits[0].labelId !== 'abc123' || hits[0].sportType !== 100 || hits[0].day !== '2026-10-03') throw new Error('parse records')
  if (parseFitUrls('see https://example.coros.com/file.fit and done').length !== 1) throw new Error('parse urls')
  console.log('SELFTEST coros OK')
}
