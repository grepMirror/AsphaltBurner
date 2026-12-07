import { BACKEND_URL } from '../backend'
import type { ProfileDoc } from '../drive/profileDoc'
import type { Activity, CorosState, GarminState, ImportReport } from '../../types'
import { loadToken } from './session'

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

export function fetchMeta() {
  return json<ServerMeta>('/api/me/meta')
}

export function fetchProfile() {
  return json<{ doc: ProfileDoc | null; meta: ServerMeta }>('/api/me/profile')
}

export function putProfile(doc: ProfileDoc) {
  return json<{ doc: ProfileDoc; meta: ServerMeta }>('/api/me/profile', { method: 'PUT', body: JSON.stringify(doc) })
}

export function fetchCredentials() {
  return json<ConnectorCredentials>('/api/me/credentials')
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

export function createInvite() {
  return json<{ code: string }>('/api/me/invites', { method: 'POST', body: '{}' })
}

export function putActivities(activities: Activity[]) {
  return json<{ written: number; meta: ServerMeta }>('/api/me/activities', {
    method: 'PUT',
    body: JSON.stringify({ activities }),
  })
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
