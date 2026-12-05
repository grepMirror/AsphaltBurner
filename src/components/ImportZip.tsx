import { useRef, useState } from 'react'
import { useActivities } from '../lib/activities'
import { sourceOf } from '../lib/drive/appArchive'
import { useSync } from '../lib/server/SyncProvider'
import { num, useT, type Key } from '../lib/i18n'
import { SYNC_CONNECTOR_ID } from './SyncCard'
import { Modal } from './Modal'

const BUTTON = 'rounded-xl border px-4 py-3 text-left text-sm font-semibold disabled:opacity-50'
const PRIMARY = `${BUTTON} border-sky-200 bg-sky-50 text-sky-700 hover:border-sky-400`
const QUIET = `${BUTTON} border-slate-200 bg-white text-slate-600 hover:border-sky-300`
const TEXT = 'mb-4 text-sm leading-relaxed text-slate-600'
const SOURCE: Record<'strava' | 'garmin' | 'coros' | 'mixed', Key> = {
  strava: 'Strava',
  garmin: 'Garmin',
  coros: 'COROS',
  mixed: 'mixed sources',
}

type Props = {
  /** Clears plans, heart rate, connectors and local activities for this profile. */
  onWipeLocal: () => Promise<void>
}

/**
 * Activities of this device. After an import it offers to upload the archive to the account sync server.
 */
export function ImportZip({ onWipeLocal }: Props) {
  const tr = useT()
  const { ready, activities, importFile, progress, error, clear, disconnectGarmin, disconnectCoros } = useActivities()
  const sync = useSync()
  const inputRef = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const [asking, setAsking] = useState(false)
  const [staying, setStaying] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [clearing, setClearing] = useState(false)
  const [wiping, setWiping] = useState(false)

  const load = async (file: File | undefined) => {
    if (progress !== null) return
    setNote(null)
    if (!(await importFile(file))) return
    setAsking(true)
  }

  const save = async () => {
    setAsking(false)
    if (!sync.signedIn) {
      setNote(tr('Log in first in the account sync connector below. Until then the archive stays only in this browser.'))
      document.getElementById(SYNC_CONNECTOR_ID)?.scrollIntoView({ block: 'center' })
      return
    }
    await sync.migrateArchive()
  }

  const keepLocal = () => {
    setAsking(false)
    setStaying(true)
  }

  const wipe = async () => {
    setWiping(true)
    setNote(null)
    try {
      await clear()
      await disconnectGarmin()
      await disconnectCoros()
      await onWipeLocal()
    } finally {
      setWiping(false)
      setClearing(false)
    }
  }

  const dates = activities.map((activity) => activity.date).sort()

  return (
    <div>
      {!ready ? null : activities.length === 0 ? (
        <div
          onDragOver={(event) => {
            event.preventDefault()
            if (progress === null) setOver(true)
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(event) => {
            event.preventDefault()
            setOver(false)
            void load(event.dataTransfer.files[0])
          }}
          className={`rounded-xl border border-dashed px-4 py-6 text-center transition-colors ${over ? 'border-sky-400 bg-sky-50' : 'border-slate-200 bg-breeze'}`}
        >
          <p className="text-sm text-slate-900">{tr('Drop a Strava or Garmin export .zip here')}</p>
          <button type="button" disabled={progress !== null} onClick={() => inputRef.current?.click()} className="mt-2 text-xs text-sky-700 underline disabled:opacity-50">
            {progress ? tr('Importing…') : tr('or choose the file')}
          </button>
          <input
            ref={inputRef}
            className="sr-only"
            type="file"
            accept=".zip,application/zip"
            disabled={progress !== null}
            onChange={(event) => {
              void load(event.target.files?.[0])
              event.target.value = ''
            }}
          />
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-slate-600">
            {tr('{count} activities, {source}, {from} to {to}', {
              count: num(activities.length),
              source: tr(SOURCE[sourceOf(activities)]),
              from: dates[0],
              to: dates[dates.length - 1],
            })}
          </p>
        </div>
      )}

      {ready ? (
        <div className="mt-3 flex justify-end">
          <button type="button" onClick={() => setClearing(true)} className="rounded-md border border-rose-200 px-3 py-2 text-sm text-rose-600 hover:bg-rose-50">
            {tr('Clear data')}
          </button>
        </div>
      ) : null}

      {progress ? (
        <p className="mt-2 text-xs text-slate-500">
          {tr('Reading {done}/{total}', { done: progress.done, total: progress.total })}
          {progress.label ? ` · ${progress.label}` : ''}
        </p>
      ) : null}
      {error ? <p className="mt-2 text-xs text-rose-600">{error}</p> : null}
      {note ? <p className="mt-2 text-xs text-amber-700">{note}</p> : null}

      {asking ? (
        <Modal title={tr('Upload the archive to your account?')} onClose={keepLocal}>
          <p className={TEXT}>
            {tr('The activities are only in this browser. Uploading them to the server keeps them safe and lets another device load them.')}
          </p>
          <div className="flex flex-col gap-2.5">
            <button type="button" onClick={() => void save()} className={PRIMARY}>
              {tr('Yes, upload to the server')}
            </button>
            <button type="button" onClick={keepLocal} className={QUIET}>
              {tr('No, keep it in this browser')}
            </button>
          </div>
        </Modal>
      ) : null}

      {staying ? (
        <Modal title={tr('Kept in this browser')} onClose={() => setStaying(false)}>
          <p className={TEXT}>
            {tr('The archive is only in this browser. Upload it from the account sync connector when you want.')}
          </p>
          <button type="button" onClick={() => setStaying(false)} className={PRIMARY}>
            OK
          </button>
        </Modal>
      ) : null}

      {clearing ? (
        <Modal title={tr('Clear data on this device?')} onClose={() => {
          if (!wiping) setClearing(false)
        }}>
          <p className={TEXT}>
            {tr(
              'This deletes everything saved on this device for this profile: the {count} activities, plans, planned sessions, week blocks, heart-rate settings, and the Garmin and COROS logins. Server data is not deleted. This cannot be undone.',
              { count: num(activities.length) },
            )}
          </p>
          <div className="flex flex-col gap-2.5">
            <button
              type="button"
              disabled={wiping}
              onClick={() => void wipe()}
              className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-left text-sm font-semibold text-rose-700 hover:border-rose-300 disabled:opacity-50"
            >
              {tr('Clear data')}
            </button>
            <button type="button" disabled={wiping} onClick={() => setClearing(false)} className={QUIET}>
              {tr('Cancel')}
            </button>
          </div>
        </Modal>
      ) : null}
    </div>
  )
}
