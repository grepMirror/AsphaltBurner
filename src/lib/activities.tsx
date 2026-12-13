import JSZip from 'jszip'
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { localDayKey } from './calendar'
import { beginCorosConnect, finishCorosConnect, refreshCorosActivity, syncCoros as runCorosSync } from './coros'
import { isLiveRow, isWatchRow, mergeActivities, type AppArchive } from './drive/appArchive'
import { clearGarminSession, connectGarmin as createGarminState, refreshGarminActivity, syncGarmin as runGarminSync } from './garmin'
import { isGarminZip, readGarminZip } from './garminArchive'
import { t } from './i18n'
import { clearBundle, clearCoros, clearGarmin, clearZip, loadBundle, loadCoros, loadGarmin, saveBundle, saveCoros, saveGarmin, type SavedBundle } from './store'
import * as api from './server/api'
import { notifyBundleChanged } from './server/events'
import { loadActingAs, loadToken } from './server/session'
import { readStravaZip, type ImportProgress } from './strava'
import type { Activity, CorosState, GarminState, ImportedUser, ImportReport } from '../types'

/** Connector logins can be read and synced while acting as an athlete, but never added, overwritten or deleted. */
const connectorWritesOff = () => !loadToken() || loadActingAs() !== null

async function mirrorGarmin(state: GarminState | null): Promise<void> {
  if (connectorWritesOff()) return
  if (state) await api.putGarminCredentials(state)
  else await api.deleteGarminCredentials()
}

async function mirrorCoros(state: CorosState | null): Promise<void> {
  if (connectorWritesOff()) return
  if (state) await api.putCorosCredentials(state)
  else await api.deleteCorosCredentials()
}

function betterDay(a: string | null, b: string | null, mode: 'max' | 'min'): string | null {
  if (!a) return b
  if (!b) return a
  if (mode === 'max') return a >= b ? a : b
  return a <= b ? a : b
}

/** Prefer the copy with more sync progress when both sides share the same login. */
function mergeGarminState(local: GarminState | null, remote: GarminState | null): GarminState | null {
  if (!remote) return local
  if (!local) return remote
  if (local.apiKey !== remote.apiKey) return remote
  return {
    ...local,
    apiKey: remote.apiKey,
    token: (remote.tokenExpiresAt || 0) >= (local.tokenExpiresAt || 0) ? remote.token : local.token,
    tokenExpiresAt: Math.max(local.tokenExpiresAt || 0, remote.tokenExpiresAt || 0),
    newestDay: betterDay(local.newestDay, remote.newestDay, 'max'),
    oldestDay: betterDay(local.oldestDay, remote.oldestDay, 'min'),
    historyComplete: local.historyComplete || remote.historyComplete,
    lastSync: (local.lastSync || '') >= (remote.lastSync || '') ? local.lastSync : remote.lastSync,
  }
}

function mergeCorosState(local: CorosState | null, remote: CorosState | null): CorosState | null {
  if (!remote) return local
  if (!local) return remote
  if (local.refreshToken !== remote.refreshToken && local.clientId !== remote.clientId) return remote
  return {
    ...local,
    ...remote,
    newestDay: betterDay(local.newestDay, remote.newestDay, 'max'),
    oldestDay: betterDay(local.oldestDay, remote.oldestDay, 'min'),
    historyComplete: local.historyComplete || remote.historyComplete,
    lastSync: (local.lastSync || '') >= (remote.lastSync || '') ? local.lastSync : remote.lastSync,
    accessToken: (remote.tokenExpiresAt || 0) >= (local.tokenExpiresAt || 0) ? remote.accessToken : local.accessToken,
    refreshToken: remote.refreshToken || local.refreshToken,
    tokenExpiresAt: Math.max(local.tokenExpiresAt || 0, remote.tokenExpiresAt || 0),
  }
}

/** Fills missing `elevationM` from FIT lap ascents (e.g. COROS activities synced before session ascent was stored). */
function normalizeActivity(activity: Activity): Activity {
  const stream = activity.stream ?? []
  if (activity.elevationM > 0 || !activity.laps?.length) {
    return activity.stream ? activity : { ...activity, stream }
  }
  const lapAscent = activity.laps.reduce((sum, lap) => sum + (lap.ascentM ?? 0), 0)
  if (lapAscent <= 0) return activity.stream ? activity : { ...activity, stream }
  return { ...activity, stream, elevationM: lapAscent }
}

function withUpdatedAt(batch: Activity[]): Activity[] {
  const now = new Date().toISOString()
  return batch.map((activity) => ({ ...activity, updatedAt: now }))
}

type ActivitiesContextValue = {
  ready: boolean
  activities: Activity[]
  report: ImportReport | null
  progress: ImportProgress | null
  error: string | null
  /**
   * Reads a Strava or Garmin export zip into the activities of the active profile. Resolves true when it was imported.
   * With `replace` the history of earlier zips is dropped first; live Garmin / COROS rows stay.
   */
  importFile: (file: File | undefined, opts?: { replace?: boolean }) => Promise<boolean>
  /**
   * Loads the activities of a Drive archive into the active profile.
   * `replace` (default) reloads them all. `merge` only adds the activities that are not here yet.
   */
  loadArchive: (archive: AppArchive, mode?: 'merge' | 'replace') => Promise<void>
  /** The activities as they are right now, even in the middle of an import. */
  snapshot: () => SavedBundle
  /** Counts the changes the activities got from an import or a Garmin sync. Not the load from this device, nor an archive loaded from Drive. */
  revision: number
  /** Removes the activities. Resolves once they are gone. */
  clear: () => Promise<void>
  /** Garmin login of the active profile. */
  garmin: GarminState | null
  /** The active profile is syncing Garmin. */
  garminSyncing: boolean
  /** Some connector sync is running. Only one sync runs at a time. */
  garminBusy: boolean
  garminError: string | null
  connectGarmin: (apiKey: string) => Promise<void>
  syncGarmin: () => Promise<void>
  disconnectGarmin: () => Promise<void>
  /** Reads again the Garmin FIT of an activity saved before laps were kept. Resolves false when Garmin had no readable file. */
  refreshFromGarmin: (id: string) => Promise<boolean>
  /**
   * Re-syncs one watch activity from Garmin or COROS and replaces the local copy.
   * Resolves false when the matching connector is missing or the source has no readable file.
   */
  refreshFromWatch: (id: string) => Promise<boolean>
  coros: CorosState | null
  corosSyncing: boolean
  corosBusy: boolean
  corosError: string | null
  connectCoros: () => Promise<void>
  completeCorosOAuth: (params: URLSearchParams) => Promise<void>
  syncCoros: () => Promise<void>
  disconnectCoros: () => Promise<void>
  /**
   * After account sync: take Garmin/COROS from the private credential store,
   * keep a local cache, and upload this device's login if the server had none.
   */
  hydrateConnectors: (remote: { garmin: GarminState | null; coros: CorosState | null }) => Promise<void>
  /** Uploads this device's Garmin / COROS logins and progress to the account store when it is ahead. Throws on failure. */
  saveConnectors: () => Promise<void>
  /** Saves a strength session logged in the app, locally and on the account. */
  recordActivity: (activity: Activity) => Promise<void>
  /** Removes one activity locally and on the account. */
  removeActivity: (id: string) => Promise<void>
}

const ActivitiesContext = createContext<ActivitiesContextValue | null>(null)

/**
 * Days already covered by an import (Strava zip or Garmin export).
 * Live connector rows (`garmin` / `coros`) are excluded — `garmin-export` counts as archive.
 */
function zipDaysOf(activities: Activity[]): Set<string> {
  const days = new Set<string>()
  for (const activity of activities) {
    if (activity.source === 'garmin' || activity.source === 'coros' || activity.source === 'manual') continue
    const day = localDayKey(activity.date)
    if (day) days.add(day)
  }
  return days
}

/**
 * Activities of the profile, read from the bundle under `bundleKey`.
 * Garmin / COROS logins are kept under `connectorOwner` (Drive file id when linked, else profile id),
 * so switching Drive athletes switches tokens without wiping the other login.
 */
export function ActivitiesProvider({
  connectorOwner,
  bundleKey,
  onUser,
  children,
}: {
  connectorOwner: string
  bundleKey: string
  /** Who an imported export belongs to. The app uses it once, to fill a profile that was never edited. */
  onUser?: (user: ImportedUser) => void
  children: ReactNode
}) {
  const [ready, setReady] = useState(false)
  const [activities, setActivities] = useState<Activity[]>([])
  const [report, setReport] = useState<ImportReport | null>(null)
  const [progress, setProgress] = useState<ImportProgress | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [garmin, setGarmin] = useState<GarminState | null>(null)
  const [coros, setCoros] = useState<CorosState | null>(null)
  const [syncingId, setSyncingId] = useState<string | null>(null)
  const [syncKind, setSyncKind] = useState<'garmin' | 'coros' | null>(null)
  const [garminError, setGarminError] = useState<string | null>(null)
  const [corosError, setCorosError] = useState<string | null>(null)

  // Refs hold the latest values for async work (sync runs for minutes).
  const bundleRef = useRef<SavedBundle>({ activities: [], report: null })
  const bundleKeyRef = useRef(bundleKey)
  const garminRef = useRef<GarminState | null>(null)
  const corosRef = useRef<CorosState | null>(null)
  const ownerRef = useRef(connectorOwner)
  const syncingRef = useRef<string | null>(null)
  // Owners whose login was removed while a sync was still running. Their progress is not saved again.
  const droppedRef = useRef(new Set<string>())
  const droppedCorosRef = useRef(new Set<string>())
  bundleKeyRef.current = bundleKey
  const onUserRef = useRef(onUser)
  onUserRef.current = onUser

  const [revision, setRevision] = useState(0)

  /** `counts` is false for what came from Drive: it is already there, so it must not trigger a write back. */
  const persist = useCallback(async (next: SavedBundle, counts = true) => {
    const normalized: SavedBundle = { ...next, activities: next.activities.map(normalizeActivity) }
    bundleRef.current = normalized
    setActivities(normalized.activities)
    setReport(normalized.report)
    if (counts) setRevision((value) => value + 1)
    await saveBundle(normalized, bundleKeyRef.current)
  }, [])

  /** Saves the progress of one connector owner. The screen only follows it while that owner is active. */
  const saveGarminState = useCallback(async (id: string, next: GarminState, mirror = false) => {
    if (droppedRef.current.has(id)) return
    if (ownerRef.current === id) {
      garminRef.current = next
      setGarmin(next)
    }
    await saveGarmin(next, id)
    if (!mirror) return
    try {
      await mirrorGarmin(next)
    } catch (cause) {
      if (ownerRef.current === id) {
        setGarminError(cause instanceof Error ? cause.message : t('Could not save Garmin login to your account.'))
      }
    }
  }, [])

  const saveCorosState = useCallback(async (id: string, next: CorosState, mirror = false) => {
    if (droppedCorosRef.current.has(id)) return
    if (ownerRef.current === id) {
      corosRef.current = next
      setCoros(next)
    }
    await saveCoros(next, id)
    if (!mirror) return
    try {
      await mirrorCoros(next)
    } catch (cause) {
      if (ownerRef.current === id) {
        setCorosError(cause instanceof Error ? cause.message : t('Could not save COROS login to your account.'))
      }
    }
  }, [])

  const runGarmin = useCallback(async () => {
    const id = ownerRef.current
    const state = garminRef.current
    if (!state || syncingRef.current !== null) return
    syncingRef.current = id
    setSyncingId(id)
    setSyncKind('garmin')
    setGarminError(null)
    try {
      await runGarminSync(
        state,
        {
          zipDays: zipDaysOf(bundleRef.current.activities),
          known: new Set(bundleRef.current.activities.filter((activity) => activity.source === 'garmin').map((activity) => activity.id)),
          add: (batch) =>
            persist({
              activities: mergeActivities(bundleRef.current.activities, withUpdatedAt(batch)),
              report: bundleRef.current.report,
            }),
          saveState: (next) => saveGarminState(id, next),
        },
        id,
      )
      if (garminRef.current) {
        try {
          await mirrorGarmin(garminRef.current)
        } catch {
          /* progress is local; account mirror retries on next manual sync */
        }
      }
      notifyBundleChanged()
    } catch (cause) {
      if (ownerRef.current === id) setGarminError(cause instanceof Error ? cause.message : t('Garmin sync failed.'))
    } finally {
      syncingRef.current = null
      setSyncingId(null)
      setSyncKind(null)
    }
  }, [persist, saveGarminState])

  const runCoros = useCallback(async () => {
    const id = ownerRef.current
    const state = corosRef.current
    if (!state || syncingRef.current !== null) return
    syncingRef.current = id
    setSyncingId(id)
    setSyncKind('coros')
    setCorosError(null)
    try {
      await runCorosSync(state, {
        zipDays: zipDaysOf(bundleRef.current.activities),
        known: new Set(
          bundleRef.current.activities
            .filter((activity) => activity.source === 'coros' && (activity.stream?.length ?? 0) > 0)
            .map((activity) => activity.id),
        ),
        add: (batch) =>
          persist({
            activities: mergeActivities(bundleRef.current.activities, withUpdatedAt(batch)),
            report: bundleRef.current.report,
          }),
        saveState: (next) => saveCorosState(id, next),
      })
      if (corosRef.current) {
        try {
          await mirrorCoros(corosRef.current)
        } catch {
          /* progress is local; account mirror retries on next manual sync */
        }
      }
      notifyBundleChanged()
    } catch (cause) {
      if (ownerRef.current === id) {
        setCorosError(cause instanceof Error ? cause.message : 'COROS sync failed.')
        if (cause && typeof cause === 'object' && 'resetToken' in cause && (cause as { resetToken?: boolean }).resetToken) {
          corosRef.current = null
          setCoros(null)
          await clearCoros(id)
          try {
            await mirrorCoros(null)
          } catch {
            /* ignore */
          }
        }
      }
    } finally {
      syncingRef.current = null
      setSyncingId(null)
      setSyncKind(null)
    }
  }, [persist, saveCorosState])

  const runGarminRef = useRef(runGarmin)
  runGarminRef.current = runGarmin
  const runCorosRef = useRef(runCoros)
  runCorosRef.current = runCoros

  // The bundle follows the active profile. Switching profile loads that profile's activities.
  useEffect(() => {
    let cancelled = false
    bundleRef.current = { activities: [], report: null }
    setActivities([])
    setReport(null)
    setError(null)
    loadBundle(bundleKey)
      .then((bundle) => {
        if (cancelled) return
        bundleRef.current = {
          activities: (bundle?.activities ?? []).map(normalizeActivity),
          report: bundle?.report ?? null,
        }
        setActivities(bundleRef.current.activities)
        setReport(bundleRef.current.report)
      })
      .catch(() => {
        if (!cancelled) setError(t('Saved sessions could not be opened. You can import the zip again.'))
      })
      .finally(() => {
        if (!cancelled) setReady(true)
      })
    return () => {
      cancelled = true
    }
  }, [bundleKey])

  // Connector logins load once per owner after activities are ready. Watch sync runs on open
  // (and later only from Connect / Sync now) — not on every account push.
  useEffect(() => {
    ownerRef.current = connectorOwner
    garminRef.current = null
    corosRef.current = null
    setGarmin(null)
    setCoros(null)
    setGarminError(null)
    setCorosError(null)
    if (!ready) return
    let cancelled = false
    void Promise.all([loadGarmin(connectorOwner), loadCoros(connectorOwner)])
      .then(([garminState, corosState]) => {
        if (cancelled) return
        if (garminState) {
          garminRef.current = garminState
          setGarmin(garminState)
        }
        if (corosState) {
          corosRef.current = corosState
          setCoros(corosState)
        }
        if (garminState) void runGarminRef.current().then(() => {
          if (corosRef.current) void runCorosRef.current()
        })
        else if (corosState) void runCorosRef.current()
      })
      .catch(() => {
        if (!cancelled) setGarminError(t('A saved connector login could not be opened.'))
      })
    return () => {
      cancelled = true
    }
  }, [connectorOwner, ready])

  /** Rows of the bundle that a set of incoming rows does not replace: watch rows on days the incoming zip rows do not cover. */
  const keptWatch = (incoming: Activity[], replaceHistory = false) => {
    const zipDays = zipDaysOf(incoming)
    const ids = new Set(incoming.map((activity) => activity.id))
    // Replacing the history also drops the rows of an earlier Garmin export; only the live sync survives.
    const keeps = replaceHistory ? isLiveRow : isWatchRow
    return bundleRef.current.activities.filter((activity) => {
      if (activity.source === 'manual' && !ids.has(activity.id)) return true
      if (!keeps(activity) || ids.has(activity.id)) return false
      const day = localDayKey(activity.date)
      return day !== null && !zipDays.has(day)
    })
  }

  const loadArchive = useCallback(
    async (archive: AppArchive, mode: 'merge' | 'replace' = 'replace') => {
      if (mode === 'merge') {
        await persist({ activities: mergeActivities(bundleRef.current.activities, archive.activities), report: bundleRef.current.report ?? archive.report }, false)
        return
      }
      await persist({ activities: [...archive.activities, ...keptWatch(archive.activities)], report: archive.report }, false)
    },
    [persist],
  )

  /** A Strava zip replaces the activities of the active profile. Watch rows survive only on days the zip does not cover. */
  const importStrava = useCallback(
    async (file: File, replaceHistory: boolean) => {
      const result = await readStravaZip(file, setProgress, 'zip')
      await persist({ activities: [...result.activities, ...keptWatch(result.activities, replaceHistory)], report: result.report })
      onUserRef.current?.(result.user)
    },
    [persist],
  )

  /** A Garmin export adds its sessions to the ones here. Days a Strava zip covers are skipped, like in the live sync. */
  const importGarmin = useCallback(
    async (zip: JSZip, replaceHistory: boolean) => {
      const result = await readGarminZip(zip, setProgress)
      // Replacing starts from the live rows only, so the old history cannot block the days of the new one.
      const base = replaceHistory ? bundleRef.current.activities.filter((activity) => isLiveRow(activity) || activity.source === 'manual') : bundleRef.current.activities
      const zipDays = zipDaysOf(base)
      const added = result.activities.filter((activity) => {
        const day = localDayKey(activity.date)
        return day === null || !zipDays.has(day)
      })
      await persist({ activities: mergeActivities(base, added), report: replaceHistory ? result.report : bundleRef.current.report ?? result.report })
      onUserRef.current?.(result.user)
    },
    [persist],
  )

  /** Resolves true when the zip was imported, false when it was refused (the reason is in `error`). */
  const importFile = useCallback(
    async (file: File | undefined, opts?: { replace?: boolean }): Promise<boolean> => {
      if (!file) return false
      const replaceHistory = opts?.replace === true
      if (!file.name.toLowerCase().endsWith('.zip')) {
        setError(t('Choose a Strava or Garmin export .zip file.'))
        return false
      }
      setError(null)
      setProgress({ done: 0, total: 1, label: t('Opening zip') })
      try {
        const zip = await JSZip.loadAsync(file)
        await (isGarminZip(zip) ? importGarmin(zip, replaceHistory) : importStrava(file, replaceHistory))
        return true
      } catch (cause: unknown) {
        setError(cause instanceof Error ? cause.message : t('The zip could not be read.'))
        return false
      } finally {
        setProgress(null)
      }
    },
    [importGarmin, importStrava],
  )

  const clear = useCallback(async () => {
    await Promise.all([clearBundle(bundleKeyRef.current), clearZip(bundleKeyRef.current)])
    bundleRef.current = { activities: [], report: null }
    setActivities([])
    setReport(null)
    setError(null)
    const id = ownerRef.current
    void loadGarmin(id).then((state) => {
      if (state) return saveGarminState(id, { ...state, newestDay: null, oldestDay: null, historyComplete: false, lastSync: null })
    })
    void loadCoros(id).then((state) => {
      if (state) return saveCorosState(id, { ...state, newestDay: null, oldestDay: null, historyComplete: false, lastSync: null })
    })
  }, [saveGarminState, saveCorosState])

  const connectGarmin = useCallback(
    async (apiKey: string) => {
      if (loadActingAs()) return
      const trimmed = apiKey.trim()
      if (!trimmed) throw new Error(t('Paste the Personal API key from Garmin Connect.'))
      const id = ownerRef.current
      // Must clear before save — otherwise a prior Disconnect leaves the id in droppedRef
      // and saveGarminState no-ops (key never lands in IndexedDB or the account store).
      droppedRef.current.delete(id)
      const state = await createGarminState(trimmed, id)
      await saveGarminState(id, state, true)
      if (ownerRef.current !== id) return
      setGarminError(null)
      void runGarmin()
    },
    [runGarmin, saveGarminState],
  )

  const disconnectGarmin = useCallback(async () => {
    if (loadActingAs()) return
    const id = ownerRef.current
    droppedRef.current.add(id)
    garminRef.current = null
    setGarmin(null)
    setGarminError(null)
    clearGarminSession(id)
    await clearGarmin(id)
    await mirrorGarmin(null)
  }, [])

  const refreshFromGarmin = useCallback(
    async (id: string) => {
      const state = garminRef.current
      const activity = bundleRef.current.activities.find((item) => item.id === id)
      if (!state || !activity) return false
      const next = await refreshGarminActivity(state, ownerRef.current, activity)
      if (!next) return false
      const [stamped] = withUpdatedAt([next])
      await persist({ activities: bundleRef.current.activities.map((item) => (item.id === id ? stamped : item)), report: bundleRef.current.report })
      notifyBundleChanged()
      return true
    },
    [persist],
  )

  const refreshFromWatch = useCallback(
    async (id: string) => {
      const activity = bundleRef.current.activities.find((item) => item.id === id)
      if (!activity) return false
      if (activity.source === 'garmin' || activity.source === 'garmin-export' || activity.id.startsWith('garmin:')) {
        return refreshFromGarmin(id)
      }
      if (activity.source === 'coros' || activity.id.startsWith('coros:')) {
        const state = corosRef.current
        if (!state) return false
        const next = await refreshCorosActivity(state, activity)
        if (!next) return false
        const [stamped] = withUpdatedAt([next])
        await persist({ activities: bundleRef.current.activities.map((item) => (item.id === id ? stamped : item)), report: bundleRef.current.report })
        notifyBundleChanged()
        return true
      }
      return false
    },
    [persist, refreshFromGarmin],
  )

  const connectCoros = useCallback(async () => {
    if (loadActingAs()) return
    setCorosError(null)
    await beginCorosConnect()
  }, [])

  const completeCorosOAuth = useCallback(
    async (params: URLSearchParams) => {
      const id = ownerRef.current
      droppedCorosRef.current.delete(id)
      const state = await finishCorosConnect(params)
      await saveCorosState(id, state, true)
      if (ownerRef.current !== id) return
      setCorosError(null)
      void runCoros()
    },
    [runCoros, saveCorosState],
  )

  const disconnectCoros = useCallback(async () => {
    if (loadActingAs()) return
    const id = ownerRef.current
    droppedCorosRef.current.add(id)
    corosRef.current = null
    setCoros(null)
    setCorosError(null)
    await clearCoros(id)
    await mirrorCoros(null)
  }, [])

  const hydrateConnectors = useCallback(
    async (remote: { garmin: GarminState | null; coros: CorosState | null }) => {
      const id = ownerRef.current
      let startGarmin = false
      let startCoros = false

      const hadGarmin = Boolean(garminRef.current)
      const mergedGarmin = mergeGarminState(garminRef.current, remote.garmin)
      if (mergedGarmin) {
        droppedRef.current.delete(id)
        await saveGarmin(mergedGarmin, id)
        if (ownerRef.current === id) {
          garminRef.current = mergedGarmin
          setGarmin(mergedGarmin)
          // Keep a prior sync error visible only when we did not just restore a login.
          if (!hadGarmin) setGarminError(null)
          // Catch-up on restore if history was incomplete, or when coaching an athlete (to fetch her latest runs).
          if (!hadGarmin && (!mergedGarmin.historyComplete || loadActingAs())) startGarmin = true
        }
        if (!remote.garmin || remote.garmin.apiKey !== mergedGarmin.apiKey || (mergedGarmin.lastSync || '') > (remote.garmin.lastSync || '')) {
          try {
            await mirrorGarmin(mergedGarmin)
          } catch {
            /* keep local; Connect shows errors */
          }
        }
      }

      const hadCoros = Boolean(corosRef.current)
      const mergedCoros = mergeCorosState(corosRef.current, remote.coros)
      if (mergedCoros) {
        droppedCorosRef.current.delete(id)
        await saveCoros(mergedCoros, id)
        if (ownerRef.current === id) {
          corosRef.current = mergedCoros
          setCoros(mergedCoros)
          if (!hadCoros) setCorosError(null)
          if (!hadCoros && (!mergedCoros.historyComplete || loadActingAs())) startCoros = true
        }
        if (!remote.coros || (mergedCoros.lastSync || '') > (remote.coros.lastSync || '')) {
          try {
            await mirrorCoros(mergedCoros)
          } catch {
            /* keep local */
          }
        }
      }

      if (startGarmin) void runGarminRef.current().then(() => {
        if (startCoros && corosRef.current) void runCorosRef.current()
      })
      else if (startCoros) void runCorosRef.current()
    },
    [],
  )

  const saveConnectors = useCallback(async () => {
    if (connectorWritesOff()) return
    const remote = await api.fetchCredentials()
    const garminState = mergeGarminState(garminRef.current, remote.garmin)
    if (garminState && JSON.stringify(garminState) !== JSON.stringify(remote.garmin)) await mirrorGarmin(garminState)
    const corosState = mergeCorosState(corosRef.current, remote.coros)
    if (corosState && JSON.stringify(corosState) !== JSON.stringify(remote.coros)) await mirrorCoros(corosState)
  }, [])

  const recordActivity = useCallback(
    async (activity: Activity) => {
      const stamped = { ...activity, updatedAt: new Date().toISOString() }
      const rest = bundleRef.current.activities.filter((item) => item.id !== stamped.id)
      await persist({ activities: [...rest, stamped], report: bundleRef.current.report })
      if (!loadToken()) return
      try {
        await api.putActivities([stamped])
      } catch {
        /* the next account sync pushes the row */
      }
    },
    [persist],
  )

  const removeActivity = useCallback(
    async (id: string) => {
      const rest = bundleRef.current.activities.filter((item) => item.id !== id)
      await persist({ activities: rest, report: bundleRef.current.report })
      if (!loadToken()) return
      try {
        await api.deleteActivity(id)
      } catch {
        /* the next account sync drops the row */
      }
    },
    [persist],
  )

  const busy = syncingId !== null

  return (
    <ActivitiesContext.Provider
      value={{
        ready,
        activities,
        report,
        progress,
        error,
        importFile,
        loadArchive,
        snapshot: () => bundleRef.current,
        revision,
        clear,
        garmin,
        garminSyncing: syncingId === connectorOwner && syncKind === 'garmin',
        garminBusy: busy,
        garminError,
        connectGarmin,
        syncGarmin: runGarmin,
        disconnectGarmin,
        refreshFromGarmin,
        refreshFromWatch,
        coros,
        corosSyncing: syncingId === connectorOwner && syncKind === 'coros',
        corosBusy: busy,
        corosError,
        connectCoros,
        completeCorosOAuth,
        syncCoros: runCoros,
        disconnectCoros,
        hydrateConnectors,
        saveConnectors,
        recordActivity,
        removeActivity,
      }}
    >
      {children}
    </ActivitiesContext.Provider>
  )
}

export function useActivities(): ActivitiesContextValue {
  const value = useContext(ActivitiesContext)
  if (!value) throw new Error('useActivities must be used inside ActivitiesProvider')
  return value
}
