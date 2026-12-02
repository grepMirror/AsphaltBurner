import { useEffect, useState } from 'react'
import { useActivities } from '../lib/activities'
import { backendOnline } from '../lib/backend'
import { fmtDate, useT } from '../lib/i18n'
import { DriveCard } from './DriveCard'
import { CorosIcon, GarminIcon } from './icons'

/** Connectors of the active profile. Google Drive is the first card, then Garmin and COROS. */
export function ConnectorsPanel({ profileName }: { profileName: string }) {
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
        <p className="mb-3 text-xs text-red-200">
          {t('Backend is not running. Connectors need it. Strava and Garmin zip import still works.')}
        </p>
      ) : null}
      <div className="space-y-3">
        <DriveCard />
        <GarminCard profileName={profileName} />
        <CorosCard profileName={profileName} />
      </div>
    </div>
  )
}

function formatDay(day: string): string {
  const [year, month, dayOfMonth] = day.split('-').map(Number)
  return fmtDate(new Date(year, month - 1, dayOfMonth), { day: 'numeric', month: 'short', year: 'numeric' })
}

function GarminCard({ profileName }: { profileName: string }) {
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
      ? t('Full history loaded.')
      : garmin.oldestDay
        ? t('Loaded back to {day}. Sync again to continue older history.', { day: formatDay(garmin.oldestDay) })
        : t('No history loaded yet.')

  return (
    <section className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-white">
          <GarminIcon />
          Garmin
        </h3>
        <span className={`text-xs ${garmin ? 'text-emerald-300' : 'text-white/45'}`}>{garmin ? t('Connected') : t('Not connected')}</span>
      </div>
      <p className="mt-1 text-xs text-white/55">
        {t('Your own activities through the Garmin Personal API. Days already covered by your zip are kept as they are.')}
      </p>
      <p className="mt-1 text-xs text-white/45">{t('Login kept for profile "{name}".', { name: profileName })}</p>

      {garmin ? (
        <div className="mt-3 space-y-2">
          <p className="text-xs text-white/70">
            {t('Last sync: {when}', {
              when: garmin.lastSync ? fmtDate(garmin.lastSync, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : t('never'),
            })}
          </p>
          {history ? <p className="text-xs text-white/70">{history}</p> : null}
          <div className="flex gap-2 pt-1">
            <button
              type="button"
              disabled={garminBusy}
              onClick={() => void syncGarmin()}
              className="rounded-md border border-sky-300/40 bg-sky-400/10 px-3 py-2 text-sm text-sky-100 disabled:opacity-50"
            >
              {garminSyncing ? t('Syncing…') : garminBusy ? t('Another profile is syncing') : t('Sync now')}
            </button>
            <button type="button" onClick={() => void disconnectGarmin()} className="rounded-md border border-white/15 px-3 py-2 text-sm text-white/70 hover:text-white">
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
            className="min-w-0 flex-1 rounded-md border border-white/15 bg-black px-3 py-2 text-sm text-white outline-none focus:border-white/40"
          />
          <button type="submit" disabled={connecting || apiKey.trim() === ''} className="rounded-md border border-sky-300/40 bg-sky-400/10 px-3 py-2 text-sm text-sky-100 disabled:opacity-50">
            {connecting ? t('Connecting…') : t('Connect')}
          </button>
        </form>
      )}

      {connectError ? <p className="mt-2 text-xs text-red-200">{connectError}</p> : null}
      {garminError ? <p className="mt-2 text-xs text-red-200">{garminError}</p> : null}
    </section>
  )
}

function CorosCard({ profileName }: { profileName: string }) {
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
        ? t('Loaded back to {day}. Sync again to continue older history.', { day: formatDay(coros.oldestDay) })
        : t('No history loaded yet.')

  return (
    <section className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-white">
          <CorosIcon />
          COROS
        </h3>
        <span className={`text-xs ${coros ? 'text-emerald-300' : 'text-white/45'}`}>{coros ? t('Connected') : t('Not connected')}</span>
      </div>
      <p className="mt-1 text-xs text-white/55">
        {t('Your own activities through the official COROS MCP. Sign in with COROS; no password is stored here.')}
      </p>
      <p className="mt-1 text-xs text-white/45">{t('Login kept for profile "{name}".', { name: profileName })}</p>

      {coros ? (
        <div className="mt-3 space-y-2">
          <p className="text-xs text-white/70">
            {t('Last sync: {when}', {
              when: coros.lastSync ? fmtDate(coros.lastSync, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : t('never'),
            })}
          </p>
          {history ? <p className="text-xs text-white/70">{history}</p> : null}
          <div className="flex gap-2 pt-1">
            <button
              type="button"
              disabled={corosBusy}
              onClick={() => void syncCoros()}
              className="rounded-md border border-sky-300/40 bg-sky-400/10 px-3 py-2 text-sm text-sky-100 disabled:opacity-50"
            >
              {corosSyncing ? t('Syncing…') : corosBusy ? t('Another profile is syncing') : t('Sync now')}
            </button>
            <button type="button" onClick={() => void disconnectCoros()} className="rounded-md border border-white/15 px-3 py-2 text-sm text-white/70 hover:text-white">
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
            className="rounded-md border border-sky-300/40 bg-sky-400/10 px-3 py-2 text-sm text-sky-100 disabled:opacity-50"
          >
            {connecting ? t('Opening COROS…') : t('Connect with COROS')}
          </button>
        </div>
      )}

      {connectError ? <p className="mt-2 text-xs text-red-200">{connectError}</p> : null}
      {corosError ? <p className="mt-2 text-xs text-red-200">{corosError}</p> : null}
    </section>
  )
}
