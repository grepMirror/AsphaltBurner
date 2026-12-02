import { useRef, useState } from 'react'
import { useActivities } from '../lib/activities'
import { sourceOf } from '../lib/drive/appArchive'
import { useDrive } from '../lib/drive/DriveProvider'
import { num, useT, type Key } from '../lib/i18n'
import { DRIVE_CONNECTOR_ID } from './DriveCard'
import { DriveIcon } from './icons'
import { Modal } from './Modal'

const BUTTON = 'rounded-xl border px-4 py-3 text-left text-sm font-semibold text-[#E8EAF0] hover:border-[#4A5264] disabled:opacity-50'
const PRIMARY = `${BUTTON} border-sky-300/40 bg-sky-400/10`
const QUIET = `${BUTTON} border-[#262C3B] bg-[#12161E]`
const TEXT = 'mb-4 text-sm leading-relaxed text-[#C5CAD3]'
const SOURCE: Record<'strava' | 'garmin' | 'coros' | 'mixed', Key> = {
  strava: 'Strava',
  garmin: 'Garmin',
  coros: 'COROS',
  mixed: 'mixed sources',
}

/**
 * Activities of this device. With none, a zone takes a Strava or Garmin export zip, and after an import it asks whether
 * the archive goes to Google Drive. With some, the zone is replaced by a summary and a Clear data button.
 */
export function ImportZip() {
  const tr = useT()
  const { ready, activities, importFile, progress, error } = useActivities()
  const drive = useDrive()
  const inputRef = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const [asking, setAsking] = useState(false)
  const [staying, setStaying] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [clearing, setClearing] = useState(false)

  const load = async (file: File | undefined) => {
    if (progress !== null) return
    setNote(null)
    if (!(await importFile(file))) return
    if (drive.configured) setAsking(true)
    else setStaying(true)
  }

  /** Yes: a linked profile is backed up now, an unlinked one is saved to a folder. Signed out, the Drive card is where to log in. */
  const save = async () => {
    setAsking(false)
    if (!drive.signedIn) {
      setNote(tr('Log in first in the Google Drive connector below. Until then the archive stays only in this browser.'))
      document.getElementById(DRIVE_CONNECTOR_ID)?.scrollIntoView({ block: 'center' })
      return
    }
    if (drive.linked) await drive.backupArchive()
    else await drive.saveToDrive()
  }

  const keepLocal = () => {
    setAsking(false)
    setStaying(true)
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
          className={`rounded-xl border border-dashed px-4 py-6 text-center transition-colors ${over ? 'border-sky-300/70 bg-sky-400/15' : 'border-sky-300/30 bg-sky-400/[0.04]'}`}
        >
          <p className="text-sm text-[#E8EAF0]">{tr('Drop a Strava or Garmin export .zip here')}</p>
          <button type="button" disabled={progress !== null} onClick={() => inputRef.current?.click()} className="mt-2 text-xs text-sky-200 underline disabled:opacity-50">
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
          <p className="text-sm text-[#C5CAD3]">
            {tr('{count} activities, {source}, {from} to {to}', {
              count: num(activities.length),
              source: tr(SOURCE[sourceOf(activities)]),
              from: dates[0],
              to: dates[dates.length - 1],
            })}
          </p>
          <button type="button" onClick={() => setClearing(true)} className="rounded-md border border-red-300/40 px-3 py-2 text-sm text-red-200 hover:bg-red-400/10">
            {tr('Clear data')}
          </button>
        </div>
      )}

      {progress ? (
        <p className="mt-2 text-xs text-white/70">
          {tr('Reading {done}/{total}', { done: progress.done, total: progress.total })}
          {progress.label ? ` · ${progress.label}` : ''}
        </p>
      ) : null}
      {error ? <p className="mt-2 text-xs text-red-200">{error}</p> : null}
      {note ? <p className="mt-2 text-xs text-amber-200">{note}</p> : null}

      {asking ? (
        <Modal title={tr('Save the archive in Google Drive?')} icon={<DriveIcon size={22} />} onClose={keepLocal}>
          <p className={TEXT}>
            {tr('The activities are only in this browser. An archive copy in Google Drive keeps them safe and lets another device load them.')}
          </p>
          <div className="flex flex-col gap-2.5">
            <button type="button" onClick={() => void save()} className={PRIMARY}>
              {tr('Yes, save it to Google Drive')}
            </button>
            <button type="button" onClick={keepLocal} className={QUIET}>
              {tr('No, keep it in this browser')}
            </button>
          </div>
        </Modal>
      ) : null}

      {staying ? (
        <Modal title={tr('Kept in this browser')} icon={<DriveIcon size={22} />} onClose={() => setStaying(false)}>
          <p className={TEXT}>
            {tr('The archive is only in this browser. It is not saved in Google Drive until you back it up from the Google Drive connector.')}
          </p>
          <button type="button" onClick={() => setStaying(false)} className={PRIMARY}>
            OK
          </button>
        </Modal>
      ) : null}

      {clearing ? (
        <Modal title={tr('Clear data on this device?')} onClose={() => setClearing(false)}>
          <p className={TEXT}>
            {tr(
              'This deletes everything saved on this device for this profile: the {count} activities, plans, planned sessions, week blocks, name, heart-rate settings, the Garmin login and the Google Drive link. The Google account stays signed in.',
              { count: num(activities.length) },
            )}
          </p>
          <p className={TEXT}>{tr('Files in Google Drive are not deleted. Remove them by hand in Google Drive if you want them gone.')}</p>
          <div className="flex flex-col gap-2.5">
            <button
              type="button"
              onClick={() => {
                setClearing(false)
                setNote(null)
                void drive.clearLocal()
              }}
              className="rounded-xl border border-red-300/40 bg-red-400/10 px-4 py-3 text-left text-sm font-semibold text-red-100 hover:border-red-300/70"
            >
              {tr('Clear data')}
            </button>
            <button type="button" onClick={() => setClearing(false)} className={QUIET}>
              {tr('Cancel')}
            </button>
          </div>
        </Modal>
      ) : null}
    </div>
  )
}