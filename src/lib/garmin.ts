import JSZip from 'jszip'
import type { Activity, GarminState } from '../types'
import { BACKEND_URL, backendOnline } from './backend'
import { t } from './i18n'
import { parseFit, sportFromType } from './strava'

// The page talks to the backend, which calls Garmin. The browser cannot (CORS).
const API = `${BACKEND_URL}/connectors/garmin`
const PAGE = 20
const PAUSE_MS = 500
const TOKEN_MS = 23 * 60 * 60 * 1000

function sessionKey(ownerId: string): string {
  return `asphaltburner.garmin.token.${ownerId}`
}

type SessionToken = { token: string; expiresAt: number }

function readSessionToken(ownerId: string): SessionToken | null {
  try {
    const raw = sessionStorage.getItem(sessionKey(ownerId))
    if (!raw) return null
    const parsed = JSON.parse(raw) as SessionToken
    if (typeof parsed.token !== 'string' || typeof parsed.expiresAt !== 'number') return null
    if (!parsed.token.startsWith('eyJ') || Date.now() >= parsed.expiresAt) return null
    return parsed
  } catch {
    return null
  }
}

function writeSessionToken(ownerId: string, token: string, expiresAt: number): void {
  try {
    sessionStorage.setItem(sessionKey(ownerId), JSON.stringify({ token, expiresAt }))
  } catch {
    // Private mode / quota: IndexedDB still holds the token.
  }
}

/** Clears the browser-session JWT cache for a connector owner (disconnect). */
export function clearGarminSession(ownerId: string): void {
  try {
    sessionStorage.removeItem(sessionKey(ownerId))
  } catch {
    /* ignore */
  }
}

/** Moves the session JWT when a local login is saved under a new Drive file id. */
export function moveGarminSession(fromOwner: string, toOwner: string): void {
  if (!fromOwner || !toOwner || fromOwner === toOwner) return
  const session = readSessionToken(fromOwner)
  clearGarminSession(fromOwner)
  if (session) writeSessionToken(toOwner, session.token, session.expiresAt)
}

/** Stops a sync cleanly. What was already saved is kept. */
export class GarminStop extends Error {
  resetToken: boolean

  constructor(message: string, resetToken = false) {
    super(message)
    this.name = 'GarminStop'
    this.resetToken = resetToken
  }
}

export type SyncHooks = {
  /** Local days that already have a zip session. Garmin skips them. */
  zipDays: Set<string>
  /** Garmin ids already saved. Updated as activities are added. */
  known: Set<string>
  add: (activities: Activity[]) => Promise<void>
  saveState: (state: GarminState) => Promise<void>
}

type Summary = {
  activityId: number
  activityName?: string
  startTimeLocal?: string
  activityType?: { typeKey?: string }
  distance?: number
  duration?: number
  movingDuration?: number
  elapsedDuration?: number
  averageHR?: number
  elevationGain?: number
}

export const GARMIN_TYPE: Record<string, string> = {
  running: 'Run',
  trail_running: 'TrailRun',
  treadmill_running: 'Run',
  track_running: 'Run',
  cycling: 'Ride',
  road_biking: 'Ride',
  gravel_cycling: 'GravelRide',
  mountain_biking: 'MountainBikeRide',
  indoor_cycling: 'VirtualRide',
  lap_swimming: 'Swim',
  open_water_swimming: 'Swim',
  hiking: 'Hike',
  walking: 'Walk',
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

const maxDay = (current: string | null, day: string) => (current === null || day > current ? day : current)
const minDay = (current: string | null, day: string) => (current === null || day < current ? day : current)

async function fetchGarmin(url: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init)
  } catch {
    // Any network failure lands here (tab sleep, aborted sync, proxy blip) — not only a stopped Docker box.
    if (!(await backendOnline())) {
      throw new GarminStop(t('Connector backend is not running. Start it with docker compose up backend. Zip import still works.'))
    }
    throw new GarminStop(t('Could not reach Garmin. Sync stopped; try Sync again.'))
  }
}

/** Exchanges a Personal API key for a 24-hour bearer token. Garmin has no refresh token. */
export async function issueToken(apiKey: string, profileId?: string): Promise<{ token: string; expiresAt: number }> {
  const response = await fetchGarmin(`${API}/personalapitoken-service/personal-api/personal-api-key/token`, {
    method: 'POST',
    headers: { Authorization: `ApiKey ${apiKey}` },
  })
  if (response.status === 401 || response.status === 403) {
    throw new GarminStop(t('Garmin rejected this key. Create a new one on Garmin Connect.'))
  }
  if (!response.ok) throw new GarminStop(t('Garmin answered {status} to the token request.', { status: response.status }))
  const text = (await response.text()).trim()
  // Garmin returns the JWT itself. A JSON wrapper is accepted if they change that.
  let token = text
  if (text.startsWith('{') || text.startsWith('"')) {
    const body = JSON.parse(text) as { access_token?: string } | string
    token = typeof body === 'string' ? body : body.access_token ?? ''
  }
  if (!token.startsWith('eyJ')) throw new GarminStop(t('Garmin sent no access token.'))
  const issued = { token, expiresAt: Date.now() + TOKEN_MS }
  if (profileId) writeSessionToken(profileId, issued.token, issued.expiresAt)
  return issued
}

/** Prefer sessionStorage JWT, then IndexedDB JWT, else mint from the Personal API key (valid up to 1 year). */
async function resolveBearer(state: GarminState, profileId: string): Promise<{ token: string; expiresAt: number; fromKey: boolean }> {
  const session = readSessionToken(profileId)
  if (session) return { ...session, fromKey: false }
  if (state.token && state.token.startsWith('eyJ') && Date.now() < state.tokenExpiresAt) {
    writeSessionToken(profileId, state.token, state.tokenExpiresAt)
    return { token: state.token, expiresAt: state.tokenExpiresAt, fromKey: false }
  }
  const issued = await issueToken(state.apiKey, profileId)
  return { ...issued, fromKey: true }
}

/** First-time setup: proves the key works and returns the state to save. */
export async function connectGarmin(apiKey: string, profileId: string): Promise<GarminState> {
  const issued = await issueToken(apiKey, profileId)
  return {
    apiKey,
    token: issued.token,
    tokenExpiresAt: issued.expiresAt,
    lastSync: null,
    newestDay: null,
    oldestDay: null,
    historyComplete: false,
  }
}

async function garminGet(path: string, token: string): Promise<Response> {
  const response = await fetchGarmin(`${API}${path}`, { headers: { Authorization: `Bearer ${token}` } })
  if (response.status === 401) throw new GarminStop(t('Garmin session expired. Sync again to refresh it.'), true)
  if (response.status === 429) throw new GarminStop(t('Garmin rate limit reached. What was saved is kept; sync again later.'))
  if (!response.ok) throw new GarminStop(t('Garmin answered {status}. Sync stopped; what was saved is kept.', { status: response.status }))
  return response
}

/** Garmin gives startTimeLocal as "YYYY-MM-DD HH:MM:SS" in the athlete's local time. */
function startOf(summary: Summary): { day: string; iso: string } | null {
  const local = summary.startTimeLocal ?? ''
  const ms = Date.parse(local.replace(' ', 'T'))
  if (!/^\d{4}-\d{2}-\d{2}/.test(local) || Number.isNaN(ms)) return null
  return { day: local.slice(0, 10), iso: new Date(ms).toISOString() }
}

function summaryActivity(summary: Summary, iso: string): Activity {
  const key = summary.activityType?.typeKey ?? 'other'
  const type = GARMIN_TYPE[key] ?? key
  const moving = summary.movingDuration ?? summary.duration ?? 0
  return {
    id: `garmin:${summary.activityId}`,
    name: summary.activityName || t('Session'),
    type,
    sport: sportFromType(type),
    date: iso,
    movingSec: moving,
    elapsedSec: summary.elapsedDuration ?? summary.duration ?? moving,
    distanceM: summary.distance ?? 0,
    elevationM: summary.elevationGain ?? 0,
    avgHr: summary.averageHR ?? null,
    track: [],
    stream: [],
    source: 'garmin',
  }
}

/** Summary first; the FIT adds the map, pace and heart-rate stream when it can be read. */
async function toActivity(token: string, summary: Summary, iso: string): Promise<Activity> {
  const base = summaryActivity(summary, iso)
  const response = await garminGet(`/download-service/files/activity/${summary.activityId}`, token)
  try {
    const zip = await JSZip.loadAsync(await response.arrayBuffer())
    const entry = Object.values(zip.files).find((file) => !file.dir && file.name.toLowerCase().endsWith('.fit'))
    if (!entry) return base
    const parsed = await parseFit(await entry.async('arraybuffer'))
    return { ...base, track: parsed.track, stream: parsed.stream }
  } catch {
    // Unreadable FIT: keep the summary so this activity is not fetched again.
    return base
  }
}

async function listPage(token: string, start: number, range: { startDate?: string; endDate?: string }): Promise<Summary[]> {
  const query = new URLSearchParams({ start: String(start), limit: String(PAGE) })
  if (range.startDate) query.set('startDate', range.startDate)
  if (range.endDate) query.set('endDate', range.endDate)
  const response = await garminGet(`/activitylist-service/activities/search/activities?${query}`, token)
  const body = (await response.json()) as Summary[] | { activities?: Summary[] } | null
  const list = Array.isArray(body) ? body : body?.activities
  return Array.isArray(list) ? list : []
}

/** Walks newest first until Garmin returns an empty page. */
async function walk(token: string, range: { startDate?: string; endDate?: string }, visit: (summary: Summary) => Promise<void>) {
  for (let start = 0; ; ) {
    const page = await listPage(token, start, range)
    if (page.length === 0) return
    for (const summary of page) await visit(summary)
    start += page.length
    await pause(PAUSE_MS)
  }
}

/**
 * Keeps one processed region [oldestDay, newestDay].
 * When a local archive exists, live sync only catches activities on/after the archive end —
 * it never pages into older history (the zip/export is the source for that).
 */
export async function syncGarmin(start: GarminState, hooks: SyncHooks, profileId: string): Promise<void> {
  const state: GarminState = { ...start }
  let pending: Activity[] = []
  const flush = async () => {
    if (pending.length === 0) return
    const batch = pending
    pending = []
    await hooks.add(batch)
  }

  try {
    const resolved = await resolveBearer(state, profileId)
    state.token = resolved.token
    state.tokenExpiresAt = resolved.expiresAt
    const bearer = resolved.token

    const archiveDays = [...hooks.zipDays].sort()
    const archiveOldest = archiveDays[0] ?? null
    const archiveNewest = archiveDays[archiveDays.length - 1] ?? null
    const hasArchive = archiveDays.length > 0

    if (hasArchive) {
      state.newestDay = maxDay(state.newestDay, archiveNewest)
      // Floor at the archive start — never report/crawl older than the zip for live catch-up.
      state.oldestDay = archiveOldest
      await hooks.saveState({ ...state })
    }

    let seen = 0
    const visit = async (summary: Summary, mode: 'catch-up' | 'full') => {
      const at = startOf(summary)
      if (!at) return
      if (mode === 'catch-up' && state.newestDay && at.day < state.newestDay && hooks.zipDays.has(at.day)) return
      state.newestDay = maxDay(state.newestDay, at.day)
      if (mode === 'full') state.oldestDay = minDay(state.oldestDay, at.day)
      else if (archiveOldest) state.oldestDay = archiveOldest
      seen += 1
      if (seen === 1 || seen % PAGE === 0) await hooks.saveState({ ...state })
      const id = `garmin:${summary.activityId}`
      if (hooks.zipDays.has(at.day) || hooks.known.has(id)) return
      pending.push(await toActivity(bearer, summary, at.iso))
      hooks.known.add(id)
      if (pending.length >= PAGE) await flush()
      await pause(PAUSE_MS)
    }

    if (hasArchive && state.newestDay) {
      // Only activities on/after the archive end. No older-history walk.
      // Zero new rows is success: the archive already covers history.
      await walk(bearer, { startDate: state.newestDay }, (summary) => visit(summary, 'catch-up'))
      state.oldestDay = archiveOldest
      state.historyComplete = true
    } else if (!state.historyComplete && state.newestDay && state.oldestDay) {
      await walk(bearer, { startDate: state.newestDay }, (summary) => visit(summary, 'catch-up'))
      await walk(bearer, { endDate: state.oldestDay }, (summary) => visit(summary, 'full'))
      state.historyComplete = true
    } else {
      await walk(bearer, {}, (summary) => visit(summary, 'full'))
      state.historyComplete = true
    }

    state.lastSync = new Date().toISOString()
  } catch (cause) {
    if (cause instanceof GarminStop && cause.resetToken) {
      state.token = null
      clearGarminSession(profileId)
    }
    // Keep apiKey + progress even when a pass fails, so reconnect does not look "empty".
    throw cause
  } finally {
    await flush()
    await hooks.saveState(state)
  }
}
