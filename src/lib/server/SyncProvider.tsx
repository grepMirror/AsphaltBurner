import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { useActivities } from '../activities'
import { applySettings, activeProfile, renameProfile, type ProfileBook } from '../profiles'
import { buildDoc } from '../drive/profileDoc'
import { useT } from '../i18n'
import { backendOnline } from '../backend'
import * as api from './api'
import { clearSession, loadToken, loadUser, saveSession, saveProfileVersion, type ServerUser } from './session'
import { CHANGE_EVENT } from '../profileData'
import { BUNDLE_CHANGED } from './events'
import { migrateLocalArchive, syncWithServer } from './sync'

/** Wait for Garmin/COROS batches to finish landing locally, then push activities once. */
const PUSH_DELAY_MS = 2_000
/** HR / planner edits: push profile only (not the whole activity archive). */
const PROFILE_PUSH_MS = 5_000

export type SyncStatus = 'off' | 'syncing' | 'saved' | 'signin' | 'error'

type SyncValue = {
  configured: boolean
  online: boolean | null
  status: SyncStatus
  message: string | null
  user: ServerUser | null
  signedIn: boolean
  lastSyncAt: string | null
  register: (invite: string, username: string, password: string) => Promise<void>
  login: (username: string, password: string) => Promise<void>
  logout: () => Promise<void>
  /** Account sync. Watch connectors are refreshed only when `connectors` is true (login / Sync now). */
  syncNow: (opts?: { connectors?: boolean }) => Promise<void>
  migrateArchive: () => Promise<void>
  createInvite: () => Promise<string>
}

const SyncContext = createContext<SyncValue | null>(null)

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
  const { snapshot, loadArchive, ready, hydrateConnectors } = useActivities()
  const [online, setOnline] = useState<boolean | null>(null)
  const [user, setUser] = useState<ServerUser | null>(() => loadUser())
  const [status, setStatus] = useState<SyncStatus>(() => (loadToken() ? 'signin' : 'off'))
  const [message, setMessage] = useState<string | null>(null)
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null)
  const busy = useRef(false)
  const bookRef = useRef(book)
  bookRef.current = book

  useEffect(() => {
    let cancelled = false
    void backendOnline().then((ok) => {
      if (!cancelled) setOnline(ok)
    })
    return () => {
      cancelled = true
    }
  }, [])

  const pendingPush = useRef(false)

  const syncNow = useCallback(async (opts?: { connectors?: boolean }) => {
    if (!loadToken()) return
    if (busy.current) {
      pendingPush.current = true
      return
    }
    const withConnectors = opts?.connectors !== false
    busy.current = true
    setStatus('syncing')
    setMessage(null)
    try {
      const profile = activeProfile(bookRef.current)
      const outcome = await syncWithServer({
        profileId: profile.id,
        profile,
        bundle: snapshot(),
        replaceLocalActivities: async (activities, report) => {
          await loadArchive({ schema: 1, updatedAt: new Date().toISOString(), source: 'strava', activities, report }, 'replace')
        },
        onBookSettings: (settings) => {
          const account = loadUser()
          const next = applySettings(bookRef.current, profile.id, settings, settings.settingsAt || new Date().toISOString())
          // Signed in: display name is always the account username.
          onBook(account ? renameProfile(next, profile.id, account.username) : next, true)
        },
        accountUsername: loadUser()?.username ?? null,
      })
      const account = loadUser()
      if (account) {
        const active = activeProfile(bookRef.current)
        if (active.name !== account.username) {
          onBook(renameProfile(bookRef.current, active.id, account.username, { touchSettings: false }), true)
        }
      }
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
      const text = /failed to fetch|networkerror|load failed/i.test(raw)
        ? t('Could not reach the server. Check your connection and try Sync again.')
        : raw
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
      if (pendingPush.current) {
        pendingPush.current = false
        void syncNow({ connectors: false })
      }
    }
  }, [hydrateConnectors, loadArchive, onBook, onPulled, snapshot, t])

  useEffect(() => {
    if (!user) return
    const active = activeProfile(bookRef.current)
    if (active.name !== user.username) {
      onBook(renameProfile(bookRef.current, active.id, user.username, { touchSettings: false }), true)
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
    let timer: ReturnType<typeof setTimeout> | undefined
    const onBundleChanged = () => {
      window.clearTimeout(timer)
      timer = setTimeout(() => {
        void syncNow({ connectors: false })
      }, PUSH_DELAY_MS)
    }
    window.addEventListener(BUNDLE_CHANGED, onBundleChanged)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener(BUNDLE_CHANGED, onBundleChanged)
    }
  }, [user, syncNow])

  // Heart-rate / planner edits: push profile only (debounced). Not a full activity sync, not a loop.
  useEffect(() => {
    if (!user || !loadToken()) return
    let timer: ReturnType<typeof setTimeout> | undefined
    let pushing = false
    const pushProfile = async () => {
      if (!loadToken() || pushing) return
      pushing = true
      try {
        const profile = activeProfile(bookRef.current)
        const doc = buildDoc(profile.id, profile, new Date().toISOString())
        if (user.username) doc.settings.name = user.username
        const saved = await api.putProfile(doc)
        saveProfileVersion(saved.meta.profileVersion)
      } catch {
        /* next edit or Sync now retries */
      } finally {
        pushing = false
      }
    }
    const onProfileChanged = () => {
      window.clearTimeout(timer)
      timer = setTimeout(() => {
        void pushProfile()
      }, PROFILE_PUSH_MS)
    }
    window.addEventListener(CHANGE_EVENT, onProfileChanged)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener(CHANGE_EVENT, onProfileChanged)
    }
  }, [user])

  const applyAccountName = (username: string) => {
    const active = activeProfile(bookRef.current)
    // Do not bump settingsAt — that would let default HR beat the server after reconnect.
    if (active.name !== username) onBook(renameProfile(bookRef.current, active.id, username, { touchSettings: false }), true)
  }

  const register = async (invite: string, username: string, password: string) => {
    setStatus('syncing')
    setMessage(null)
    try {
      const session = await api.register(invite, username, password)
      saveSession(session.token, session.user)
      setUser(session.user)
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
      saveSession(session.token, session.user)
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

  const logout = async () => {
    try {
      await api.logout()
    } finally {
      clearSession()
      setUser(null)
      setStatus('off')
      setMessage(null)
      setLastSyncAt(null)
    }
  }

  const migrateArchive = async () => {
    if (!loadToken() || busy.current) return
    busy.current = true
    setStatus('syncing')
    setMessage(null)
    try {
      const result = await migrateLocalArchive(snapshot())
      setMessage(t('Imported {count} activities to the server', { count: result.written }))
      busy.current = false
      await syncNow()
    } catch (cause) {
      setStatus('error')
      setMessage(cause instanceof Error ? cause.message : t('Import failed'))
      busy.current = false
    }
  }

  const createInvite = async () => {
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
    lastSyncAt,
    register,
    login,
    logout,
    syncNow,
    migrateArchive,
    createInvite,
  }

  return <SyncContext.Provider value={value}>{children}</SyncContext.Provider>
}
