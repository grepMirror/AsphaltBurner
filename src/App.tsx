import { PAGE_BOX } from './components/layout'
import { useEffect, useState, type ReactNode } from 'react'
import { AuthGate } from './components/AuthGate'
import { Brand, Wordmark } from './components/Brand'
import { ProfileModal } from './components/ProfileModal'
import { ConnectorWarning } from './components/ConnectorWarning'
import { WelcomeModal } from './components/WelcomeModal'
import { ActivitiesProvider, useActivities } from './lib/activities'
import { ActivitiesPage } from './pages/ActivitiesPage'
import { CalendarPage } from './pages/CalendarPage'
import { LoadPage } from './pages/LoadPage'
import { PlannerPage } from './pages/PlannerPage'
import { ProfilePage } from './pages/ProfilePage'
import { useT, type Key } from './lib/i18n'
import { activeProfile, connectorOwnerOf, loadProfiles, renameProfile, resetProfile, saveProfiles, updateHr, type ProfileBook } from './lib/profiles'
import { SyncProvider, useSync, type SyncStatus } from './lib/server/SyncProvider'
import { noteChange, removePlannerData } from './lib/profileData'
import { bundleKeyOf, clearBundle, clearCoros, clearGarmin, clearZip } from './lib/store'
import type { ImportedUser } from './types'

/** One profile only. A device that still has several keeps the first and deletes the data of the others. */
function loadSingleProfile(): ProfileBook {
  const book = loadProfiles()
  if (book.profiles.length === 1) return book
  const [first, ...others] = book.profiles
  for (const other of others) {
    removePlannerData(other.id)
    void clearGarmin(other.id)
    void clearCoros(other.id)
    if (other.ownBundle) {
      void clearBundle(bundleKeyOf(other))
      void clearZip(bundleKeyOf(other))
    }
  }
  return saveProfiles({ profiles: [first], activeId: first.id })
}

type PagePath = '/' | '/load' | '/activities' | '/profile' | '/planner' | '/oauth/coros'

const PAGES: { href: Exclude<PagePath, '/oauth/coros'>; label: Key }[] = [
  { href: '/', label: 'Calendar' },
  { href: '/load', label: 'Load' },
  { href: '/planner', label: 'Planner' },
  { href: '/profile', label: 'Profile' },
  { href: '/activities', label: 'Activities' },
]

const siteBase = import.meta.env.BASE_URL.replace(/\/$/, '')

function pageUrl(href: PagePath): string {
  return `${siteBase}${href}`
}

function currentPath(): PagePath {
  let path = window.location.pathname
  if (siteBase && path.startsWith(siteBase)) path = path.slice(siteBase.length)
  path = path.replace(/\/+$/, '') || '/'
  if (path === '/oauth/coros') return '/oauth/coros'
  if (path === '/load' || path === '/activities' || path === '/profile' || path === '/planner') return path
  return '/'
}

export function App() {
  const [path, setPath] = useState(currentPath)

  useEffect(() => {
    const onPop = () => setPath(currentPath())
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  const go = (href: Exclude<PagePath, '/oauth/coros'>) => {
    if (href === path) return
    window.history.pushState({}, '', pageUrl(href))
    setPath(href)
  }

  const [book, setBook] = useState(loadSingleProfile)
  const [revision, setRevision] = useState(0)
  const changeBook = (next: ProfileBook, silent = false) => {
    const saved = saveProfiles(next)
    setBook(saved)
    if (!silent) noteChange(saved.activeId)
  }

  const seedProfile = (user: ImportedUser) => {
    const profile = activeProfile(book)
    if (profile.settingsAt) return
    let next = renameProfile(book, profile.id, user.name ?? '')
    if (user.maxHr) next = updateHr(next, profile.id, { maxHr: user.maxHr })
    if (next !== book) changeBook(next)
  }

  return (
    <ActivitiesProvider connectorOwner={connectorOwnerOf(activeProfile(book))} bundleKey={bundleKeyOf(activeProfile(book))} onUser={seedProfile}>
      <SyncProvider book={book} onBook={changeBook} onPulled={() => setRevision((value) => value + 1)}>
        <AuthGate>
          <Shell path={path} go={go} book={book} onBook={changeBook} revision={revision} bump={() => setRevision((value) => value + 1)} />
        </AuthGate>
      </SyncProvider>
    </ActivitiesProvider>
  )
}

function Shell({
  path,
  go,
  book,
  onBook,
  revision,
  bump,
}: {
  path: PagePath
  go: (href: Exclude<PagePath, '/oauth/coros'>) => void
  book: ProfileBook
  onBook: (book: ProfileBook, silent?: boolean) => void
  revision: number
  bump: () => void
}) {
  const t = useT()
  const { progress, error, completeCorosOAuth } = useActivities()
  const sync = useSync()
  const [profileOpen, setProfileOpen] = useState(false)
  const [corosOauthError, setCorosOauthError] = useState<string | null>(null)
  /** The popup opens scrolled to the archive drop zone, right after sign-up. */
  const [focusImport, setFocusImport] = useState(false)
  const [focusConnectors, setFocusConnectors] = useState(false)
  const openProfile = (toImport = false, toConnectors = false) => {
    setFocusImport(toImport)
    setFocusConnectors(toConnectors)
    setProfileOpen(true)
  }
  /** Welcome closed: open the profile on the archive drop zone. */
  const welcomeDone = () => {
    sync.dismissOnboarding()
    openProfile(true)
  }
  const profile = activeProfile(book)
  const { maxHr, restHr, method, zones } = profile
  const crumb = t(PAGES.find((page) => page.href === path)?.label ?? 'Calendar')

  useEffect(() => {
    if (path !== '/oauth/coros') return
    let cancelled = false
    void completeCorosOAuth(new URLSearchParams(window.location.search))
      .then(() => {
        if (cancelled) return
        window.history.replaceState({}, '', pageUrl('/profile'))
        go('/profile')
      })
      .catch((cause) => {
        if (!cancelled) setCorosOauthError(cause instanceof Error ? cause.message : t('COROS login failed.'))
      })
    return () => {
      cancelled = true
    }
    // One shot on the OAuth return path; go/completeCorosOAuth are stable enough for this landing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path])

  if (path === '/oauth/coros') {
    return (
      <div className="flex min-h-screen items-center justify-center px-4">
        <p className="text-sm text-white/70">{corosOauthError ?? t('Finishing COROS login…')}</p>
      </div>
    )
  }

  return (
    <div className="min-h-screen pb-[calc(3.5rem+env(safe-area-inset-bottom))] md:pb-0">
      <aside className="app-sidebar">
        <button type="button" className="text-left" onClick={() => go('/')} aria-label="AsphaltBurner">
          <Brand />
        </button>
        <nav aria-label="Main">
          {PAGES.map((page) => (
            <SideNavItem key={page.href} href={page.href} active={path === page.href} onNavigate={go}>
              <NavIcon href={page.href} />
              <span>{t(page.label)}</span>
              {path === page.href ? <i aria-hidden="true" /> : null}
            </SideNavItem>
          ))}
        </nav>
      </aside>

      <div className="app-main">
        <header className="app-topbar">
          <div className="flex min-w-0 items-center gap-3">
            <div className="md:hidden">
              <Brand compact />
            </div>
            <p className="hidden text-xs text-slate-400 md:block">
              <Wordmark /> <span className="text-slate-300">/</span> <strong className="font-medium text-slate-600">{crumb}</strong>
            </p>
          </div>
          <div className="ml-auto flex shrink-0 items-center gap-2">
            {sync.actingAs ? (
              <div className="hidden md:flex">
                <AthleteChip name={sync.actingAs.username} onExit={() => void sync.switchAccount(null)} />
              </div>
            ) : null}
            <SyncBadge status={sync.status} onSync={() => void sync.syncNow()} />
            <ProfileButton name={profile.name} onOpen={() => openProfile(false)} />
          </div>
        </header>

        {sync.actingAs ? (
          <div className="sticky top-[calc(56px+env(safe-area-inset-top))] z-20 flex items-center justify-between gap-3 border-b border-amber-200 bg-amber-50/95 px-4 py-2 text-xs font-medium text-amber-900 backdrop-blur-md md:hidden">
            <span className="min-w-0 truncate">{t('Coaching {name}', { name: sync.actingAs.username })}</span>
            <button
              type="button"
              onClick={() => void sync.switchAccount(null)}
              className="shrink-0 rounded-md border border-amber-300 bg-white/80 px-2.5 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100"
            >
              {t('Exit')}
            </button>
          </div>
        ) : null}

        <ConnectorWarning athlete={sync.actingAs?.username ?? null} onReconnect={() => openProfile(false, true)} />

        {error ? <p className={`${PAGE_BOX} pt-4 text-sm text-rose-600`}>{error}</p> : null}
        {progress ? (
          <p className={`${PAGE_BOX} pt-4 text-sm text-slate-500`}>
            {t('Reading {done}/{total}', { done: progress.done, total: progress.total })}
            {progress.label ? ` · ${progress.label}` : ''}
          </p>
        ) : null}

        {path === '/' ? (
          <main>
            <CalendarPage maxHr={maxHr} restHr={restHr} method={method} split={zones} />
          </main>
        ) : null}
        {path === '/load' ? (
          <main>
            <LoadPage maxHr={maxHr} restHr={restHr} method={method} split={zones} />
          </main>
        ) : null}
        {path === '/activities' ? (
          <main className={`${PAGE_BOX} pb-16 pt-6`}>
            <ActivitiesPage maxHr={maxHr} restHr={restHr} method={method} split={zones} />
          </main>
        ) : null}
        {path === '/profile' ? (
          <main>
            <ProfilePage maxHr={maxHr} restHr={restHr} method={method} zones={zones} />
          </main>
        ) : null}
        {path === '/planner' ? (
          <main>
            <PlannerPage key={`${book.activeId}:${revision}`} profileId={book.activeId} maxHr={maxHr} restHr={restHr} method={method} split={zones} />
          </main>
        ) : null}
      </div>

      {sync.onboarding ? <WelcomeModal onDone={welcomeDone} /> : null}

      {profileOpen ? (
        <ProfileModal
          profile={profile}
          revision={revision}
          focusImport={focusImport}
          focusConnectors={focusConnectors}
          onRename={(name) => onBook(renameProfile(book, profile.id, name))}
          onHr={(patch) => onBook(updateHr(book, profile.id, patch))}
          onWipeLocal={async () => {
            removePlannerData(profile.id)
            let next = resetProfile(book, profile.id)
            if (sync.signedIn && sync.user?.username) next = renameProfile(next, profile.id, sync.user.username)
            onBook(next)
            bump()
          }}
          onClose={() => setProfileOpen(false)}
        />
      ) : null}

      <nav
        aria-label="Main"
        className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-5 border-t border-sky-100 bg-white/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl md:hidden"
      >
        {PAGES.map((page) => (
          <NavItem key={page.href} href={page.href} active={path === page.href} onNavigate={go} tab>
            {t(page.label)}
          </NavItem>
        ))}
      </nav>
    </div>
  )
}

/** Shown while this device acts as an athlete, so the coach always sees whose data is on screen. */
function AthleteChip({ name, onExit }: { name: string; onExit: () => void }) {
  const t = useT()
  return (
    <span className="flex h-9 items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 pl-2.5 pr-1 text-xs font-medium text-amber-800">
      <span className="whitespace-nowrap">{t('Coaching {name}', { name })}</span>
      <button type="button" onClick={onExit} className="rounded-md px-2 py-1 text-amber-900 underline underline-offset-2 hover:bg-amber-100">
        {t('Exit')}
      </button>
    </span>
  )
}

/** Header status. Tapping it syncs the account now. */
function SyncBadge({ status, onSync }: { status: SyncStatus; onSync: () => void }) {
  const t = useT()
  const saving = status === 'syncing'
  const saved = status === 'saved'
  const label = saving ? t('Saving…') : saved ? t('Saved') : t('Not saved')
  const tone = saving ? 'text-sky-600' : saved ? 'text-emerald-600' : 'text-rose-600'
  const hint = saved ? t('Synced to your account') : saving ? t('Syncing to your account') : t('Not synced. Tap to sync now')
  return (
    <button
      type="button"
      aria-label={hint}
      title={hint}
      disabled={saving}
      onClick={onSync}
      className="flex h-9 items-center gap-1.5 rounded-lg px-2 hover:bg-sky-50 disabled:cursor-wait"
    >
      {saved || saving ? null : <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-rose-500" />}
      <span className={`whitespace-nowrap text-xs font-medium ${tone}`}>{label}</span>
    </button>
  )
}

function ProfileButton({ name, onOpen }: { name: string; onOpen: () => void }) {
  const t = useT()
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      aria-label={t('Profile: {name}', { name })}
      title={name}
      onClick={onOpen}
      className="flex h-9 items-center gap-2 rounded-lg border border-slate-200 bg-white px-2.5 text-slate-600 hover:border-sky-300 hover:text-sky-700"
    >
      <ProfileIcon />
      <span className="hidden max-w-[7rem] truncate text-sm sm:block">{name}</span>
    </button>
  )
}

function ProfileIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="10" cy="7" r="2.8" />
      <path d="M4.5 16.8c.9-2.9 3-4.2 5.5-4.2s4.6 1.3 5.5 4.2" />
    </svg>
  )
}

function SideNavItem({
  href,
  active,
  onNavigate,
  children,
}: {
  href: Exclude<PagePath, '/oauth/coros'>
  active: boolean
  onNavigate: (href: Exclude<PagePath, '/oauth/coros'>) => void
  children: ReactNode
}) {
  return (
    <a
      href={pageUrl(href)}
      aria-current={active ? 'page' : undefined}
      className={active ? 'active' : undefined}
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return
        event.preventDefault()
        onNavigate(href)
      }}
    >
      {children}
    </a>
  )
}

function NavItem({
  href,
  active,
  onNavigate,
  tab,
  children,
}: {
  href: Exclude<PagePath, '/oauth/coros'>
  active: boolean
  onNavigate: (href: Exclude<PagePath, '/oauth/coros'>) => void
  tab?: boolean
  children: string
}) {
  return (
    <a
      href={pageUrl(href)}
      aria-current={active ? 'page' : undefined}
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return
        event.preventDefault()
        onNavigate(href)
      }}
      className={`relative flex h-14 flex-col items-center justify-center gap-1 px-0.5 text-[10px] leading-none ${
        active ? 'bg-sky-50 text-sky-600' : 'text-slate-400'
      }`}
    >
      {tab ? <NavIcon href={href} /> : null}
      {children}
    </a>
  )
}

function NavIcon({ href }: { href: Exclude<PagePath, '/oauth/coros'> }) {
  const props = {
    width: 20,
    height: 20,
    viewBox: '0 0 20 20',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.6,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true as const,
  }
  if (href === '/') {
    return (
      <svg {...props}>
        <rect x="3.5" y="4" width="13" height="12.5" rx="2" />
        <path d="M3.5 8h13M7.5 4V2.8M12.5 4V2.8" />
      </svg>
    )
  }
  if (href === '/load') {
    return (
      <svg {...props}>
        <path d="M3 14.5 7.2 10l2.4 2.4L17 5" />
        <path d="M13 5h4v4" />
      </svg>
    )
  }
  if (href === '/profile') {
    return (
      <svg {...props}>
        <circle cx="10" cy="7" r="2.4" />
        <path d="M4.8 16.2c.8-2.6 2.7-3.7 5.2-3.7s4.4 1.1 5.2 3.7" />
      </svg>
    )
  }
  if (href === '/planner') {
    return (
      <svg {...props}>
        <rect x="3.5" y="4" width="13" height="12.5" rx="2" />
        <path d="M3.5 8h13M7 11.2h2.2M10.8 11.2H13" />
      </svg>
    )
  }
  return (
    <svg {...props}>
      <path d="M4 6.5h12M4 10h12M4 13.5h8" />
    </svg>
  )
}
