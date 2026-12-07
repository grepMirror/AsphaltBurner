import { loadOwner, saveOwner } from '../localWipe'

const TOKEN_KEY = 'asphaltburner.server.token'
const USER_KEY = 'asphaltburner.server.user'
const WATERMARK_KEY = 'asphaltburner.server.activitiesWatermark'
const PROFILE_VERSION_KEY = 'asphaltburner.server.profileVersion'
/** Set by a fresh sign-up, read once the app opens: shows the archive welcome. Per tab, survives a reload. */
const ONBOARDING_KEY = 'asphaltburner.onboarding'
/** Set while this device acts as an athlete (a coach's view). Cleared when the coach leaves. */
const ACTING_KEY = 'asphaltburner.server.actingAs'

export type ServerUser = { id: string; username: string }

export function loadActingAs(): ServerUser | null {
  try {
    const raw = localStorage.getItem(ACTING_KEY)
    if (!raw) return null
    const row = JSON.parse(raw) as ServerUser
    if (typeof row.id !== 'string' || typeof row.username !== 'string') return null
    return row
  } catch {
    return null
  }
}

export function saveActingAs(athlete: ServerUser) {
  localStorage.setItem(ACTING_KEY, JSON.stringify(athlete))
}

/** Athlete mode ends: the device goes back to its own account. */
export function clearActingAs() {
  localStorage.removeItem(ACTING_KEY)
}

/** The account whose data this device syncs: the athlete while acting, else the signed-in user. */
export function syncOwner(): ServerUser | null {
  return loadActingAs() ?? loadUser()
}

export function loadToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY)
  } catch {
    return null
  }
}

export function markOnboarding() {
  try {
    sessionStorage.setItem(ONBOARDING_KEY, '1')
  } catch {
    /* storage unavailable: the welcome is skipped */
  }
}

export function loadOnboarding(): boolean {
  try {
    return sessionStorage.getItem(ONBOARDING_KEY) === '1'
  } catch {
    return false
  }
}

export function clearOnboarding() {
  try {
    sessionStorage.removeItem(ONBOARDING_KEY)
  } catch {
    /* nothing to clear */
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
  const athlete = loadActingAs()
  localStorage.removeItem(TOKEN_KEY)
  localStorage.removeItem(USER_KEY)
  clearActingAs()
  for (const row of [user, athlete]) {
    if (!row) continue
    localStorage.removeItem(watermarkKey(row.id))
    localStorage.removeItem(profileVersionKey(row.id))
  }
  // Legacy keys from before cursors were per-user.
  localStorage.removeItem(WATERMARK_KEY)
  localStorage.removeItem(PROFILE_VERSION_KEY)
}

export function loadActivitiesWatermark(): string {
  try {
    const owner = syncOwner()
    if (!owner) return ''
    return localStorage.getItem(watermarkKey(owner.id)) || ''
  } catch {
    return ''
  }
}

export function saveActivitiesWatermark(value: string) {
  const owner = syncOwner()
  if (!owner) return
  localStorage.setItem(watermarkKey(owner.id), value)
}

export function loadProfileVersion(): number {
  try {
    const owner = syncOwner()
    if (!owner) return 0
    return Number(localStorage.getItem(profileVersionKey(owner.id)) || 0) || 0
  } catch {
    return 0
  }
}

export function saveProfileVersion(value: number) {
  const owner = syncOwner()
  if (!owner) return
  localStorage.setItem(profileVersionKey(owner.id), String(value))
}
