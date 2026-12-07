import { loadOwner, saveOwner } from '../localWipe'

const TOKEN_KEY = 'asphaltburner.server.token'
const USER_KEY = 'asphaltburner.server.user'
const WATERMARK_KEY = 'asphaltburner.server.activitiesWatermark'
const PROFILE_VERSION_KEY = 'asphaltburner.server.profileVersion'

export type ServerUser = { id: string; username: string }

export function loadToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY)
  } catch {
    return null
  }
}

export function loadUser(): ServerUser | null {
  try {
    const raw = localStorage.getItem(USER_KEY)
    if (!raw) return null
    const row = JSON.parse(raw) as ServerUser
    if (typeof row.id !== 'string' || typeof row.username !== 'string') return null
    return row
  } catch {
    return null
  }
}

export function saveSession(token: string, user: ServerUser) {
  localStorage.setItem(TOKEN_KEY, token)
  localStorage.setItem(USER_KEY, JSON.stringify(user))
  saveOwner(localStorage, user.id)
}

/** Records the owner for a session saved before the owner was kept. */
export function rememberOwner(userId: string) {
  try {
    if (loadOwner(localStorage) === null) saveOwner(localStorage, userId)
  } catch {
    /* storage unavailable */
  }
}

/** The account the local data belongs to. Sessions saved before the owner was kept count their user. */
export function localOwner(): string | null {
  try {
    return loadOwner(localStorage) ?? loadUser()?.id ?? null
  } catch {
    return null
  }
}

function watermarkKey(userId: string) {
  return `${WATERMARK_KEY}:${userId}`
}

function profileVersionKey(userId: string) {
  return `${PROFILE_VERSION_KEY}:${userId}`
}

/**
 * Drops the auth session and the sync cursors for that account so the next login does a full pull.
 * The owner stays: the local data still belongs to that account until it is wiped.
 */
export function clearSession() {
  const user = loadUser()
  localStorage.removeItem(TOKEN_KEY)
  localStorage.removeItem(USER_KEY)
  if (user) {
    localStorage.removeItem(watermarkKey(user.id))
    localStorage.removeItem(profileVersionKey(user.id))
  }
  // Legacy keys from before cursors were per-user.
  localStorage.removeItem(WATERMARK_KEY)
  localStorage.removeItem(PROFILE_VERSION_KEY)
}

export function loadActivitiesWatermark(): string {
  try {
    const user = loadUser()
    if (!user) return ''
    return localStorage.getItem(watermarkKey(user.id)) || ''
  } catch {
    return ''
  }
}

export function saveActivitiesWatermark(value: string) {
  const user = loadUser()
  if (!user) return
  localStorage.setItem(watermarkKey(user.id), value)
}

export function loadProfileVersion(): number {
  try {
    const user = loadUser()
    if (!user) return 0
    return Number(localStorage.getItem(profileVersionKey(user.id)) || 0) || 0
  } catch {
    return 0
  }
}

export function saveProfileVersion(value: number) {
  const user = loadUser()
  if (!user) return
  localStorage.setItem(profileVersionKey(user.id), String(value))
}
