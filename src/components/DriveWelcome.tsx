import { useEffect, useState } from 'react'
import { useActivities } from '../lib/activities'
import { dismissWelcome, welcomeDismissed } from '../lib/google/auth'
import { useDrive } from '../lib/drive/DriveProvider'
import { ARCHIVE_FILE, PROFILE_FILE } from '../lib/drive/profileDoc'
import { useT } from '../lib/i18n'
import { DriveIcon } from './icons'
import { Modal } from './Modal'

const OPTION = 'rounded-xl border px-4 py-3 text-left text-sm font-semibold text-[#E8EAF0] hover:border-[#4A5264] disabled:opacity-50'
const PRIMARY = `${OPTION} border-sky-300/40 bg-sky-400/10`
const QUIET = `${OPTION} border-[#262C3B] bg-[#12161E]`
const TEXT = 'mb-4 text-sm leading-relaxed text-[#C5CAD3]'

/**
 * Arrival window. Offers to connect Google Drive to save or load a profile. A profile that is linked but signed out
 * gets a sign-in only. "Not now" holds for the tab session, a refresh included; Log out lifts it.
 */
export function DriveWelcome() {
  const t = useT()
  const drive = useDrive()
  const { ready } = useActivities()
  const [dismissed, setDismissed] = useState(welcomeDismissed)
  // The second step, shown after "Not now" on a profile that is not in Drive: its data stays in this browser.
  const [warned, setWarned] = useState(false)

  // Log out clears the flag, so the next account is offered the window again.
  useEffect(() => {
    setDismissed(welcomeDismissed())
  }, [drive.signedIn])

  if (!drive.configured || !ready || drive.prompt || drive.status === 'syncing' || dismissed) return null
  const reconnect = drive.linked !== null
  if (reconnect && drive.signedIn) return null

  const later = () => {
    dismissWelcome()
    setWarned(false)
    setDismissed(true)
  }

  if (reconnect) {
    return (
      <Modal title={t('Sign in to Google Drive')} icon={<DriveIcon size={22} />} onClose={later}>
        <p className={TEXT}>
          {t('This profile is linked to Google Drive, but the sign-in has ended. Sign in to resume syncing it. The data on this device is unchanged.')}
        </p>
        <div className="flex flex-col gap-2.5">
          <button type="button" onClick={() => void drive.signIn()} className={PRIMARY}>
            {t('Sign in')}
          </button>
          <button type="button" onClick={later} className={QUIET}>
            {t('Not now')}
          </button>
        </div>
      </Modal>
    )
  }

  if (warned) {
    return (
      <Modal title={t('Not saved in Drive')} icon={<DriveIcon size={22} />} onClose={later}>
        <p className={TEXT}>
          {t('Your data is not saved except in this browser. The "Not saved" badge in the header stays as a reminder until you connect Google Drive.')}
        </p>
        <button type="button" onClick={later} className={PRIMARY}>
          OK
        </button>
      </Modal>
    )
  }

  return (
    <Modal title="Google Drive" icon={<DriveIcon size={22} />} onClose={() => setWarned(true)}>
      {drive.signedIn ? (
        <>
          <p className={TEXT}>{t('Save this profile to Google Drive, or load one that is already there.')}</p>
          <div className="flex flex-col gap-2.5">
            <button type="button" onClick={() => void drive.saveToDrive()} className={PRIMARY}>
              {t('Save to Drive')}
            </button>
            <button type="button" onClick={() => void drive.linkFiles()} className={QUIET}>
              {t('Load from Drive')}
              <span className="mt-1 block text-xs font-normal leading-relaxed text-[#9AA3B5]">
                {t('In the Drive chooser, select both your profile file ("{profile}") and your archive ("{archive}"). Files shared with you are under "Shared with me".', {
                  profile: PROFILE_FILE,
                  archive: ARCHIVE_FILE,
                })}
              </span>
            </button>
            <button type="button" onClick={() => setWarned(true)} className={QUIET}>
              {t('Not now')}
            </button>
          </div>
        </>
      ) : (
        <>
          <p className={TEXT}>{t('Save to or load from Google Drive? Connect the Google account that holds your data.')}</p>
          <div className="flex flex-col gap-2.5">
            <button type="button" onClick={() => void drive.signIn()} className={PRIMARY}>
              {t('Connect Google Drive')}
            </button>
            <button type="button" onClick={() => setWarned(true)} className={QUIET}>
              {t('Not now')}
            </button>
          </div>
        </>
      )}
    </Modal>
  )
}
