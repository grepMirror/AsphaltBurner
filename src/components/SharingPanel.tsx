import { useEffect, useId, useState, type FormEvent, type ReactNode } from 'react'
import * as api from '../lib/server/api'
import { useSync } from '../lib/server/SyncProvider'
import { useT } from '../lib/i18n'
import { BTN_DANGER, BTN_PRIMARY, BTN_SECONDARY, INPUT, SECTION_TITLE } from './ui'

type Row = { id: string; username: string }

/**
 * Who may act on this account (`givenTo`) and which accounts this one may coach (`receivedFrom`).
 * Only the sharing rules of the server decide what a coach can do; this panel just manages the grants.
 */
export function SharingPanel() {
  const t = useT()
  const sync = useSync()
  const inputId = useId()
  const [shares, setShares] = useState<api.ShareList | null>(null)
  const [username, setUsername] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    api
      .fetchShares()
      .then(setShares)
      .catch(() => setError(t('Sharing is not available right now.')))
    // Loaded once when the panel opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /** Runs a sharing call and shows the new lists. Resolves true when it worked. */
  const run = async (action: () => Promise<api.ShareList>): Promise<boolean> => {
    setBusy(true)
    setError(null)
    try {
      setShares(await action())
      return true
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Sharing is not available right now.'))
      return false
    } finally {
      setBusy(false)
    }
  }

  const add = async (event: FormEvent) => {
    event.preventDefault()
    const name = username.trim()
    if (!name) return
    if (await run(() => api.addShare(name))) setUsername('')
  }

  const openAthlete = async (athlete: Row) => {
    setBusy(true)
    const failure = await sync.switchAccount({ id: athlete.id, username: athlete.username })
    // A successful switch reloads the page; this only runs when it stopped.
    if (failure) setError(failure)
    setBusy(false)
  }

  return (
    <div className="flex flex-col gap-5">
      <p className="text-xs leading-relaxed text-slate-500">
        {t('The person must already have an account. They can edit your planner and heart rate and see all your data. They never sync or import activities or connectors.')}
      </p>

      <form onSubmit={add} className="flex gap-2">
        <label htmlFor={inputId} className="sr-only">
          {t('Username')}
        </label>
        <input id={inputId} value={username} onChange={(event) => setUsername(event.target.value)} placeholder={t('Username')} autoComplete="off" className={INPUT} />
        <button type="submit" disabled={busy || username.trim() === ''} className={`${BTN_PRIMARY} shrink-0 disabled:opacity-50`}>
          {t('Give access')}
        </button>
      </form>

      <Group
        title={t('Can act on your account')}
        empty={t('Nobody has access to your account yet.')}
        rows={shares?.givenTo ?? null}
        action={(row) => (
          <button type="button" disabled={busy} onClick={() => void run(() => api.removeShare(row.id))} className={`${BTN_DANGER} px-3 py-1.5 disabled:opacity-50`}>
            {t('Revoke')}
          </button>
        )}
      />

      <Group
        title={t('Accounts you can coach')}
        empty={t('No account is shared with you yet.')}
        rows={shares?.receivedFrom ?? null}
        action={(row) => (
          <span className="flex gap-2">
            <button type="button" disabled={busy} onClick={() => void openAthlete(row)} className={`${BTN_SECONDARY} px-3 py-1.5 disabled:opacity-50`}>
              {t('Open')}
            </button>
            <button type="button" disabled={busy} onClick={() => void run(() => api.leaveShare(row.id))} className={`${BTN_DANGER} px-3 py-1.5 disabled:opacity-50`}>
              {t('Leave')}
            </button>
          </span>
        )}
      />

      {error ? <p className="text-xs text-rose-600">{error}</p> : null}
    </div>
  )
}

function Group({ title, empty, rows, action }: { title: string; empty: string; rows: Row[] | null; action: (row: Row) => ReactNode }) {
  return (
    <div>
      <h4 className={SECTION_TITLE}>{title}</h4>
      {rows === null ? null : rows.length === 0 ? (
        <p className="text-sm text-slate-500">{empty}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {rows.map((row) => (
            <li key={row.id} className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 px-3.5 py-2.5">
              <span className="truncate text-sm text-slate-900">{row.username}</span>
              {action(row)}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
