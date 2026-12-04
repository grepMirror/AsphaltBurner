import { useDrive, type DriveStatus } from '../lib/drive/DriveProvider'
import { fmtDate, useT, type Key } from '../lib/i18n'
import { DriveIcon, FolderIcon, RefreshIcon } from './icons'

export const DRIVE_LABEL: Record<DriveStatus, Key> = {
  off: 'Not synced',
  syncing: 'Syncing…',
  saved: 'Synced',
  readonly: 'View only',
  signin: 'Sign in needed',
  error: 'Problem',
}

export const DRIVE_TONE: Record<DriveStatus, string> = {
  off: 'text-slate-400',
  syncing: 'text-sky-700',
  saved: 'text-emerald-600',
  readonly: 'text-amber-700',
  signin: 'text-amber-700',
  error: 'text-rose-600',
}

/** DOM id of the Drive card, so the header badge can open the profile popup on it. */
export const DRIVE_CONNECTOR_ID = 'drive-connector'

const BUTTON = 'rounded-md border px-3 py-2 text-sm disabled:opacity-50'
const PRIMARY = `${BUTTON} border-sky-200 bg-sky-50 text-sky-700 hover:border-sky-400`
const QUIET = `${BUTTON} border-slate-200 bg-white text-slate-500 hover:text-slate-900`
const ICON = 'grid h-9 w-9 place-items-center rounded-md border border-sky-200 bg-sky-50 text-sky-600 disabled:opacity-50'

/** Google Drive of the active profile. Signed out it only offers sign-in; signed in it syncs the profile. */
export function DriveCard() {
  const t = useT()
  const drive = useDrive()
  const { linked, status, message, signedIn } = drive
  const busy = status === 'syncing'
  const label = !signedIn ? t('Not connected') : linked ? t(DRIVE_LABEL[status]) : t('Connected')
  const tone = !signedIn ? 'text-slate-400' : linked ? DRIVE_TONE[status] : 'text-emerald-600'

  if (!drive.configured) {
    return (
      <section id={DRIVE_CONNECTOR_ID} className="rounded-xl border border-slate-200 bg-white p-4">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
          <DriveIcon />
          Google Drive
        </h3>
        <p className="mt-1 text-xs text-slate-500">
          {t('Not set up on this build. It needs VITE_GOOGLE_CLIENT_ID, VITE_GOOGLE_API_KEY and VITE_GOOGLE_APP_ID.')}
        </p>
      </section>
    )
  }

  return (
    <section id={DRIVE_CONNECTOR_ID} className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
          <DriveIcon />
          Google Drive
        </h3>
        <span className={`text-xs ${tone}`}>{label}</span>
      </div>
      {signedIn && drive.email ? <p className="mt-1 truncate text-xs text-slate-500">{drive.email}</p> : null}
      {drive.archiveHint ? <p className="mt-2 text-xs text-amber-700">{drive.archiveHint}</p> : null}

      {!signedIn ? (
        <div className="mt-3">
          <button type="button" disabled={busy} onClick={() => void drive.signIn()} className={PRIMARY}>
            {t('Sign in')}
          </button>
        </div>
      ) : (
        <div className="mt-3 space-y-2">
          {linked ? (
            <>
              <p className="text-xs text-slate-500">{t('Folder: {name}', { name: linked.folderName ?? t('not shown') })}</p>
              <p className="text-xs text-slate-500">
                {t('Last sync: {when}', {
                  when: linked.lastSyncAt ? fmtDate(linked.lastSyncAt, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : t('never'),
                })}
              </p>
              <p className="text-xs text-slate-500">
                {linked.archiveId ? t('Archive: backed up in Drive') : t('Archive: not backed up')}
              </p>
              {linked.canEdit ? null : (
                <p className="text-xs text-amber-700">{t('You have view access to this file. Your changes stay on this device.')}</p>
              )}
            </>
          ) : (
            <p className="text-xs text-slate-500">
              {t('To load existing data, choose both your profile file and your archive in the Drive chooser.')}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {linked ? (
              <>
                <button type="button" disabled={busy} onClick={() => void drive.syncNow()} aria-label={t('Sync now')} title={t('Sync now')} className={ICON}>
                  <RefreshIcon className={busy ? 'animate-spin' : ''} />
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void drive.changeFolder()}
                  aria-label={t('Change Drive folder')}
                  title={t('Change Drive folder')}
                  className={ICON}
                >
                  <FolderIcon />
                </button>
              </>
            ) : (
              <>
                <button type="button" disabled={busy} onClick={() => void drive.linkFiles()} className={PRIMARY}>
                  {t('Choose Drive files')}
                </button>
                <button type="button" disabled={busy} onClick={() => void drive.saveToDrive()} className={QUIET}>
                  {t('Save in a folder')}
                </button>
              </>
            )}
            {linked ? (
              <button type="button" disabled={busy} onClick={() => void drive.backupArchive()} className={QUIET}>
                {t('Back up archive')}
              </button>
            ) : null}
            <button type="button" onClick={drive.logOut} className={QUIET}>
              {t('Log out')}
            </button>
          </div>
        </div>
      )}

      {message ? (
        <p className={`mt-2 text-xs ${status === 'error' || status === 'signin' ? 'text-rose-600' : 'text-slate-500'}`}>{message}</p>
      ) : null}
    </section>
  )
}
