import JSZip from 'jszip'
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { localDayKey } from './calendar'
import { beginCorosConnect, finishCorosConnect, syncCoros as runCorosSync } from './coros'
import { isWatchRow, mergeActivities, type AppArchive } from './drive/appArchive'
import { clearGarminSession, connectGarmin as createGarminState, syncGarmin as runGarminSync } from './garmin'
import { isGarminZip, readGarminZip } from './garminArchive'
import { t } from './i18n'
import { clearBundle, clearCoros, clearGarmin, clearZip, loadBundle, loadCoros, loadGarmin, saveBundle, saveCoros, saveGarmin, type SavedBundle } from './store'
import { readStravaZip, type ImportProgress } from './strava'
import type { Activity, CorosState, GarminState, ImportedUser, ImportReport } from '../types'

type ActivitiesContextValue = {
  ready: boolean
  activities: Activity[]
  report: ImportReport | null
  progress: ImportProgress | null
  error: string | null
  /** Reads a Strava or Garmin export zip into the activities of the active profile. Resolves true when it was imported. */
  importFile: (file: File | undefined) => Promise<boolean>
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
  coros: CorosState | null
  corosSyncing: boolean
  corosBusy: boolean
  corosError: string | null
  connectCoros: () => Promise<void>
  completeCorosOAuth: (params: URLSearchParams) => Promise<void>
  syncCoros: () => Promise<void>
  disconnectCoros: () => Promise<void>
}

const ActivitiesContext = createContext<ActivitiesContextValue | null>(null)

/** Days that have a zip session. Watch connector rows on those days are never loaded or kept. */
function zipDaysOf(activities: Activity[]): Set<string> {
  const days = new Set<string>()
  for (const activity of activities) {
    if (isWatchRow(activity)) continue
    const day = localDayKey(activity.date)
    if (day) days.add(day)
  }
  return days
}

/**
 * Activities of the profile, read from the bundle under `bundleKey`. The Garmin login is kept under
 * `profileId`, which picks the one that is loaded, shown and synced.
 */
export function ActivitiesProvider({
  profileId,
  profileIds,
  bundleKey,
  onUser,
  children,
}: {
  profileId: string
  profileIds: string[]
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
  const profileRef = useRef(profileId)
  const profileIdsRef = useRef(profileIds)
  const syncingRef = useRef<string | null>(null)
  // Profiles whose login was removed while a sync was still running. Their progress is not saved again.
  const droppedRef = useRef(new Set<string>())
  const droppedCorosRef = useRef(new Set<string>())
  profileIdsRef.current = profileIds
  bundleKeyRef.current = bundleKey
  const onUserRef = useRef(onUser)
  onUserRef.current = onUser

  const [revision, setRevision] = useState(0)

  /** `counts` is false for what came from Drive: it is already there, so it must not trigger a write back. */
  const persist = useCallback(async (next: SavedBundle, counts = true) => {
    bundleRef.current = next
    setActivities(next.activities)
    setReport(next.report)
    if (counts) setRevision((value) => value + 1)
    await saveBundle(next, bundleKeyRef.current)
  }, [])

  /** Saves the progress of one profile. The screen only follows it while that profile is the active one. */
  const saveGarminState = useCallback(async (id: string, next: GarminState) => {
    if (droppedRef.current.has(id)) return
    if (profileRef.current === id) {
      garminRef.current = next
      setGarmin(next)
    }
    await saveGarmin(next, id)
  }, [])

  const saveCorosState = useCallback(async (id: string, next: CorosState) => {
    if (droppedCorosRef.current.has(id)) return
    if (profileRef.current === id) {
      corosRef.current = next
      setCoros(next)
    }
    await saveCoros(next, id)
  }, [])

  const runGarmin = useCallback(async () => {
    const id = profileRef.current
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
          add: (batch) => persist({ activities: mergeActivities(bundleRef.current.activities, batch), report: bundleRef.current.report }),
          saveState: (next) => saveGarminState(id, next),
        },
        id,
      )
    } catch (cause) {
      if (profileRef.current === id) setGarminError(cause instanceof Error ? cause.message : t('Garmin sync failed.'))
    } finally {
      syncingRef.current = null
      setSyncingId(null)
      setSyncKind(null)
    }
  }, [persist, saveGarminState])

  const runCoros = useCallback(async () => {
    const id = profileRef.current
    const state = corosRef.current
    if (!state || syncingRef.current !== null) return
    syncingRef.current = id
    setSyncingId(id)
    setSyncKind('coros')
    setCorosError(null)
    try {
      await runCorosSync(state, {
        zipDays: zipDaysOf(bundleRef.current.activities),
        known: new Set(bundleRef.current.activities.filter((activity) => activity.source === 'coros').map((activity) => activity.id)),
        add: (batch) => persist({ activities: mergeActivities(bundleRef.current.activities, batch), report: bundleRef.current.report }),
        saveState: (next) => saveCorosState(id, next),
      })
    } catch (cause) {
      if (profileRef.current === id) {
        setCorosError(cause instanceof Error ? cause.message : 'COROS sync failed.')
        if (cause && typeof cause === 'object' && 'resetToken' in cause && (cause as { resetToken?: boolean }).resetToken) {
          corosRef.current = null
          setCoros(null)
          await clearCoros(id)
        }
      }
    } finally {
      syncingRef.current = null
      setSyncingId(null)
      setSyncKind(null)
    }
  }, [persist, saveCorosState])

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
          activities: (bundle?.activities ?? []).map((activity) => ({ ...activity, stream: activity.stream ?? [] })),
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

  // Connector logins follow the profile. They load after the activities, so a sync sees what is already known.
  useEffect(() => {
    profileRef.current = profileId
    garminRef.current = null
    corosRef.current = null
    setGarmin(null)
    setCoros(null)
    setGarminError(null)
    setCorosError(null)
    if (!ready) return
    let cancelled = false
    void Promise.all([loadGarmin(profileId), loadCoros(profileId)])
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
        if (garminState) void runGarmin().then(() => { if (corosRef.current) void runCoros() })
        else if (corosState) void runCoros()
      })
      .catch(() => {
        if (!cancelled) setGarminError(t('A saved connector login could not be opened.'))
      })
    return () => {
      cancelled = true
    }
  }, [profileId, ready, runGarmin, runCoros])

  /** Rows of the bundle that a set of incoming rows does not replace: watch rows on days the incoming zip rows do not cover. */
  const keptWatch = (incoming: Activity[]) => {
    const zipDays = zipDaysOf(incoming)
    const ids = new Set(incoming.map((activity) => activity.id))
    return bundleRef.current.activities.filter((activity) => {
      if (!isWatchRow(activity) || ids.has(activity.id)) return false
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
    async (file: File) => {
      const result = await readStravaZip(file, setProgress, 'zip')
      await persist({ activities: [...result.activities, ...keptWatch(result.activities)], report: result.report })
      onUserRef.current?.(result.user)
    },
    [persist],
  )

  /** A Garmin export adds its sessions to the ones here. Days a Strava zip covers are skipped, like in the live sync. */
  const importGarmin = useCallback(
    async (zip: JSZip) => {
      const result = await readGarminZip(zip, setProgress)
      const zipDays = zipDaysOf(bundleRef.current.activities)
      const added = result.activities.filter((activity) => {
        const day = localDayKey(activity.date)
        return day === null || !zipDays.has(day)
      })
      await persist({ activities: mergeActivities(bundleRef.current.activities, added), report: bundleRef.current.report ?? result.report })
      onUserRef.current?.(result.user)
    },
    [persist],
  )

  /** Resolves true when the zip was imported, false when it was refused (the reason is in `error`). */
  const importFile = useCallback(
    async (file: File | undefined): Promise<boolean> => {
      if (!file) return false
      if (!file.name.toLowerCase().endsWith('.zip')) {
        setError(t('Choose a Strava or Garmin export .zip file.'))
        return false
      }
      setError(null)
      setProgress({ done: 0, total: 1, label: t('Opening zip') })
      try {
        const zip = await JSZip.loadAsync(file)
        await (isGarminZip(zip) ? importGarmin(zip) : importStrava(file))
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
    for (const id of profileIdsRef.current) {
      void loadGarmin(id).then((state) => {
        if (state) return saveGarminState(id, { ...state, newestDay: null, oldestDay: null, historyComplete: false, lastSync: null })
      })
      void loadCoros(id).then((state) => {
        if (state) return saveCorosState(id, { ...state, newestDay: null, oldestDay: null, historyComplete: false, lastSync: null })
      })
    }
  }, [saveGarminState, saveCorosState])

  const connectGarmin = useCallback(
    async (apiKey: string) => {
      const trimmed = apiKey.trim()
      if (!trimmed) throw new Error(t('Paste the Personal API key from Garmin Connect.'))
      const id = profileRef.current
      const state = await createGarminState(trimmed, id)
      await saveGarmin(state, id)
      droppedRef.current.delete(id)
      if (profileRef.current !== id) return
      garminRef.current = state
      setGarmin(state)
      setGarminError(null)
      void runGarmin()
    },
    [runGarmin],
  )

  const disconnectGarmin = useCallback(async () => {
    const id = profileRef.current
    droppedRef.current.add(id)
    garminRef.current = null
    setGarmin(null)
    setGarminError(null)
    clearGarminSession(id)
    await clearGarmin(id)
  }, [])

  const connectCoros = useCallback(async () => {
    setCorosError(null)
    await beginCorosConnect()
  }, [])

  const completeCorosOAuth = useCallback(
    async (params: URLSearchParams) => {
      const id = profileRef.current
      const state = await finishCorosConnect(params)
      await saveCoros(state, id)
      droppedCorosRef.current.delete(id)
      if (profileRef.current !== id) return
      corosRef.current = state
      setCoros(state)
      setCorosError(null)
      void runCoros()
    },
    [runCoros],
  )

  const disconnectCoros = useCallback(async () => {
    const id = profileRef.current
    droppedCorosRef.current.add(id)
    corosRef.current = null
    setCoros(null)
    setCorosError(null)
    await clearCoros(id)
  }, [])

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
        garminSyncing: syncingId === profileId && syncKind === 'garmin',
        garminBusy: busy,
        garminError,
        connectGarmin,
        syncGarmin: runGarmin,
        disconnectGarmin,
        coros,
        corosSyncing: syncingId === profileId && syncKind === 'coros',
        corosBusy: busy,
        corosError,
        connectCoros,
        completeCorosOAuth,
        syncCoros: runCoros,
        disconnectCoros,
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
