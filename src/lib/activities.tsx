import JSZip from 'jszip'
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { localDayKey } from './calendar'
import { isGarminRow, mergeActivities, type AppArchive } from './drive/appArchive'
import { connectGarmin as createGarminState, syncGarmin as runGarminSync } from './garmin'
import { isGarminZip, readGarminZip } from './garminArchive'
import { clearBundle, clearGarmin, clearZip, loadBundle, loadGarmin, saveBundle, saveGarmin, type SavedBundle } from './store'
import { t } from './i18n'
import { readStravaZip, type ImportProgress } from './strava'
import type { Activity, GarminState, ImportedUser, ImportReport } from '../types'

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
  /** The active profile is syncing. */
  garminSyncing: boolean
  /** Some profile is syncing. Only one sync runs at a time. */
  garminBusy: boolean
  garminError: string | null
  connectGarmin: (apiKey: string) => Promise<void>
  syncGarmin: () => Promise<void>
  disconnectGarmin: () => Promise<void>
}

const ActivitiesContext = createContext<ActivitiesContextValue | null>(null)

/** Days that have a zip session. Garmin rows (live or from an export) on those days are never loaded or kept. */
function zipDaysOf(activities: Activity[]): Set<string> {
  const days = new Set<string>()
  for (const activity of activities) {
    if (isGarminRow(activity)) continue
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
  const [syncingId, setSyncingId] = useState<string | null>(null)
  const [garminError, setGarminError] = useState<string | null>(null)

  // Refs hold the latest values for async work (sync runs for minutes).
  const bundleRef = useRef<SavedBundle>({ activities: [], report: null })
  const bundleKeyRef = useRef(bundleKey)
  const garminRef = useRef<GarminState | null>(null)
  const profileRef = useRef(profileId)
  const profileIdsRef = useRef(profileIds)
  const syncingRef = useRef<string | null>(null)
  // Profiles whose login was removed while a sync was still running. Their progress is not saved again.
  const droppedRef = useRef(new Set<string>())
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

  const runSync = useCallback(async () => {
    const id = profileRef.current
    const state = garminRef.current
    if (!state || syncingRef.current !== null) return
    syncingRef.current = id
    setSyncingId(id)
    setGarminError(null)
    try {
      await runGarminSync(state, {
        zipDays: zipDaysOf(bundleRef.current.activities),
        // Only live rows count as known: a row from a Garmin export with the same id is replaced by the live one.
        known: new Set(bundleRef.current.activities.filter((activity) => activity.source === 'garmin').map((activity) => activity.id)),
        add: (batch) => persist({ activities: mergeActivities(bundleRef.current.activities, batch), report: bundleRef.current.report }),
        saveState: (next) => saveGarminState(id, next),
      })
    } catch (cause) {
      if (profileRef.current === id) setGarminError(cause instanceof Error ? cause.message : t('Garmin sync failed.'))
    } finally {
      syncingRef.current = null
      setSyncingId(null)
    }
  }, [persist, saveGarminState])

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

  // The Garmin login follows the profile. It loads after the activities, so a sync sees what is already known.
  useEffect(() => {
    profileRef.current = profileId
    garminRef.current = null
    setGarmin(null)
    setGarminError(null)
    if (!ready) return
    let cancelled = false
    loadGarmin(profileId)
      .then((state) => {
        if (cancelled || !state) return
        garminRef.current = state
        setGarmin(state)
        void runSync()
      })
      .catch(() => {
        if (!cancelled) setGarminError(t('The saved Garmin login could not be opened.'))
      })
    return () => {
      cancelled = true
    }
  }, [profileId, ready, runSync])

  /** Rows of the bundle that a set of incoming rows does not replace: Garmin rows on days the incoming zip rows do not cover. */
  const keptGarmin = (incoming: Activity[]) => {
    const zipDays = zipDaysOf(incoming)
    const ids = new Set(incoming.map((activity) => activity.id))
    return bundleRef.current.activities.filter((activity) => {
      if (!isGarminRow(activity) || ids.has(activity.id)) return false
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
      await persist({ activities: [...archive.activities, ...keptGarmin(archive.activities)], report: archive.report }, false)
    },
    [persist],
  )

  /** A Strava zip replaces the activities of the active profile. Garmin rows survive only on days the zip does not cover. */
  const importStrava = useCallback(
    async (file: File) => {
      const result = await readStravaZip(file, setProgress, 'zip')
      await persist({ activities: [...result.activities, ...keptGarmin(result.activities)], report: result.report })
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
    // Garmin progress describes the bundle that was just removed; every profile starts its history over.
    for (const id of profileIdsRef.current) {
      void loadGarmin(id).then((state) => {
        if (state) return saveGarminState(id, { ...state, newestDay: null, oldestDay: null, historyComplete: false, lastSync: null })
      })
    }
  }, [saveGarminState])

  const connectGarmin = useCallback(
    async (apiKey: string) => {
      const trimmed = apiKey.trim()
      if (!trimmed) throw new Error(t('Paste the Personal API key from Garmin Connect.'))
      const id = profileRef.current
      const state = await createGarminState(trimmed)
      await saveGarmin(state, id)
      droppedRef.current.delete(id)
      // The login is saved for that profile even if another one is showing by now.
      if (profileRef.current !== id) return
      garminRef.current = state
      setGarmin(state)
      setGarminError(null)
      void runSync()
    },
    [runSync],
  )

  const disconnectGarmin = useCallback(async () => {
    const id = profileRef.current
    droppedRef.current.add(id)
    garminRef.current = null
    setGarmin(null)
    setGarminError(null)
    await clearGarmin(id)
  }, [])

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
        garminSyncing: syncingId === profileId,
        garminBusy: syncingId !== null,
        garminError,
        connectGarmin,
        syncGarmin: runSync,
        disconnectGarmin,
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
