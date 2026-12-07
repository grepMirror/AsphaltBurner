/**
 * Wipe of everything this device keeps for an account. Used on logout and when another account signs in
 * over leftovers, so the next account starts from its own server copy only.
 *
 * Every key written by the app starts with `asphaltburner`. They are all user data (session, sync cursors,
 * profile book, planner, week tags, tombstones, heart rate, Garmin / COROS caches) except the device
 * preferences listed in `KEPT_KEYS`. A new key is wiped without being listed here.
 */

export const APP_KEY_PREFIX = 'asphaltburner'

/** Device preferences, not account data. They survive a logout. */
export const KEPT_KEYS: readonly string[] = ['asphaltburner.lang', 'asphaltburner.weekTotals']

/** Set while a wipe runs. A page opened with it still there finishes the wipe before rendering. */
export const PENDING_WIPE_KEY = 'asphaltburner.wipePending'

/** Which account the local data belongs to. Kept when the session expires, wiped with the data. */
export const OWNER_KEY = 'asphaltburner.account.owner'

type KeyStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>

export type WipeDeps = {
  local: KeyStore
  session: KeyStore
  /** Empties the IndexedDB stores (activities, Garmin / COROS logins). */
  clearDatabase: () => Promise<void>
}

let locked = false

/** Stops app writes to IndexedDB and storage until the page reloads. Set right before a logout wipe. */
export function lockLocalWrites(): void {
  locked = true
}

export function unlockLocalWrites(): void {
  locked = false
}

export function localWritesLocked(): boolean {
  return locked
}

function keysOf(store: KeyStore): string[] {
  const keys: string[] = []
  for (let i = 0; i < store.length; i += 1) {
    const key = store.key(i)
    if (key !== null) keys.push(key)
  }
  return keys
}

/** Local storage keys a wipe removes. */
export function wipedKeys(keys: string[]): string[] {
  return keys.filter((key) => key.startsWith(APP_KEY_PREFIX) && !KEPT_KEYS.includes(key) && key !== PENDING_WIPE_KEY)
}

/**
 * Removes all account data of this device. The pending marker is written first and removed last,
 * so a tab closed half way finishes the wipe on its next open (`resumePendingWipe`).
 * Throws when the database could not be cleared; the marker then stays.
 */
export async function wipeLocalData(deps: WipeDeps): Promise<void> {
  deps.local.setItem(PENDING_WIPE_KEY, '1')
  await deps.clearDatabase()
  for (const key of keysOf(deps.session).filter((key) => key.startsWith(APP_KEY_PREFIX))) deps.session.removeItem(key)
  for (const key of wipedKeys(keysOf(deps.local))) deps.local.removeItem(key)
  deps.local.removeItem(PENDING_WIPE_KEY)
}

/** Finishes a wipe that a closed tab or a crash left half done. Resolves true when one ran. */
export async function resumePendingWipe(deps: WipeDeps): Promise<boolean> {
  if (deps.local.getItem(PENDING_WIPE_KEY) === null) return false
  await wipeLocalData(deps)
  return true
}

export function loadOwner(local: Pick<Storage, 'getItem'>): string | null {
  return local.getItem(OWNER_KEY)
}

export function saveOwner(local: Pick<Storage, 'setItem'>, userId: string): void {
  local.setItem(OWNER_KEY, userId)
}

/** True when the local data belongs to another account than the one signing in. */
export function ownedByOther(owner: string | null, userId: string): boolean {
  return owner !== null && owner !== userId
}
