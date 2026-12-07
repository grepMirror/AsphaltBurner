import { useState } from 'react'
import { useSync, type SyncStatus } from '../lib/server/SyncProvider'
import { fmtDate, useT, type Key } from '../lib/i18n'
import { RefreshIcon, ShareIcon } from './icons'
import { Modal } from './Modal'
import { BTN_DANGER, BTN_SECONDARY } from './ui'

export const SYNC_LABEL: Record<SyncStatus, Key> = {
  off: 'Not synced',
  syncing: 'Syncing…',
  saved: 'Synced',
  signin: 'Sign in needed',
  error: 'Problem',
}

export const SYNC_TONE: Record<SyncStatus, string> = {
  off: 'text-slate-400',
  syncing: 'text-sky-700',
  saved: 'text-emerald-600',
  signin: 'text-amber-700',
  error: 'text-rose-600',
}

/** DOM id so the header badge can scroll to this card. */
export const SYNC_CONNECTOR_ID = 'server-sync-connector'

const BUTTON = 'rounded-md border px-3 py-2 text-sm disabled:opacity-50'
const PRIMARY = `${BUTTON} border-sky-200 bg-sky-50 text-sky-700 hover:border-sky-400`
const QUIET = `${BUTTON} border-slate-200 bg-white text-slate-500 hover:text-slate-900`
const ICON = 'grid h-9 w-9 place-items-center rounded-md border border-sky-200 bg-sky-50 text-sky-600 disabled:opacity-50'
const INPUT = 'mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900'

/** Account sync on the VPS (replaces Google Drive). */
export function SyncCard() {
  const t = useT()
  const sync = useSync()
  const busy = sync.status === 'syncing'
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [invite, setInvite] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [inviteCode, setInviteCode] = useState<string | null>(null)
  const [inviteBusy, setInviteBusy] = useState(false)
  const [inviteError, setInviteError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)

  /** Resolves only when the logout stopped: success and wipe errors reload the page. */
  const leave = async (force: boolean) => {
    setLeaving(true)
    const result = await sync.logout({ force })
    if (result.ok || result.stage !== 'save') return
    setSaveError(result.error)
    setLeaving(false)
  }

  const submit = async () => {
    try {
      if (mode === 'register') await sync.register(invite, username, password)
      else await sync.login(username, password)
      setPassword('')
    } catch {
      /* message already on sync */
    }
  }

  const shareInvite = async () => {
    setInviteBusy(true)
    setInviteError(null)
    setCopied(false)
    try {
      const code = await sync.createInvite()
      setInviteCode(code)
    } catch (cause) {
      setInviteError(cause instanceof Error ? cause.message : t('Could not create invite'))
    } finally {
      setInviteBusy(false)
    }
  }

  const copyCode = async () => {
    if (!inviteCode) return
    try {
      await navigator.clipboard.writeText(inviteCode)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

  return (
    <section id={SYNC_CONNECTOR_ID} className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-slate-900">{t('Account sync')}</h3>
        <span className={`text-xs ${sync.signedIn ? SYNC_TONE[sync.status] : 'text-slate-400'}`}>
          {!sync.signedIn ? t('Not connected') : t(SYNC_LABEL[sync.status])}
        </span>
      </div>
      {sync.online === false ? (
        <p className="mt-2 text-xs text-rose-600">{t('Backend is not running. Connectors need it. Strava and Garmin zip import still works.')}</p>
      ) : null}
      {sync.signedIn && sync.user ? <p className="mt-1 truncate text-xs text-slate-500">{sync.user.username}</p> : null}

      {!sync.signedIn ? (
        <div className="mt-3 space-y-2">
          <div className="flex gap-2 text-xs">
            <button type="button" className={mode === 'login' ? 'font-semibold text-sky-700' : 'text-slate-400'} onClick={() => setMode('login')}>
              {t('Sign in')}
            </button>
            <button type="button" className={mode === 'register' ? 'font-semibold text-sky-700' : 'text-slate-400'} onClick={() => setMode('register')}>
              {t('Create account')}
            </button>
          </div>
          {mode === 'register' ? (
            <label className="block text-xs text-slate-500">
              {t('Invite code')}
              <input className={INPUT} value={invite} onChange={(event) => setInvite(event.target.value)} autoComplete="off" />
            </label>
          ) : null}
          <label className="block text-xs text-slate-500">
            {t('Username')}
            <input className={INPUT} value={username} onChange={(event) => setUsername(event.target.value)} autoComplete="username" />
          </label>
          <label className="block text-xs text-slate-500">
            {t('Password')}
            <input
              className={INPUT}
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
            />
          </label>
          <button type="button" disabled={busy || !username || !password || (mode === 'register' && !invite)} onClick={() => void submit()} className={PRIMARY}>
            {mode === 'register' ? t('Create account') : t('Sign in')}
          </button>
        </div>
      ) : (
        <div className="mt-3 space-y-2">
          <p className="text-xs text-slate-500">
            {t('Last sync: {when}', {
              when: sync.lastSyncAt
                ? fmtDate(sync.lastSyncAt, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
                : t('never'),
            })}
          </p>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button type="button" disabled={busy} onClick={() => void sync.syncNow()} aria-label={t('Sync now')} title={t('Sync now')} className={ICON}>
              <RefreshIcon className={busy ? 'animate-spin' : ''} />
            </button>
            <button
              type="button"
              disabled={busy || inviteBusy}
              onClick={() => void shareInvite()}
              aria-label={t('Create invite code')}
              title={t('Create invite code')}
              className={ICON}
            >
              <ShareIcon />
            </button>
            <button type="button" disabled={busy} onClick={() => void sync.migrateArchive()} className={QUIET}>
              {t('Upload local archive')}
            </button>
            <button type="button" disabled={leaving} onClick={() => void leave(false)} className={QUIET}>
              {leaving ? t('Logging out…') : t('Log out')}
            </button>
          </div>
          {inviteError ? <p className="text-xs text-rose-600">{inviteError}</p> : null}
        </div>
      )}

      {sync.message ? (
        <p className={`mt-2 text-xs ${sync.status === 'error' || sync.status === 'signin' ? 'text-rose-600' : 'text-slate-500'}`}>{sync.message}</p>
      ) : null}

      {inviteCode ? (
        <Modal
          title={t('Invite code ready')}
          onClose={() => {
            setInviteCode(null)
            setCopied(false)
          }}
        >
          <p className="mb-4 text-sm leading-relaxed text-slate-600">{t('Share this code with a friend so they can create an account. It works once.')}</p>
          <p className="mb-4 break-all rounded-md border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-sm text-slate-900">{inviteCode}</p>
          <div className="flex flex-col gap-2.5">
            <button type="button" onClick={() => void copyCode()} className={PRIMARY}>
              {copied ? t('Copied') : t('Copy code')}
            </button>
            <button
              type="button"
              onClick={() => {
                setInviteCode(null)
                setCopied(false)
              }}
              className={QUIET}
            >
              OK
            </button>
          </div>
        </Modal>
      ) : null}

      {saveError !== null ? (
        <Modal
          title={t('Could not save your data to the server')}
          onClose={() => {
            if (!leaving) setSaveError(null)
          }}
        >
          <p className="mb-2 text-sm leading-relaxed text-slate-600">
            {t('Log out and delete local data anyway?')}
          </p>
          <p className="mb-4 text-sm leading-relaxed text-slate-600">
            {t('What is not on the server yet is lost. Cancel keeps you signed in with your data on this device.')}
          </p>
          {saveError ? <p className="mb-4 break-words text-xs text-rose-600">{saveError}</p> : null}
          <div className="flex flex-col gap-2.5">
            <button type="button" disabled={leaving} onClick={() => void leave(true)} className={`${BTN_DANGER} disabled:opacity-50`}>
              {t('Log out and delete local data')}
            </button>
            <button type="button" autoFocus disabled={leaving} onClick={() => setSaveError(null)} className={`${BTN_SECONDARY} disabled:opacity-50`}>
              {t('Cancel')}
            </button>
          </div>
        </Modal>
      ) : null}
    </section>
  )
}
