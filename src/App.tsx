import { PAGE_BOX } from './components/layout'
import { useEffect, useState } from 'react'
import { ProfileModal } from './components/ProfileModal'
import { ActivitiesProvider, useActivities } from './lib/activities'
import { ActivitiesPage } from './pages/ActivitiesPage'
import { CalendarPage } from './pages/CalendarPage'
import { LoadPage } from './pages/LoadPage'
import { PlannerPage } from './pages/PlannerPage'
import { ProfilePage } from './pages/ProfilePage'
import { useT, type Key } from './lib/i18n'
import { activeProfile, loadProfiles, renameProfile, saveProfiles, updateHr, type ProfileBook } from './lib/profiles'
import { DrivePrompt } from './components/DrivePrompt'
import { DriveWelcome } from './components/DriveWelcome'
import { DriveProvider, useDrive, type DriveStatus } from './lib/drive/DriveProvider'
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
  // Bumped when a sync changes the local data under the screen, so the pages read it again.
  const [revision, setRevision] = useState(0)
  /** An edit (name, heart rate) is sent to Drive. A change that came from Drive or from linking is not. */
  const changeBook = (next: ProfileBook, silent = false) => {
    const saved = saveProfiles(next)
    setBook(saved)
    if (!silent) noteChange(saved.activeId)
  }

  /** An export knows its owner. Only a profile whose name and heart rate were never edited takes them. */
  const seedProfile = (user: ImportedUser) => {
    const profile = activeProfile(book)
    if (profile.settingsAt) return
    let next = renameProfile(book, profile.id, user.name ?? '')
    if (user.maxHr) next = updateHr(next, profile.id, { maxHr: user.maxHr })
    if (next !== book) changeBook(next)
  }

  return (
    <ActivitiesProvider profileId={book.activeId} profileIds={book.profiles.map((profile) => profile.id)} bundleKey={bundleKeyOf(activeProfile(book))} onUser={seedProfile}>
      <DriveProvider book={book} onBook={changeBook} onPulled={() => setRevision((value) => value + 1)}>
        <Shell path={path} go={go} book={book} onBook={changeBook} revision={revision} />
      </DriveProvider>
    </ActivitiesProvider>
  )
}

function Shell({
  path,
  go,
  book,
  onBook,
  revision,
}: {
  path: PagePath
  go: (href: Exclude<PagePath, '/oauth/coros'>) => void
  book: ProfileBook
  onBook: (book: ProfileBook, silent?: boolean) => void
  revision: number
}) {
  const t = useT()
  const { progress, error, completeCorosOAuth } = useActivities()
  const drive = useDrive()
  const [profileOpen, setProfileOpen] = useState(false)
  const [corosOauthError, setCorosOauthError] = useState<string | null>(null)
  /** The popup opens scrolled to the Drive connector when it comes from the "Not saved" badge. */
  const [focusDrive, setFocusDrive] = useState(false)
  const openProfile = (toDrive: boolean) => {
    setFocusDrive(toDrive)
    setProfileOpen(true)
  }
  const profile = activeProfile(book)
  const { maxHr, restHr, method, zones } = profile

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

  const nav = (tab: boolean) =>
    PAGES.map((page) => (
      <NavItem key={page.href} href={page.href} active={path === page.href} onNavigate={go} tab={tab}>
        {t(page.label)}
      </NavItem>
    ))

  if (path === '/oauth/coros') {
    return (
      <div className="flex min-h-screen items-center justify-center px-4">
        <p className="text-sm text-white/70">{corosOauthError ?? t('Finishing COROS login…')}</p>
      </div>
    )
  }

  return (
    <div className="min-h-screen pb-[calc(3.5rem+env(safe-area-inset-bottom))] md:pb-0">
      <header className="sticky top-0 z-20 border-b border-white/10 bg-black/80 pt-[env(safe-area-inset-top)] backdrop-blur">
        <div className="flex h-14 w-full items-center gap-6 px-4 sm:px-6">
          <div className="flex items-center gap-2.5 font-display text-base font-bold tracking-[0.1em] lg:text-xl">
            <Mark />
            AsphaltBurner
          </div>
          <nav aria-label="Main" className="hidden items-center md:flex">
            {nav(false)}
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <DriveBadge status={drive.status} onOpen={() => openProfile(true)} />
            <ProfileButton name={profile.name} onOpen={() => openProfile(false)} />
          </div>
        </div>
      </header>
      {error ? <p className={`${PAGE_BOX} pt-4 text-sm text-red-200`}>{error}</p> : null}
      {progress ? (
        <p className={`${PAGE_BOX} pt-4 text-sm text-white/70`}>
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
      {profileOpen ? (
        <ProfileModal
          profile={profile}
          revision={revision}
          focusDrive={focusDrive}
          onRename={(name) => onBook(renameProfile(book, profile.id, name))}
          onHr={(patch) => onBook(updateHr(book, profile.id, patch))}
          onClose={() => setProfileOpen(false)}
        />
      ) : null}
      <DrivePrompt />
      <DriveWelcome />
      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-5 border-t border-white/10 bg-black/90 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
        {nav(true)}
      </nav>
    </div>
  )
}

/**
 * Header indicator: is the profile saved in Google Drive? "Saved" only when the last sync worked.
 * Anything else (not connected, signed out, view only, problem) reads "Not saved" in red. It opens the profile popup on the Drive connector.
 */
function DriveBadge({ status, onOpen }: { status: DriveStatus; onOpen: () => void }) {
  const t = useT()
  const saving = status === 'syncing'
  const saved = status === 'saved'
  const label = saving ? t('Saving…') : saved ? t('Saved') : t('Not saved')
  const tone = saving ? 'text-sky-200' : saved ? 'text-emerald-300' : 'text-red-400'
  const hint = saved ? t('Saved in Google Drive') : saving ? t('Saving to Google Drive') : t('Not saved. Open the Google Drive connector')
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      aria-label={hint}
      title={hint}
      onClick={onOpen}
      className="flex h-9 items-center gap-1.5 rounded-lg px-2 hover:bg-white/5"
    >
      {saved || saving ? null : <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-red-400" />}
      <span className={`whitespace-nowrap text-xs font-medium ${tone}`}>{label}</span>
    </button>
  )
}

/** Header button showing who is active. It opens the profile popup. */
function ProfileButton({ name, onOpen }: { name: string; onOpen: () => void }) {
  const t = useT()
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      aria-label={t('Profile: {name}', { name })}
      title={name}
      onClick={onOpen}
      className="flex h-9 items-center gap-2 rounded-lg border border-white/10 px-2.5 text-white/70 hover:border-white/30 hover:text-white"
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
  tab: boolean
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
      className={`relative ${tab ? 'flex h-14 flex-col items-center justify-center gap-1 px-0.5 text-[10px] leading-none' : 'px-2 py-4 text-sm lg:px-3'} ${active ? 'text-sky-300' : 'text-white/70'}`}
    >
      {tab ? <NavIcon href={href} /> : null}
      {children}
      {active ? <span className={`absolute h-0.5 bg-sky-300 ${tab ? 'inset-x-2 top-0' : 'inset-x-2 bottom-0 lg:inset-x-3'}`} /> : null}
    </a>
  )
}

function NavIcon({ href }: { href: Exclude<PagePath, '/oauth/coros'> }) {
  const props = { width: 20, height: 20, viewBox: '0 0 20 20', fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true as const }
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

function Mark() {
  return (
    <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-[#0B0D12] shadow-[0_0_12px_rgba(251,146,60,0.4),inset_0_0_0_1px_rgba(250,204,21,0.35)]">
      <img
        src={`${import.meta.env.BASE_URL}icons/icon_asphaltbuner.svg`}
        alt=""
        width={28}
        height={28}
        className="h-8 w-8 drop-shadow-[0_0_4px_rgba(250,204,21,0.75)]"
      />
    </span>
  )
}
