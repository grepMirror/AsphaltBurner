import { useEffect, useRef, useState } from 'react'
import { useActivities } from '../lib/activities'
import { isArchiveRow, sourceOf } from '../lib/drive/appArchive'
import { useSync } from '../lib/server/SyncProvider'
import { num, useT, type Key } from '../lib/i18n'
import { Modal } from './Modal'
import { BTN_DANGER, BTN_PRIMARY, BTN_SECONDARY } from './ui'

const TEXT = 'mb-4 text-sm leading-relaxed text-slate-600'
const SOURCE: Record<'strava' | 'garmin' | 'coros' | 'mixed', Key> = {
  strava: 'Strava',
  garmin: 'Garmin',
  coros: 'COROS',
  mixed: 'mixed sources',
}

/** Anchor for the post-sign-up redirect: the profile popup scrolls here. */
export const IMPORT_ZONE_ID = 'import-zone'
/** How long the drop zone stays highlighted after the redirect. */
const HIGHLIGHT_MS = 2500

type Props = {
  /** Clears plans, heart rate, connectors and local activities for this profile. */
  onWipeLocal: () => Promise<void>
  /** Briefly rings the drop zone (set right after sign-up). */
  highlight?: boolean
}

/**
 * Activities of this device, and the history the account keeps on the server.
 * - Upload to server: only while the server holds no imported zip history yet.
 * - Replace history data: only once the server holds one; the drop zone opens again.
 * - Erase: removes the data on this device and on the server, after a confirmation.
 */
export function ImportZip({ onWipeLocal, highlight = false }: Props) {
  const tr = useT()
  const { ready, activities, importFile, progress, error, clear, disconnectGarmin, disconnectCoros } = useActivities()
  const sync = useSync()
  const inputRef = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const [glow, setGlow] = useState(false)
  /** The drop zone is open to replace the history. */
  const [replacing, setReplacing] = useState(false)
  /** A replacement file waiting for the user's confirmation (the server history would go). */
  const [pending, setPending] = useState<File | null>(null)
  /** After a first import on an account without server history: ask whether to upload it. */
  const [asking, setAsking] = useState(false)
  const [staying, setStaying] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [uploadError, setUploadError] = useState<string | null>(null)
  const [erasing, setErasing] = useState(false)
  const [eraseBusy, setEraseBusy] = useState(false)
  const [eraseError, setEraseError] = useState<string | null>(null)

  useEffect(() => {
    if (!highlight) return
    setGlow(true)
    const timer = window.setTimeout(() => setGlow(false), HIGHLIGHT_MS)
    return () => window.clearTimeout(timer)
  }, [highlight])

  const archiveCount = activities.filter(isArchiveRow).length
  /** Local zip history the server does not hold yet. */
  const uploadable = sync.archiveOnServer === false && archiveCount > 0
  const canReplace = sync.archiveOnServer === true

  const upload = async () => {
    setAsking(false)
    setUploading(true)
    setUploadError(null)
    const failure = await sync.migrateArchive()
    setUploading(false)
    if (failure) setUploadError(failure)
  }

  /** Imports a zip over the history: the server copy is replaced once the new one is read. */
  const replaceWith = async (file: File) => {
    if (!(await importFile(file, { replace: true }))) return
    setReplacing(false)
    setPending(null)
    setUploading(true)
    setUploadError(null)
    const failure = await sync.migrateArchive({ replace: true })
    setUploading(false)
    if (failure) setUploadError(failure)
  }

  const firstImport = async (file: File) => {
    if (!(await importFile(file))) return
    // The server already holds the history: nothing to ask.
    if (sync.archiveOnServer !== true) setAsking(true)
  }

  const drop = (file: File | undefined) => {
    if (!file || progress !== null) return
    if (!file.name.toLowerCase().endsWith('.zip')) {
      void importFile(file)
      return
    }
    if (replacing) {
      // Ask before the server history is wiped out.
      if (sync.archiveOnServer === true) setPending(file)
      else void replaceWith(file)
      return
    }
    void firstImport(file)
  }

  const erase = async () => {
    setEraseBusy(true)
    setEraseError(null)
    try {
      // The server goes first: if it fails, nothing on this device is removed either.
      if (sync.signedIn) await sync.eraseAccountData()
      await clear()
      await disconnectGarmin()
      await disconnectCoros()
      await onWipeLocal()
      setErasing(false)
    } catch (cause) {
      setEraseError(cause instanceof Error ? cause.message : tr('Something went wrong. Try again.'))
    } finally {
      setEraseBusy(false)
    }
  }

  const dates = activities.map((activity) => activity.date).sort()
  const dropZone = (
    <div
      onDragOver={(event) => {
        event.preventDefault()
        if (progress === null) setOver(true)
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        event.preventDefault()
        setOver(false)
        drop(event.dataTransfer.files[0])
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
          drop(event.target.files?.[0])
          event.target.value = ''
        }}
      />
      {replacing ? (
        <div className="mt-3">
          <button type="button" onClick={() => setReplacing(false)} className="text-xs text-slate-500 underline">
            {tr('Cancel')}
          </button>
        </div>
      ) : null}
    </div>
  )

  return (
    <div id={IMPORT_ZONE_ID} className={`rounded-xl transition-shadow duration-500 ${glow ? 'ring-2 ring-sky-400 ring-offset-4 ring-offset-white' : ''}`}>
      {!ready ? null : replacing || activities.length === 0 ? (
        dropZone
      ) : (
        <p className="text-sm text-slate-600">
          {tr('{count} activities, {source}, {from} to {to}', {
            count: num(activities.length),
            source: tr(SOURCE[sourceOf(activities)]),
            from: dates[0]?.slice(0, 10),
            to: dates[dates.length - 1]?.slice(0, 10),
          })}
        </p>
      )}

      {ready && !replacing ? (
        <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
          {uploadable ? (
            <button type="button" disabled={uploading} onClick={() => void upload()} className={`${BTN_PRIMARY} disabled:opacity-50`}>
              {uploading ? tr('Uploading…') : tr('Upload to server')}
            </button>
          ) : null}
          {canReplace ? (
            <button type="button" disabled={uploading || progress !== null} onClick={() => setReplacing(true)} className={`${BTN_SECONDARY} disabled:opacity-50`}>
              {tr('Replace history data')}
            </button>
          ) : null}
          <button type="button" onClick={() => setErasing(true)} className={BTN_DANGER}>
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
      {uploadError ? <p className="mt-2 text-xs text-rose-600">{uploadError}</p> : null}

      {asking ? (
        <Modal title={tr('Upload the archive to your account?')} onClose={() => setStaying(true)}>
          <p className={TEXT}>
            {tr('The activities are only in this browser. Uploading them to the server keeps them safe and lets another device load them.')}
          </p>
          <div className="flex flex-col gap-2.5">
            <button type="button" onClick={() => void upload()} className={BTN_PRIMARY}>
              {tr('Yes, upload to the server')}
            </button>
            <button
              type="button"
              onClick={() => {
                setAsking(false)
                setStaying(true)
              }}
              className={BTN_SECONDARY}
            >
              {tr('No, keep it in this browser')}
            </button>
          </div>
        </Modal>
      ) : null}

      {staying ? (
        <Modal title={tr('Kept in this browser')} onClose={() => setStaying(false)}>
          <p className={TEXT}>{tr('The archive is only in this browser for now.')}</p>
          <button type="button" onClick={() => setStaying(false)} className={BTN_PRIMARY}>
            OK
          </button>
        </Modal>
      ) : null}

      {pending ? (
        <Modal
          title={tr('Replace your history?')}
          onClose={() => {
            if (!uploading) setPending(null)
          }}
        >
          <p className={TEXT}>
            {tr(
              'Your previous history ({count} activities from archives) will be erased from this device and from the server, then replaced by this archive. Live Garmin and COROS activities are kept. This cannot be undone.',
              { count: num(archiveCount) },
            )}
          </p>
          <div className="flex flex-col gap-2.5">
            <button type="button" disabled={uploading} onClick={() => void replaceWith(pending)} className={`${BTN_DANGER} disabled:opacity-50`}>
              {uploading ? tr('Replacing…') : tr('Yes, replace my history')}
            </button>
            <button type="button" disabled={uploading} onClick={() => setPending(null)} className={`${BTN_SECONDARY} disabled:opacity-50`}>
              {tr('Cancel')}
            </button>
          </div>
        </Modal>
      ) : null}

      {erasing ? (
        <Modal
          title={tr('Erase all your data?')}
          onClose={() => {
            if (!eraseBusy) setErasing(false)
          }}
        >
          <p className={TEXT}>{tr('This erases everything saved for this profile, on this device and on the server: the {count} activities, plans, planned sessions, week blocks, heart-rate settings, and the Garmin and COROS logins. This cannot be undone.', { count: num(activities.length) })}</p>
          {eraseError ? <p className="mb-4 break-words text-xs text-rose-600">{eraseError}</p> : null}
          <div className="flex flex-col gap-2.5">
            <button type="button" disabled={eraseBusy} onClick={() => void erase()} className={`${BTN_DANGER} disabled:opacity-50`}>
              {eraseBusy ? tr('Erasing…') : tr('Erase everything')}
            </button>
            <button type="button" disabled={eraseBusy} onClick={() => setErasing(false)} className={`${BTN_SECONDARY} disabled:opacity-50`}>
              {tr('Cancel')}
            </button>
          </div>
        </Modal>
      ) : null}
    </div>
  )
}
