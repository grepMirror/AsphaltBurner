import { BACKEND_URL } from '../backend'
import type { ProfileDoc } from '../drive/profileDoc'
import type { Activity, CorosState, GarminState, ImportReport } from '../../types'
import { loadActingAs, loadToken } from './session'

export type ConnectorCredentials = {
  garmin: GarminState | null
  coros: CorosState | null
  updatedAt: string
}

export type ServerMeta = {
  profileVersion: number
  profileUpdatedAt: string
  activitiesWatermark: string
  activitiesCount: number
  /** Activities from an imported zip. Missing on a server that predates it. */
  archiveCount?: number
}

export type AuthResult = {
  token: string
  user: { id: string; username: string }
  expiresAt: string
}

async function request(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers)
  const token = loadToken()
  if (token) headers.set('authorization', `Bearer ${token}`)
  const athlete = loadActingAs()
  if (athlete) headers.set('x-act-as', athlete.id)
  if (init.body && !(init.body instanceof Blob) && !headers.has('content-type')) {
    headers.set('content-type', 'application/json')
  }
  return fetch(`${BACKEND_URL}${path}`, { ...init, headers })
}

async function json<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await request(path, init)
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(typeof body.error === 'string' ? body.error : `Request failed (${response.status})`)
  return body as T
}

export function register(invite: string, username: string, password: string) {
  return json<AuthResult>('/auth/register', { method: 'POST', body: JSON.stringify({ invite, username, password }) })
}

export function login(username: string, password: string) {
  return json<AuthResult>('/auth/login', { method: 'POST', body: JSON.stringify({ username, password }) })
}

export function logout() {
  return json<{ ok: boolean }>('/auth/logout', { method: 'POST', body: '{}' }).catch(() => ({ ok: true }))
}

export function changePassword(currentPassword: string, newPassword: string) {
  return json<{ ok: boolean }>('/auth/password', {
    method: 'POST',
    body: JSON.stringify({ currentPassword, newPassword }),
  })
}

export function fetchMeta() {
  return json<ServerMeta>('/api/me/meta')
}

export function fetchProfile() {
  return json<{ doc: ProfileDoc | null; meta: ServerMeta }>('/api/me/profile')
}

export function putProfile(doc: ProfileDoc) {
  return json<{ doc: ProfileDoc; meta: ServerMeta }>('/api/me/profile', { method: 'PUT', body: JSON.stringify(doc) })
}

type WatchProgress = Pick<GarminState, 'lastSync' | 'newestDay' | 'oldestDay' | 'historyComplete' | 'refused'>

/** The connector logins. A coach gets the athlete's sync progress only: the logins stay on the server. */
export async function fetchCredentials(): Promise<ConnectorCredentials> {
  if (!loadActingAs()) return json<ConnectorCredentials>('/api/me/credentials')
  const { garmin, coros } = await json<{ garmin: WatchProgress | null; coros: WatchProgress | null }>('/api/me/watch')
  return {
    garmin: garmin && { ...garmin, viaServer: true, apiKey: '', token: null, tokenExpiresAt: 0 },
    coros: coros && { ...coros, viaServer: true, clientId: '', accessToken: '', refreshToken: '', tokenExpiresAt: 0, host: '' },
    updatedAt: '',
  }
}

/** Why the server could not read an athlete's Garmin or COROS. */
export class WatchStop extends Error {
  code: string

  constructor(code: string, message: string) {
    super(message)
    this.name = 'WatchStop'
    this.code = code
  }
}

/** Reads an athlete's Garmin or COROS through the server, for a coach. */
export async function watch(path: string): Promise<Response> {
  const response = await request(`/api/me/watch${path}`)
  if (response.ok) return response
  const body = await response.json().catch(() => ({}))
  throw new WatchStop(typeof body.code === 'string' ? body.code : 'stopped', typeof body.error === 'string' ? body.error : `Request failed (${response.status})`)
}

/** Tells the server that Garmin or COROS refused `login` (the key or refresh token tried). Answers the logins it holds now. */
export function reportRefused(provider: 'garmin' | 'coros', login: string) {
  return json<ConnectorCredentials>(`/api/me/credentials/${provider}/refused`, { method: 'POST', body: JSON.stringify({ login }) })
}

export function putGarminCredentials(state: GarminState) {
  return json<ConnectorCredentials>('/api/me/credentials/garmin', { method: 'PUT', body: JSON.stringify(state) })
}

export function putCorosCredentials(state: CorosState) {
  return json<ConnectorCredentials>('/api/me/credentials/coros', { method: 'PUT', body: JSON.stringify(state) })
}

export function deleteGarminCredentials() {
  return json<ConnectorCredentials>('/api/me/credentials/garmin', { method: 'DELETE' })
}

export function deleteCorosCredentials() {
  return json<ConnectorCredentials>('/api/me/credentials/coros', { method: 'DELETE' })
}

export function fetchActivities(params: { full?: boolean; limit?: number; offset?: number; updatedSince?: string } = {}) {
  const query = new URLSearchParams()
  if (params.full) query.set('full', '1')
  if (params.limit != null) query.set('limit', String(params.limit))
  if (params.offset != null) query.set('offset', String(params.offset))
  if (params.updatedSince) query.set('updatedSince', params.updatedSince)
  const suffix = query.toString() ? `?${query}` : ''
  return json<{ items: Activity[]; meta: ServerMeta }>(`/api/me/activities${suffix}`)
}

/** Every activity id the account holds, with when it last changed. */
export function fetchActivityIds() {
  return json<{ items: { id: string; updatedAt: string }[] }>('/api/me/activities?ids=1')
}

/** Who may act as this account (`givenTo`) and whose account it may act as (`receivedFrom`). */
export type ShareList = {
  givenTo: { id: string; username: string }[]
  receivedFrom: { id: string; username: string }[]
}

export function fetchShares() {
  return json<ShareList>('/api/me/shares')
}

/** Lets `username` act as this account. The account must already exist. */
export function addShare(username: string) {
  return json<ShareList>('/api/me/shares', { method: 'POST', body: JSON.stringify({ username }) })
}

/** Takes away the access of `granteeId` to this account. */
export function removeShare(granteeId: string) {
  return json<ShareList>(`/api/me/shares/${encodeURIComponent(granteeId)}`, { method: 'DELETE' })
}

/** This account stops acting as `ownerId`. */
export function leaveShare(ownerId: string) {
  return json<ShareList>(`/api/me/shares/from/${encodeURIComponent(ownerId)}`, { method: 'DELETE' })
}

export function createInvite() {
  return json<{ code: string }>('/api/me/invites', { method: 'POST', body: '{}' })
}

/** An AI-assistant connection. The token itself is only sent once, when it is created. */
export type McpToken = { id: string; label: string; createdAt: string; lastUsedAt: string | null; expiresAt: string; expired: boolean }
export type McpTokenList = { items: McpToken[] }
export type McpTokenCreated = McpToken & McpTokenList & { token: string }

export function fetchMcpTokens() {
  return json<McpTokenList>('/api/me/mcp-tokens')
}

/** Creates a connection for the AI assistant. `token` in the answer is shown once; it is not stored in clear. */
export function createMcpToken(label: string) {
  return json<McpTokenCreated>('/api/me/mcp-tokens', { method: 'POST', body: JSON.stringify({ label }) })
}

export function revokeMcpToken(id: string) {
  return json<McpTokenList>(`/api/me/mcp-tokens/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export type LibraryExercise = {
  id: string
  name: string
  description: string | null
  muscleGroup: string
  mode: 'reps' | 'isometric'
  legs: 'bipodal' | 'unipodal'
}

export type ExerciseDraft = Omit<LibraryExercise, 'id'>

export function fetchExercises() {
  return json<{ items: LibraryExercise[] }>('/api/me/exercises')
}

export function createExercise(draft: ExerciseDraft) {
  return json<LibraryExercise>('/api/me/exercises', { method: 'POST', body: JSON.stringify(draft) })
}

export function updateExercise(id: string, draft: ExerciseDraft) {
  return json<LibraryExercise>(`/api/me/exercises/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(draft) })
}

export function deleteExercise(id: string) {
  return json<{ ok: boolean }>(`/api/me/exercises/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export function putActivities(activities: Activity[]) {
  return json<{ written: number; meta: ServerMeta }>('/api/me/activities', {
    method: 'PUT',
    body: JSON.stringify({ activities }),
  })
}

export function deleteActivity(id: string) {
  return json<{ meta: ServerMeta }>(`/api/me/activities/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

/** Removes the imported-zip history from the account. Live Garmin / COROS activities stay. */
export function deleteArchive() {
  return json<{ meta: ServerMeta }>('/api/me/activities?scope=archive', { method: 'DELETE' })
}

/** Erases everything the account stored: activities, profile and connector logins. The login itself stays. */
export function deleteAllData() {
  return json<{ meta: ServerMeta }>('/api/me/data', { method: 'DELETE' })
}

export async function importArchiveGzip(blob: Blob) {
  const response = await request('/api/me/import/archive', {
    method: 'POST',
    headers: { 'content-type': 'application/gzip' },
    body: blob,
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(typeof body.error === 'string' ? body.error : 'Import failed')
  return body as { written: number; meta: ServerMeta }
}

export async function importArchiveJson(archive: { schema: number; updatedAt: string; source: string; activities: Activity[]; report: ImportReport | null }) {
  return json<{ written: number; meta: ServerMeta }>('/api/me/import/archive', {
    method: 'POST',
    body: JSON.stringify(archive),
  })
}
