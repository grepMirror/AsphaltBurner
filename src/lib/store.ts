import { normalizeActivities } from './activityModel'
import { normalizeSport } from './format'
import { DEFAULT_PROFILE_ID, corosKeyOf, garminKeyOf, type Profile } from './profiles'
import { sportFromType } from './strava'
import { localWritesLocked, wipeLocalData } from './localWipe'
import type { Activity, CorosState, GarminState, ImportReport } from '../types'

export type SavedBundle = {
  activities: Activity[]
  report: ImportReport | null
}

const DB_NAME = 'asphaltburner'
const STORE = 'bundle'
/** The activities every local profile shares. */
const SHARED_KEY = 'v2'

/** A profile loaded from Drive reads its own activities. Every other profile reads the shared bundle. */
export function bundleKeyOf(profile: Pick<Profile, 'id' | 'ownBundle'>): string {
  return profile.ownBundle ? `bundle:${profile.id}` : SHARED_KEY
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE)
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

function request<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  if (mode === 'readwrite' && localWritesLocked()) return Promise.reject(new Error('Local data is being deleted.'))
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const pending = run(db.transaction(STORE, mode).objectStore(STORE))
        pending.onsuccess = () => resolve(pending.result)
        pending.onerror = () => reject(pending.error)
      }),
  )
}

export async function loadBundle(key: string = SHARED_KEY): Promise<SavedBundle | null> {
  const bundle = (await request<SavedBundle | undefined>('readonly', (store) => store.get(key))) ?? null
  if (!bundle) return null
  return {
    ...bundle,
    // Re-derive from the type, so rows saved before a mapping fix (hiking counted as run) are corrected.
    activities: normalizeActivities(bundle.activities).map((activity) => ({
      ...activity,
      sport: activity.type ? sportFromType(activity.type) : normalizeSport(String(activity.sport)),
    })),
  }
}

export async function saveBundle(bundle: SavedBundle, key: string = SHARED_KEY): Promise<void> {
  await request('readwrite', (store) => store.put(bundle, key))
}

export async function clearBundle(key: string = SHARED_KEY): Promise<void> {
  await request('readwrite', (store) => store.delete(key))
}

/** Earlier versions kept the imported Strava zip here. It is no longer written; this only removes what they left. */
export async function clearZip(key: string = SHARED_KEY): Promise<void> {
  await request('readwrite', (store) => store.delete(`zip:${key}`))
}

/**
 * Empties the whole store: every bundle and every Garmin / COROS login. Runs even while writes are locked.
 * Clearing instead of deleting the database: open connections would block a delete.
 */
export async function clearStore(): Promise<void> {
  const db = await openDb()
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite')
    tx.objectStore(STORE).clear()
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
    tx.onabort = () => reject(tx.error)
  })
}

/** Removes every account data this browser keeps: IndexedDB, local and session storage. */
export function wipeDevice(): Promise<void> {
  return wipeLocalData({ local: localStorage, session: sessionStorage, clearDatabase: clearStore })
}

/** Garmin key and sync progress live under their own key per connector owner, apart from the activity bundle. */
export async function loadGarmin(ownerId: string = DEFAULT_PROFILE_ID): Promise<GarminState | null> {
  return (await request<GarminState | undefined>('readonly', (store) => store.get(garminKeyOf(ownerId)))) ?? null
}

export async function saveGarmin(state: GarminState, ownerId: string = DEFAULT_PROFILE_ID): Promise<void> {
  await request('readwrite', (store) => store.put(state, garminKeyOf(ownerId)))
}

export async function clearGarmin(ownerId: string = DEFAULT_PROFILE_ID): Promise<void> {
  await request('readwrite', (store) => store.delete(garminKeyOf(ownerId)))
}

export async function loadCoros(ownerId: string = DEFAULT_PROFILE_ID): Promise<CorosState | null> {
  return (await request<CorosState | undefined>('readonly', (store) => store.get(corosKeyOf(ownerId)))) ?? null
}

export async function saveCoros(state: CorosState, ownerId: string = DEFAULT_PROFILE_ID): Promise<void> {
  await request('readwrite', (store) => store.put(state, corosKeyOf(ownerId)))
}

export async function clearCoros(ownerId: string = DEFAULT_PROFILE_ID): Promise<void> {
  await request('readwrite', (store) => store.delete(corosKeyOf(ownerId)))
}

/**
 * Moves Garmin / COROS logins when this device's data is first saved as a Drive profile file.
 * Loading someone else's Drive file must not call this — that would attach the wrong login.
 */
export async function migrateConnectors(fromOwner: string, toOwner: string): Promise<void> {
  if (!fromOwner || !toOwner || fromOwner === toOwner) return
  const garmin = await loadGarmin(fromOwner)
  if (garmin && !(await loadGarmin(toOwner))) {
    await saveGarmin(garmin, toOwner)
    await clearGarmin(fromOwner)
  }
  const coros = await loadCoros(fromOwner)
  if (coros && !(await loadCoros(toOwner))) {
    await saveCoros(coros, toOwner)
    await clearCoros(fromOwner)
  }
}
