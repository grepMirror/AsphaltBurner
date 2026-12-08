import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { useActivities } from '../activities'
import { applySettings, activeProfile, renameProfile, type ProfileBook } from '../profiles'
import { useT } from '../i18n'
import { backendOnline } from '../backend'
import * as api from './api'
import { clearActingAs, clearOnboarding, clearSession, loadActingAs, loadOnboarding, loadToken, loadUser, localOwner, markOnboarding, rememberOwner, saveActingAs, saveActivitiesWatermark, saveSession, saveProfileVersion, syncOwner, type ServerUser } from './session'
import { CHANGE_EVENT } from '../profileData'
import { PENDING_WIPE_KEY, lockLocalWrites, ownedByOther, saveOwner } from '../localWipe'
import { wipeDevice } from '../store'
import { BUNDLE_CHANGED } from './events'
import { runLogout, type LogoutResult } from './logoutFlow'
import { applyDoc } from '../drive/profileDoc'
import { mergeProfile, migrateLocalArchive, saveAllActivities, syncWithServer } from './sync'

/** Wait for Garmin/COROS batches to finish landing locally, then push activities once. */
const PUSH_DELAY_MS = 2_000
/** HR / planner edits: push profile only (not the whole activity archive). */
const PROFILE_PUSH_MS = 5_000
/** How long a logout waits for a sync already running before giving up. */
const IDLE_WAIT_MS = 120_000

function isNetworkError(raw: string): boolean {
  return /failed to fetch|networkerror|load failed/i.test(raw)
}

export type SyncStatus = 'off' | 'syncing' | 'saved' | 'signin' | 'error'

type SyncValue = {
  configured: boolean
  online: boolean | null
  status: SyncStatus
  message: string | null
  user: ServerUser | null
  signedIn: boolean
  /** The athlete this device acts for (a coach's view), or null on the signed-in account. */
  actingAs: ServerUser | null
  /**
   * Switches the device to `athlete` (acting) or back to the signed-in account (null). Saves the current
   * copy first, then wipes and reloads. Resolves with an error message, or null when it started.
   */
  switchAccount: (athlete: ServerUser | null) => Promise<string | null>
  lastSyncAt: string | null
  register: (invite: string, username: string, password: string) => Promise<void>
  login: (username: string, password: string) => Promise<void>
  /**
   * Saves everything to the account, then wipes this device and reloads the page. When the save fails
   * nothing is wiped and the result says so; `force` wipes without saving.
   */
  logout: (opts?: { force?: boolean }) => Promise<LogoutResult>
  /** Account sync. Watch connectors are refreshed only when `connectors` is true (login / Sync now). */
  syncNow: (opts?: { connectors?: boolean }) => Promise<void>
  /**
   * Uploads the zip history of this device to the account. With `replace` the history already on the
   * server is removed first. Resolves with an error message, or null when it worked.
   */
  migrateArchive: (opts?: { replace?: boolean }) => Promise<string | null>
  /** Erases everything the account stored on the server: activities, profile and connector logins. Throws on failure. */
  eraseAccountData: () => Promise<void>
  /** Whether the server holds imported-zip history. Null until known, or on a server that does not say. */
  archiveOnServer: boolean | null
  /** Set while the history of the account is loaded onto an empty device. */
  restoring: { done: number; total: number } | null
  createInvite: () => Promise<string>
  /** Probes the backend again (the auth gate's Retry). */
  checkOnline: () => Promise<void>
  /** True right after a sign-up, until the welcome is dismissed. */
  onboarding: boolean
  dismissOnboarding: () => void
}

const SyncContext = createContext<SyncValue | null>(null)

/**
 * Wipes this device and reloads it on `athlete` (acting) or on the signed-in account (null). The login
 * is kept: the wipe removes it, so it is written back first. Callers stop the background pushes beforehand.
 */
async function reloadOnAccount(athlete: ServerUser | null): Promise<void> {
  const token = loadToken()
  const account = loadUser()
  lockLocalWrites()
  await wipeDevice()
  if (token && account) saveSession(token, account)
  if (athlete) {
    saveActingAs(athlete)
    saveOwner(localStorage, athlete.id)
  } else {
    clearActingAs()
  }
  window.location.reload()
}

export function useSync(): SyncValue {
  const value = useContext(SyncContext)
  if (!value) throw new Error('useSync must be used inside SyncProvider')
  return value
}

type Props = {
  book: ProfileBook
  onBook: (book: ProfileBook, silent?: boolean) => void
  onPulled: () => void
  children: ReactNode
}

export function SyncProvider({ book, onBook, onPulled, children }: Props) {
  const t = useT()
  const { snapshot, loadArchive, ready, hydrateConnectors, saveConnectors } = useActivities()
  const [online, setOnline] = useState<boolean | null>(null)
  const [user, setUser] = useState<ServerUser | null>(() => loadUser())
  const [onboarding, setOnboarding] = useState<boolean>(() => loadOnboarding())
  const [status, setStatus] = useState<SyncStatus>(() => (loadToken() ? 'signin' : 'off'))
  const [message, setMessage] = useState<string | null>(null)
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null)
  const [archiveOnServer, setArchiveOnServer] = useState<boolean | null>(null)
  const [restoring, setRestoring] = useState<{ done: number; total: number } | null>(null)
  const busy = useRef(false)
  const bookRef = useRef(book)
  bookRef.current = book
  const onBookRef = useRef(onBook)
  onBookRef.current = onBook

  const checkOnline = useCallback(async () => {
    setOnline(null)
    setOnline(await backendOnline())
  }, [])

  useEffect(() => {
    void checkOnline()
  }, [checkOnline])

  const pendingPush = useRef(false)
  /** Set while a logout saves and wipes: background pushes must not start or write anymore. */
  const closing = useRef(false)
  const bundleTimer = useRef<ReturnType<typeof setTimeout>>()
  const profileTimer = useRef<ReturnType<typeof setTimeout>>()

  // A wipe started in another tab: stop writing here and reload, or this tab would put its copy back.
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== PENDING_WIPE_KEY || event.newValue === null) return
      closing.current = true
      lockLocalWrites()
      window.location.reload()
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  /** Remembers whether the server holds zip history, from the counters it just answered with. */
  const noteServerMeta = useCallback((meta: api.ServerMeta) => {
    setArchiveOnServer(typeof meta.archiveCount === 'number' ? meta.archiveCount > 0 : null)
  }, [])

  /** Pull then push activities and profile. Throws on failure; callers own `busy` and the status. */
  const runSync = useCallback(async () => {
    const profile = activeProfile(bookRef.current)
    const outcome = await syncWithServer({
      profileId: profile.id,
      profile,
      bundle: snapshot(),
      replaceLocalActivities: async (activities, report) => {
        await loadArchive({ schema: 1, updatedAt: new Date().toISOString(), source: 'strava', activities, report }, 'replace')
      },
      onBookSettings: (settings) => {
        const account = syncOwner()
        const next = applySettings(bookRef.current, profile.id, settings, settings.settingsAt || new Date().toISOString())
        // Signed in: display name is always the account username.
        onBook(account ? renameProfile(next, profile.id, account.username) : next, true)
      },
      accountUsername: syncOwner()?.username ?? null,
      onRestore: setRestoring,
      readOnlyActivities: Boolean(loadActingAs()),
    })
    noteServerMeta(outcome.meta)
    const account = syncOwner()
    if (account) {
      const active = activeProfile(bookRef.current)
      if (active.name !== account.username) {
        onBook(renameProfile(bookRef.current, active.id, account.username, { touchSettings: false }), true)
      }
    }
    return outcome
  }, [loadArchive, noteServerMeta, onBook, snapshot])

  const syncNow = useCallback(async (opts?: { connectors?: boolean }) => {
    if (!loadToken() || closing.current) return
    if (busy.current) {
      pendingPush.current = true
      return
    }
    const withConnectors = opts?.connectors !== false
    busy.current = true
    setStatus('syncing')
    setMessage(null)
    try {
      const outcome = await runSync()
      // Background activity pushes must not re-hydrate / re-start Garmin or COROS.
      if (withConnectors) {
        try {
          const credentials = await api.fetchCredentials()
          await hydrateConnectors(credentials)
        } catch {
          /* activities/profile already synced; connectors retry next time */
        }
      }
      setLastSyncAt(new Date().toISOString())
      setStatus('saved')
      setMessage(
        t('Synced · pulled {pulled}, pushed {pushed}', {
          pulled: outcome.activitiesPulled,
          pushed: outcome.activitiesPushed,
        }),
      )
      if (outcome.profileChanged || outcome.activitiesPulled) onPulled()
    } catch (cause) {
      const raw = cause instanceof Error ? cause.message : t('Sync failed')
      const text = isNetworkError(raw) ? t('Could not reach the server. Check your connection and try Sync again.') : raw
      // The athlete took the access back: this device's copy of the athlete goes, the own account comes back.
      if (/share revoked/i.test(raw)) {
        closing.current = true
        await reloadOnAccount(null)
        return
      }
      if (/unauthorized|credentials/i.test(raw)) {
        clearSession()
        setUser(null)
        setStatus('signin')
      } else {
        setStatus('error')
      }
      setMessage(text)
    } finally {
      busy.current = false
      setRestoring(null)
      if (pendingPush.current) {
        pendingPush.current = false
        void syncNow({ connectors: false })
      }
    }
  }, [hydrateConnectors, onPulled, runSync, t])

  useEffect(() => {
    if (!user) return
    // Sessions saved before the owner was kept: record it now, so an expired session still knows whose data this is.
    rememberOwner(user.id)
    // While acting, the profile carries the athlete's name, not the coach's.
    const name = (syncOwner() ?? user).username
    const active = activeProfile(bookRef.current)
    if (active.name !== name) {
      onBook(renameProfile(bookRef.current, active.id, name, { touchSettings: false }), true)
    }
  }, [user?.id, user?.username, onBook])

  useEffect(() => {
    if (!ready || !loadToken() || !user) return
    void syncNow({ connectors: true })
    // First open only for this mount / login.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, user?.id])

  // After Garmin/COROS updates IndexedDB, push activities once — do not re-run watch sync.
  useEffect(() => {
    if (!user || !loadToken()) return
    const onBundleChanged = () => {
      window.clearTimeout(bundleTimer.current)
      if (closing.current) return
      bundleTimer.current = setTimeout(() => {
        void syncNow({ connectors: false })
      }, PUSH_DELAY_MS)
    }
    window.addEventListener(BUNDLE_CHANGED, onBundleChanged)
    return () => {
      window.clearTimeout(bundleTimer.current)
      window.removeEventListener(BUNDLE_CHANGED, onBundleChanged)
    }
  }, [user, syncNow])

  // Heart-rate / planner edits: push profile only (debounced). Not a full activity sync, not a loop.
  useEffect(() => {
    if (!user || !loadToken()) return
    let pushing = false
    const pushProfile = async () => {
      if (!loadToken() || pushing || closing.current) return
      pushing = true
      try {
        // Merge before the put: the account copy may hold the other side's planner or HR edits.
        const profile = activeProfile(bookRef.current)
        const result = await mergeProfile({ profileId: profile.id, profile, accountUsername: syncOwner()?.username ?? null, freshSession: false })
        if (result.doc && result.changed) {
          applyDoc(profile.id, result.doc)
          const account = syncOwner()
          const next = applySettings(bookRef.current, profile.id, result.doc.settings, result.doc.settings.settingsAt || new Date().toISOString())
          onBookRef.current(account ? renameProfile(next, profile.id, account.username) : next, true)
          onPulled()
        }
      } catch {
        /* next edit or Sync now retries */
      } finally {
        pushing = false
      }
    }
    const onProfileChanged = () => {
      window.clearTimeout(profileTimer.current)
      if (closing.current) return
      profileTimer.current = setTimeout(() => {
        void pushProfile()
      }, PROFILE_PUSH_MS)
    }
    window.addEventListener(CHANGE_EVENT, onProfileChanged)
    return () => {
      window.clearTimeout(profileTimer.current)
      window.removeEventListener(CHANGE_EVENT, onProfileChanged)
    }
  }, [user])

  // Coach and athlete both edit the planner: pull the other side's changes when the tab is shown again.
  useEffect(() => {
    if (!user) return
    const onVisible = () => {
      if (document.visibilityState === 'visible' && loadToken()) void syncNow({ connectors: false })
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [user, syncNow])

  const applyAccountName = (username: string) => {
    const active = activeProfile(bookRef.current)
    // Do not bump settingsAt — that would let default HR beat the server after reconnect.
    if (active.name !== username) onBook(renameProfile(bookRef.current, active.id, username, { touchSettings: false }), true)
  }

  /**
   * Local data left by another account (its session expired without a logout) is wiped before this
   * account is used, then the page reloads and does a full pull. Pass `forceWipe` on sign-up so a
   * brand-new account always starts with a clean device. Resolves false when a wipe + reload runs.
   */
  const adoptSession = async (
    session: api.AuthResult,
    opts?: { forceWipe?: boolean; onBeforeReload?: () => void },
  ): Promise<boolean> => {
    if (!opts?.forceWipe && !ownedByOther(localOwner(), session.user.id)) {
      saveSession(session.token, session.user)
      return true
    }
    closing.current = true
    window.clearTimeout(bundleTimer.current)
    window.clearTimeout(profileTimer.current)
    lockLocalWrites()
    await wipeDevice()
    saveSession(session.token, session.user)
    opts?.onBeforeReload?.()
    window.location.reload()
    return false
  }

  const register = async (invite: string, username: string, password: string) => {
    setStatus('syncing')
    setMessage(null)
    try {
      const session = await api.register(invite, username, password)
      // A new account always starts clean: wipe all local data, keep the new session + welcome flag, and reload.
      if (!(await adoptSession(session, { forceWipe: true, onBeforeReload: markOnboarding }))) return
      setUser(session.user)
      setOnboarding(true)
      applyAccountName(session.user.username)
      setMessage(t('Account created'))
      // syncNow runs from the user?.id effect; keep status as syncing until then.
    } catch (cause) {
      setStatus('error')
      setMessage(cause instanceof Error ? cause.message : t('Register failed'))
      throw cause
    }
  }

  const login = async (username: string, password: string) => {
    setStatus('syncing')
    setMessage(null)
    try {
      const session = await api.login(username, password)
      if (!(await adoptSession(session))) return
      setUser(session.user)
      applyAccountName(session.user.username)
      setMessage(t('Signed in'))
      // Full pull is triggered by the user?.id effect (cursors were cleared on logout).
    } catch (cause) {
      setStatus('error')
      setMessage(cause instanceof Error ? cause.message : t('Login failed'))
      throw cause
    }
  }

  const waitIdle = async () => {
    const until = Date.now() + IDLE_WAIT_MS
    while (busy.current) {
      if (Date.now() > until) throw new Error(t('A sync is still running. Try again in a moment.'))
      await new Promise((resolve) => setTimeout(resolve, 200))
    }
  }

  /** Final save before a logout wipe: full sync, every local activity, then the connector logins. */
  const saveEverything = async () => {
    if (!loadToken()) throw new Error(t('You are not signed in.'))
    await waitIdle()
    busy.current = true
    setStatus('syncing')
    setMessage(t('Saving your data before logging out…'))
    try {
      await runSync()
      // Acting as an athlete: only the profile is saved. Their activities and connector logins stay theirs.
      if (!loadActingAs()) {
        await saveAllActivities(snapshot())
        await saveConnectors()
      }
    } finally {
      busy.current = false
    }
  }

  /** Same save as a logout (the athlete's copy is only pulled and profile-saved), then the other copy is loaded. */
  const switchAccount = async (athlete: ServerUser | null): Promise<string | null> => {
    if (!loadToken() || closing.current) return t('You are not signed in.')
    closing.current = true
    window.clearTimeout(bundleTimer.current)
    window.clearTimeout(profileTimer.current)
    try {
      await saveEverything()
    } catch (cause) {
      closing.current = false
      const raw = cause instanceof Error ? cause.message : t('Sync failed')
      const text = isNetworkError(raw) ? t('Could not reach the server. Check your connection and try Sync again.') : raw
      setStatus('error')
      setMessage(text)
      return text
    }
    await reloadOnAccount(athlete)
    return null
  }

  const dismissOnboarding = () => {
    clearOnboarding()
    setOnboarding(false)
  }

  const logout = async (opts?: { force?: boolean }): Promise<LogoutResult> => {
    clearOnboarding()
    setOnboarding(false)
    const result = await runLogout(
      {
        pause: () => {
          closing.current = true
          pendingPush.current = false
          window.clearTimeout(bundleTimer.current)
          window.clearTimeout(profileTimer.current)
        },
        resume: () => {
          closing.current = false
        },
        save: saveEverything,
        endSession: async () => {
          await api.logout()
        },
        wipe: async () => {
          lockLocalWrites()
          await wipeDevice()
        },
        reload: () => window.location.reload(),
      },
      opts,
    )
    if (result.ok || result.stage !== 'save') return result
    const error = isNetworkError(result.error) ? t('Could not reach the server. Check your connection and try Sync again.') : result.error
    setStatus('error')
    setMessage(error)
    return { ...result, error }
  }

  const migrateArchive = async (opts?: { replace?: boolean }): Promise<string | null> => {
    if (loadActingAs()) return t('Not available while acting as an athlete.')
    if (!loadToken() || closing.current) return t('You are not signed in.')
    if (busy.current) return t('A sync is still running. Try again in a moment.')
    busy.current = true
    setStatus('syncing')
    setMessage(null)
    try {
      // Replacing: the old history leaves the server first, so the new one is all that stays.
      if (opts?.replace) noteServerMeta((await api.deleteArchive()).meta)
      const result = await migrateLocalArchive(snapshot())
      noteServerMeta(result.meta)
      setMessage(t('Imported {count} activities to the server', { count: result.written }))
      busy.current = false
      await syncNow()
      return null
    } catch (cause) {
      const text = cause instanceof Error ? cause.message : t('Import failed')
      setStatus('error')
      setMessage(text)
      busy.current = false
      return text
    }
  }

  const eraseAccountData = async () => {
    if (loadActingAs()) throw new Error(t('Not available while acting as an athlete.'))
    if (!loadToken() || closing.current) throw new Error(t('You are not signed in.'))
    await waitIdle()
    busy.current = true
    setStatus('syncing')
    setMessage(null)
    try {
      noteServerMeta((await api.deleteAllData()).meta)
      // The server starts from zero again: the next sync must not wait for the old cursors.
      saveActivitiesWatermark('')
      saveProfileVersion(0)
      setStatus('saved')
    } catch (cause) {
      setStatus('error')
      throw cause
    } finally {
      busy.current = false
    }
  }

  const createInvite = async () => {
    if (loadActingAs()) throw new Error(t('Not available while acting as an athlete.'))
    const result = await api.createInvite()
    return result.code
  }

  const value: SyncValue = {
    configured: true,
    online,
    status: user ? status : 'off',
    message,
    user,
    signedIn: Boolean(user && loadToken()),
    actingAs: loadActingAs(),
    switchAccount,
    lastSyncAt,
    register,
    login,
    logout,
    syncNow,
    migrateArchive,
    eraseAccountData,
    archiveOnServer,
    restoring,
    createInvite,
    checkOnline,
    onboarding,
    dismissOnboarding,
  }

  return <SyncContext.Provider value={value}>{children}</SyncContext.Provider>
}
