import { useEffect, useState } from 'react'
import { useActivities } from '../lib/activities'
import { backendOnline } from '../lib/backend'
import { fmtDate, useT } from '../lib/i18n'
import { SyncCard } from './SyncCard'
import { CorosIcon, GarminIcon } from './icons'

/** Connectors of the active profile. Account sync first, then Garmin and COROS. */
export function ConnectorsPanel(_props: { profileName: string }) {
  const t = useT()
  const [online, setOnline] = useState<boolean | null>(null)

  useEffect(() => {
    let cancelled = false
    void backendOnline().then((ok) => {
      if (!cancelled) setOnline(ok)
    })
    return () => {
      cancelled = true
    }
  }, [])

  return (
    <div>
      {online === false ? (
        <p className="mb-3 text-xs text-rose-600">
          {t('Backend is not running. Connectors need it. Strava and Garmin zip import still works.')}
        </p>
      ) : null}
      <div className="space-y-3">
        <SyncCard />
        <GarminCard />
        <CorosCard />
      </div>
    </div>
  )
}

function formatDay(day: string): string {
  const [year, month, dayOfMonth] = day.split('-').map(Number)
  return fmtDate(new Date(year, month - 1, dayOfMonth), { day: 'numeric', month: 'short', year: 'numeric' })
}

function GarminCard() {
  const t = useT()
  const { garmin, garminSyncing, garminBusy, garminError, connectGarmin, syncGarmin, disconnectGarmin } = useActivities()
  const [apiKey, setApiKey] = useState('')
  const [connecting, setConnecting] = useState(false)
  const [connectError, setConnectError] = useState<string | null>(null)

  const connect = async () => {
    setConnecting(true)
    setConnectError(null)
    try {
      await connectGarmin(apiKey)
      setApiKey('')
    } catch (cause) {
      setConnectError(cause instanceof Error ? cause.message : t('Garmin could not be reached.'))
    } finally {
      setConnecting(false)
    }
  }

  const history = !garmin
    ? null
    : garmin.historyComplete
      ? t('Up to date. New Garmin activities since your archive will sync here.')
      : garmin.oldestDay
        ? t('Live sync checked back to {day}. Days already in your zip are skipped; sync again for older history.', {
            day: formatDay(garmin.oldestDay),
          })
        : t('No history loaded yet.')

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
          <GarminIcon />
          Garmin
        </h3>
        <span className={`text-xs ${garmin ? 'text-emerald-600' : 'text-slate-400'}`}>{garmin ? t('Connected') : t('Not connected')}</span>
      </div>
      <p className="mt-1 text-xs text-slate-500">
        {t('Your own activities through the')}{' '}
        <a
          href="https://connect.garmin.com/app/settings/personalApiToken"
          target="_blank"
          rel="noreferrer"
          className="font-medium text-sky-700 underline decoration-sky-200 underline-offset-2 hover:decoration-sky-500"
        >
          {t('Garmin Personal API')}
        </a>
        {t('. Days already covered by your zip are kept as they are.')}
      </p>
      <p className="mt-1 text-xs text-slate-400">{t('Saved with your account when you are signed in.')}</p>

      {garmin ? (
        <div className="mt-3 space-y-2">
          <p className="text-xs text-slate-500">
            {t('Last sync: {when}', {
              when: garmin.lastSync ? fmtDate(garmin.lastSync, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : t('never'),
            })}
          </p>
          {history ? <p className="text-xs text-slate-500">{history}</p> : null}
          <div className="flex gap-2 pt-1">
            <button
              type="button"
              disabled={garminBusy}
              onClick={() => void syncGarmin()}
              className="rounded-md border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-700 disabled:opacity-50"
            >
              {garminSyncing ? t('Syncing…') : garminBusy ? t('Another profile is syncing') : t('Sync now')}
            </button>
            <button type="button" onClick={() => void disconnectGarmin()} className="rounded-md border border-slate-200 px-3 py-2 text-sm text-slate-500 hover:text-slate-900">
              {t('Disconnect')}
            </button>
          </div>
        </div>
      ) : (
        <form
          className="mt-3 flex gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            if (!connecting) void connect()
          }}
        >
          <input
            type="password"
            aria-label={t('Garmin Personal API key')}
            autoComplete="off"
            value={apiKey}
            onChange={(event) => setApiKey(event.target.value)}
            placeholder={t('Personal API key')}
            className="min-w-0 flex-1 rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-sky-400"
          />
          <button type="submit" disabled={connecting || apiKey.trim() === ''} className="rounded-md border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-700 disabled:opacity-50">
            {connecting ? t('Connecting…') : t('Connect')}
          </button>
        </form>
      )}

      {connectError ? <p className="mt-2 text-xs text-rose-600">{connectError}</p> : null}
      {garminError ? <p className="mt-2 text-xs text-rose-600">{garminError}</p> : null}
    </section>
  )
}

function CorosCard() {
  const t = useT()
  const { coros, corosSyncing, corosBusy, corosError, connectCoros, syncCoros, disconnectCoros } = useActivities()
  const [connecting, setConnecting] = useState(false)
  const [connectError, setConnectError] = useState<string | null>(null)

  const connect = async () => {
    setConnecting(true)
    setConnectError(null)
    try {
      await connectCoros()
    } catch (cause) {
      setConnectError(cause instanceof Error ? cause.message : t('COROS could not be reached.'))
      setConnecting(false)
    }
  }

  const history = !coros
    ? null
    : coros.historyComplete
      ? t('Full history loaded.')
      : coros.oldestDay
        ? t('Live sync checked back to {day}. Days already in your zip are skipped; sync again for older history.', {
            day: formatDay(coros.oldestDay),
          })
        : t('No history loaded yet.')

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
          <CorosIcon />
          COROS
        </h3>
        <span className={`text-xs ${coros ? 'text-emerald-600' : 'text-slate-400'}`}>{coros ? t('Connected') : t('Not connected')}</span>
      </div>
      <p className="mt-1 text-xs text-slate-500">
        {t('Your own activities through the official COROS MCP. Sign in with COROS; no password is stored here.')}
      </p>
      <p className="mt-1 text-xs text-slate-400">{t('Saved with your account when you are signed in.')}</p>

      {coros ? (
        <div className="mt-3 space-y-2">
          <p className="text-xs text-slate-500">
            {t('Last sync: {when}', {
              when: coros.lastSync ? fmtDate(coros.lastSync, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : t('never'),
            })}
          </p>
          {history ? <p className="text-xs text-slate-500">{history}</p> : null}
          <div className="flex gap-2 pt-1">
            <button
              type="button"
              disabled={corosBusy}
              onClick={() => void syncCoros()}
              className="rounded-md border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-700 disabled:opacity-50"
            >
              {corosSyncing ? t('Syncing…') : corosBusy ? t('Another profile is syncing') : t('Sync now')}
            </button>
            <button type="button" onClick={() => void disconnectCoros()} className="rounded-md border border-slate-200 px-3 py-2 text-sm text-slate-500 hover:text-slate-900">
              {t('Disconnect')}
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-3">
          <button
            type="button"
            disabled={connecting}
            onClick={() => void connect()}
            className="rounded-md border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-700 disabled:opacity-50"
          >
            {connecting ? t('Opening COROS…') : t('Connect with COROS')}
          </button>
        </div>
      )}

      {connectError ? <p className="mt-2 text-xs text-rose-600">{connectError}</p> : null}
      {corosError ? <p className="mt-2 text-xs text-rose-600">{corosError}</p> : null}
    </section>
  )
}
