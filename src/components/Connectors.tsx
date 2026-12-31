import { useEffect, useState } from 'react'
import { BACKEND_URL } from '../lib/backend'
import { copyText } from '../lib/clipboard'
import { useActivities } from '../lib/activities'
import { fmtDate, useT } from '../lib/i18n'
import { createMcpToken, fetchMcpTokens, revokeMcpToken, type McpToken } from '../lib/server/api'
import { CopyIcon, CorosIcon, GarminIcon, WarningIcon } from './icons'

/** Where the profile popup scrolls to reconnect a login. */
export const CONNECTORS_ID = 'connectors'

/** Connectors of the active profile: Garmin, COROS and the AI assistant. The account itself is handled by the sign-in page. */
export function ConnectorsPanel(_props: { profileName: string }) {
  return (
    <div id={CONNECTORS_ID} className="space-y-3">
      <GarminCard />
      <CorosCard />
      <AiAssistantCard />
    </div>
  )
}

/** Token lifetime the server gives a new connection. Keep in step with `MCP_TOKEN_DAYS` in backend/src/db/app.js. */
const MCP_DAYS = 90

function formatDay(day: string): string {
  const [year, month, dayOfMonth] = day.split('-').map(Number)
  return fmtDate(new Date(year, month - 1, dayOfMonth), { day: 'numeric', month: 'short', year: 'numeric' })
}

/** The warning icon stays until the athlete reconnects, also when the message on top of the page was closed. */
function ConnectionStatus({ connected, refused }: { connected: boolean; refused: boolean }) {
  const t = useT()
  if (refused) {
    return (
      <span className="flex items-center gap-1 text-xs font-medium text-amber-700">
        <WarningIcon size={16} />
        {t('Reconnect needed')}
      </span>
    )
  }
  return <span className={`text-xs ${connected ? 'text-emerald-600' : 'text-slate-400'}`}>{connected ? t('Connected') : t('Not connected')}</span>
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

  const history = !garmin || garmin.refused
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
        <ConnectionStatus connected={garmin !== null} refused={Boolean(garmin?.refused)} />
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
      ) : null}
      {!garmin || garmin.refused ? (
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
      ) : null}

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

  const history = !coros || coros.refused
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
        <ConnectionStatus connected={coros !== null} refused={Boolean(coros?.refused)} />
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
      ) : null}
      {!coros || coros.refused ? (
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
      ) : null}

      {connectError ? <p className="mt-2 text-xs text-rose-600">{connectError}</p> : null}
      {corosError ? <p className="mt-2 text-xs text-rose-600">{corosError}</p> : null}
    </section>
  )
}

/** Connections for an AI assistant (Mistral Vibe, Claude...). Read-only, bearer token, revocable. */
function AiAssistantCard() {
  const t = useT()
  const [items, setItems] = useState<McpToken[] | null>(null)
  const [label, setLabel] = useState('')
  const [busy, setBusy] = useState(false)
  const [created, setCreated] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [connectionsOpen, setConnectionsOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const endpoint = `${BACKEND_URL}/mcp`

  useEffect(() => {
    let cancelled = false
    fetchMcpTokens()
      .then((list) => {
        if (!cancelled) setItems(list.items)
      })
      .catch(() => {
        if (!cancelled) setError(t('Could not load connections.'))
      })
    return () => {
      cancelled = true
    }
    // Loaded once when the card opens; the list is then kept in step by create and revoke.
  }, [])

  const create = async () => {
    setBusy(true)
    setError(null)
    setCopied(false)
    try {
      const result = await createMcpToken(label.trim() || 'AI assistant')
      setCreated(result.token)
      setItems(result.items)
      setLabel('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not create the connection.'))
    } finally {
      setBusy(false)
    }
  }

  const revoke = async (id: string) => {
    setError(null)
    try {
      const list = await revokeMcpToken(id)
      setItems(list.items)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not revoke the connection.'))
    }
  }

  const copy = async () => {
    if (created) setCopied(await copyText(created))
  }

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4">
      <h3 className="text-sm font-semibold text-slate-900">{t('AI assistant (MCP)')}</h3>
      <p className="mt-1 text-xs text-slate-500">
        {t('Let an AI assistant read your training and discuss it with you. It can only read: it cannot change anything.')}
      </p>
      <p className="mt-2 text-xs text-slate-500">{t('Server address')}</p>
      <code className="mt-1 block break-all rounded-md bg-slate-50 px-2 py-1 text-xs text-slate-700">{endpoint}</code>
      <p className="mt-2 text-xs text-slate-400">{t('In the assistant, add a custom connector with this address and a Bearer token. Tokens expire after {days} days.', { days: MCP_DAYS })}</p>

      {created ? (
        <div className="mt-3 space-y-2 rounded-md border border-amber-200 bg-amber-50 p-3">
          <p className="text-xs font-semibold text-amber-800">{t('Your new token')}</p>
          <div className="flex items-start gap-2">
            <code className="min-w-0 flex-1 break-all text-xs text-slate-800">{created}</code>
            <button
              type="button"
              onClick={() => void copy()}
              aria-label={copied ? t('Copied') : t('Copy token')}
              title={copied ? t('Copied') : t('Copy token')}
              className="shrink-0 rounded-md border border-sky-200 bg-sky-50 p-1.5 text-sky-700 hover:bg-sky-100"
            >
              <CopyIcon size={14} />
            </button>
          </div>
          <p className="text-xs text-amber-800">{t('Copy this token now. It will not be shown again.')}</p>
          <div className="flex gap-2 pt-1">
            <button type="button" onClick={() => setCreated(null)} className="rounded-md border border-slate-200 px-3 py-2 text-sm text-slate-500 hover:text-slate-900">
              {t('Done')}
            </button>
          </div>
        </div>
      ) : null}

      <form
        className="mt-3 flex gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          if (!busy) void create()
        }}
      >
        <input
          type="text"
          aria-label={t('Connection name')}
          value={label}
          maxLength={60}
          onChange={(event) => setLabel(event.target.value)}
          placeholder={t('Connection name')}
          className="min-w-0 flex-1 rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-sky-400"
        />
        <button type="submit" disabled={busy} className="rounded-md border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-700 disabled:opacity-50">
          {busy ? t('Creating…') : t('Create token')}
        </button>
      </form>

      {items === null ? null : items.length === 0 ? (
        <p className="mt-3 text-xs text-slate-400">{t('No connection yet.')}</p>
      ) : (
        <div className="mt-3">
          <button
            type="button"
            aria-expanded={connectionsOpen}
            onClick={() => setConnectionsOpen((open) => !open)}
            className="flex w-full items-center justify-between gap-2 py-1 text-left text-xs font-semibold text-slate-700 hover:text-slate-900"
          >
            <span>
              {t('Active connections')} ({items.length})
            </span>
            <svg
              width="16"
              height="16"
              viewBox="0 0 20 20"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
              className={`shrink-0 transition-transform ${connectionsOpen ? 'rotate-180' : ''}`}
            >
              <path d="M4.5 7.5 10 13l5.5-5.5" />
            </svg>
          </button>
          {connectionsOpen ? (
            <ul className="mt-1 divide-y divide-slate-100">
              {items.map((item) => (
                <li key={item.id} className="flex items-center justify-between gap-2 py-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm text-slate-900">{item.label}</p>
                    <p className="text-xs text-slate-500">
                      {item.lastUsedAt
                        ? t('Last used {when}', { when: fmtDate(item.lastUsedAt, { day: 'numeric', month: 'short', year: 'numeric' }) })
                        : t('Never used')}
                      {' · '}
                      {item.expired
                        ? t('Expired')
                        : t('Expires {when}', { when: fmtDate(item.expiresAt, { day: 'numeric', month: 'short', year: 'numeric' }) })}
                    </p>
                  </div>
                  <button type="button" onClick={() => void revoke(item.id)} className="shrink-0 rounded-md border border-slate-200 px-3 py-2 text-sm text-slate-500 hover:text-slate-900">
                    {t('Revoke')}
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      )}

      {error ? <p className="mt-2 text-xs text-rose-600">{error}</p> : null}
    </section>
  )
}
