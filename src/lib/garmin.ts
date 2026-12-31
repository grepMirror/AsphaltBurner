import JSZip from 'jszip'
import type { Activity, ActivityMetrics, GarminState } from '../types'
import { mergeMetrics } from './activityModel'
import { backendOnline } from './backend'
import { localDayKey } from './calendar'
import { t } from './i18n'
import { localWritesLocked } from './localWipe'
import { RelaySignedOut, relayFetch } from './relay'
import * as api from './server/api'
import { parseFit, sportFromType, type TrackFile } from './strava'

// The page talks to the backend, which calls Garmin. The browser cannot (CORS).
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
  if (localWritesLocked()) return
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
  /** Garmin refuses the key itself: only a new key helps. */
  refused: boolean

  constructor(message: string, resetToken = false, refused = false) {
    super(message)
    this.name = 'GarminStop'
    this.resetToken = resetToken
    this.refused = refused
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
  maxHR?: number
  elevationGain?: number
  poolLength?: number
  unitOfPoolLength?: { unitKey?: string; factor?: number }
  /** m/s. For a swim it leaves rests and drill intervals out. */
  averageSpeed?: number
  averageSwolf?: number
  /** Average strokes per length, drill lengths left out. */
  avgStrokes?: number
  avgPower?: number
  maxPower?: number
  normPower?: number
  totalSets?: number
  totalReps?: number
}

/** The figures of a Garmin summary that a sport can use. The export and the live sync share the names, apart from units. */
export type SummaryFigures = {
  /** m/s. */
  speedMps?: number
  swolf?: number
  strokesPerLength?: number
  avgPower?: number
  maxPower?: number
  normPower?: number
  totalSets?: number
  totalReps?: number
}

/**
 * Garmin's own session figures for one sport, as its summaries give them. A missing or zero value stays null, so the
 * figure computed from the laps (or the FIT file) is used. A swim's pace is 100 m divided by the average speed.
 */
export function summaryFigures(sport: Activity['sport'], figures: SummaryFigures): Partial<Pick<Activity, 'avgPower' | 'metrics'>> {
  const positive = (value: number | undefined) => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null)
  const metrics: ActivityMetrics = {}
  if (sport === 'swim') {
    const speed = positive(figures.speedMps)
    metrics.swim = {
      pace100: speed === null ? null : 100 / speed,
      swolf: positive(figures.swolf),
      strokesPerLength: positive(figures.strokesPerLength),
    }
  }
  const power = { maxPower: positive(figures.maxPower), normalizedPower: positive(figures.normPower) }
  const hasPower = power.maxPower !== null || power.normalizedPower !== null
  if (sport === 'run' && hasPower) metrics.run = power
  if (sport === 'ride' && hasPower) metrics.ride = power
  if (sport === 'strength') metrics.strength = { totalSets: positive(figures.totalSets), totalReps: positive(figures.totalReps) }
  return {
    avgPower: positive(figures.avgPower),
    ...(Object.keys(metrics).length > 0 ? { metrics } : {}),
  }
}

/**
 * Garmin summaries give the pool length in centimetres (`factor` 100). Only metre pools are read here;
 * a yard pool waits for the FIT file, which says it plainly.
 */
export function summaryPoolLength(value: number | undefined, unit?: { unitKey?: string; factor?: number }): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return null
  if (unit?.unitKey && unit.unitKey !== 'meter') return null
  const meters = unit?.factor && unit.factor > 0 ? value / unit.factor : value > 100 ? value / 100 : value
  return meters >= 10 && meters <= 100 ? meters : null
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
  strength_training: 'StrengthTraining',
  functional_strength_training: 'StrengthTraining',
  hiking: 'Hike',
  walking: 'Walk',
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

const maxDay = (current: string | null, day: string) => (current === null || day > current ? day : current)
const minDay = (current: string | null, day: string) => (current === null || day < current ? day : current)

async function fetchGarmin(path: string, init?: RequestInit): Promise<Response> {
  try {
    return await relayFetch(`/garmin${path}`, init)
  } catch (cause) {
    if (cause instanceof RelaySignedOut) throw new GarminStop(t('You are not signed in.'))
    // Any network failure lands here (tab sleep, aborted sync, proxy blip) — not only a stopped Docker box.
    if (!(await backendOnline())) {
      throw new GarminStop(t('Connector backend is not running. Start it with docker compose up backend. Zip import still works.'))
    }
    throw new GarminStop(t('Could not reach Garmin. Sync stopped; try Sync again.'))
  }
}

/** Exchanges a Personal API key for a 24-hour bearer token. Garmin has no refresh token. */
export async function issueToken(apiKey: string, profileId?: string): Promise<{ token: string; expiresAt: number }> {
  const response = await fetchGarmin(`/personalapitoken-service/personal-api/personal-api-key/token`, {
    method: 'POST',
    headers: { Authorization: `ApiKey ${apiKey}` },
  })
  if (response.status === 401 || response.status === 403) {
    throw new GarminStop(t('Garmin rejected this key. Create a new one on Garmin Connect.'), false, true)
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

/** Null for a coach: the server calls Garmin with the athlete's login. */
type Bearer = string | null

/** Prefer sessionStorage JWT, then IndexedDB JWT, else mint from the Personal API key (valid up to 1 year). */
async function resolveBearer(state: GarminState, profileId: string): Promise<{ token: Bearer; expiresAt: number; fromKey: boolean }> {
  if (state.viaServer) return { token: null, expiresAt: 0, fromKey: false }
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
  const response = await fetchGarmin(path, { headers: { Authorization: `Bearer ${token}` } })
  if (response.status === 401) throw new GarminStop(t('Garmin session expired. Sync again to refresh it.'), true)
  if (response.status === 429) throw new GarminStop(t('Garmin rate limit reached. What was saved is kept; sync again later.'))
  if (!response.ok) throw new GarminStop(t('Garmin answered {status}. Sync stopped; what was saved is kept.', { status: response.status }))
  return response
}

/** The same read through the server, for a coach. */
async function watchGarmin(path: string): Promise<Response> {
  try {
    return await api.watch(`/garmin${path}`)
  } catch (cause) {
    const code = cause instanceof api.WatchStop ? cause.code : 'unavailable'
    if (code === 'login_refused') throw new GarminStop(t('{service} no longer accepts this login. The athlete must reconnect it.', { service: 'Garmin' }), false, true)
    if (code === 'limit') throw new GarminStop(t('Garmin rate limit reached. What was saved is kept; sync again later.'))
    if (code === 'unavailable') throw new GarminStop(t('Could not reach Garmin. Sync stopped; try Sync again.'))
    throw new GarminStop((cause as Error).message)
  }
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
  const sport = sportFromType(type)
  return {
    id: `garmin:${summary.activityId}`,
    name: summary.activityName || t('Session'),
    type,
    sport,
    date: iso,
    movingSec: moving,
    elapsedSec: summary.elapsedDuration ?? summary.duration ?? moving,
    distanceM: summary.distance ?? 0,
    elevationM: summary.elevationGain ?? 0,
    avgHr: summary.averageHR ?? null,
    maxHr: summary.maxHR ?? null,
    poolLengthM: summaryPoolLength(summary.poolLength, summary.unitOfPoolLength),
    ...summaryFigures(sport, {
      speedMps: summary.averageSpeed,
      swolf: summary.averageSwolf,
      strokesPerLength: summary.avgStrokes,
      avgPower: summary.avgPower,
      maxPower: summary.maxPower,
      normPower: summary.normPower,
      totalSets: summary.totalSets,
      totalReps: summary.totalReps,
    }),
    track: [],
    stream: [],
    source: 'garmin',
  }
}

/** The FIT file of one Garmin activity, parsed. Null when the download holds no readable FIT. */
async function downloadFit(token: Bearer, activityId: number | string): Promise<TrackFile | null> {
  const response = token === null ? await watchGarmin(`/files/${activityId}`) : await garminGet(`/download-service/files/activity/${activityId}`, token)
  try {
    const zip = await JSZip.loadAsync(await response.arrayBuffer())
    const entry = Object.values(zip.files).find((file) => !file.dir && file.name.toLowerCase().endsWith('.fit'))
    if (!entry) return null
    return await parseFit(await entry.async('arraybuffer'))
  } catch {
    return null
  }
}

/**
 * When Connect edits the session distance, the summary updates but the FIT stream often keeps the old metres.
 * Scale stream (and FIT lap) distances so the end matches the summary when they disagree by more than 2% or 50 m.
 */
function alignDistances<T extends { d: number; speed?: number | null }>(
  stream: T[],
  laps: Activity['laps'] | undefined,
  targetM: number,
): { stream: T[]; laps: Activity['laps'] | undefined } {
  const end = stream.length ? stream[stream.length - 1].d : 0
  if (!(targetM > 0) || !(end > 0)) return { stream, laps }
  const gap = Math.abs(end - targetM)
  if (gap <= Math.max(50, targetM * 0.02)) return { stream, laps }
  const factor = targetM / end
  return {
    stream: stream.map((point) => ({
      ...point,
      d: point.d * factor,
      speed: point.speed == null ? point.speed : point.speed * factor,
    })),
    laps: laps?.map((lap) => ({ ...lap, distanceM: lap.distanceM * factor, avgSpeed: lap.avgSpeed == null ? lap.avgSpeed : lap.avgSpeed * factor })),
  }
}

/**
 * What a FIT file adds to an activity. The FIT pool length wins over the summary's; a missing one keeps it.
 * The summary's own figures (session pace, average power, ...) are kept when they have one; the FIT gives the same figures.
 */
export function withFit(activity: Activity, parsed: TrackFile): Activity {
  const { poolLengthM, metrics, avgPower, ...detail } = parsed.detail
  const aligned = alignDistances(parsed.stream, detail.laps, activity.distanceM)
  return {
    ...activity,
    track: parsed.track,
    stream: aligned.stream,
    ...detail,
    laps: aligned.laps,
    poolLengthM: poolLengthM ?? activity.poolLengthM ?? null,
    avgPower: activity.avgPower ?? avgPower ?? null,
    metrics: mergeMetrics(metrics, activity.metrics),
  }
}

/** Summary first; the FIT adds the map, the stream and the laps when it can be read. */
async function toActivity(token: Bearer, summary: Summary, iso: string): Promise<Activity> {
  const base = summaryActivity(summary, iso)
  // Unreadable FIT: keep the summary so this activity is not fetched again.
  const parsed = await downloadFit(token, summary.activityId)
  return parsed ? withFit(base, parsed) : base
}

/**
 * Re-downloads one Garmin activity and replaces the local copy.
 * Prefers a fresh list summary for that day (name, distance, times), then the FIT for stream/laps.
 * Null when Garmin has neither a readable summary nor a FIT file for it.
 */
export async function refreshGarminActivity(state: GarminState, profileId: string, activity: Activity): Promise<Activity | null> {
  const garminId = activity.id.startsWith('garmin:') ? activity.id.slice('garmin:'.length) : null
  if (!garminId) return null
  const { token } = await resolveBearer(state, profileId)
  const day = localDayKey(activity.date)
  let summary: Summary | null = null
  if (day) {
    for (let start = 0; ; ) {
      const page = await listPage(token, start, { startDate: day, endDate: day })
      if (page.length === 0) break
      summary = page.find((row) => String(row.activityId) === garminId) ?? null
      if (summary) break
      start += page.length
      if (page.length < PAGE) break
      await pause(PAUSE_MS)
    }
  }
  const parsed = await downloadFit(token, garminId)
  if (summary) {
    const at = startOf(summary)
    const base = summaryActivity(summary, at?.iso ?? activity.date)
    return parsed ? withFit(base, parsed) : base
  }
  if (!parsed) return null
  const next = withFit(activity, parsed)
  const fit = parsed.summary
  if (!fit?.distanceM || fit.distanceM <= 0) return next
  return {
    ...next,
    distanceM: fit.distanceM,
    movingSec: fit.movingSec ?? next.movingSec,
    elapsedSec: fit.elapsedSec ?? next.elapsedSec,
    elevationM: fit.elevationM ?? next.elevationM,
    avgHr: next.avgHr ?? (fit.avgHr ? Math.round(fit.avgHr) : null),
  }
}

async function listPage(token: Bearer, start: number, range: { startDate?: string; endDate?: string }): Promise<Summary[]> {
  const query = new URLSearchParams({ start: String(start), limit: String(PAGE) })
  if (range.startDate) query.set('startDate', range.startDate)
  if (range.endDate) query.set('endDate', range.endDate)
  const response = token === null ? await watchGarmin(`/activities?${query}`) : await garminGet(`/activitylist-service/activities/search/activities?${query}`, token)
  const body = (await response.json()) as Summary[] | { activities?: Summary[] } | null
  const list = Array.isArray(body) ? body : body?.activities
  return Array.isArray(list) ? list : []
}

/** Walks newest first until Garmin returns an empty page. */
async function walk(token: Bearer, range: { startDate?: string; endDate?: string }, visit: (summary: Summary) => Promise<void>) {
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
    if (resolved.fromKey) state.refused = false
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
