import { useT } from '../lib/i18n'
import { Modal } from './Modal'
import { BTN_PRIMARY, BTN_SECONDARY } from './ui'

const STRAVA_ARCHIVE = 'https://www.strava.com/athlete/delete_your_account'
const GARMIN_EXPORT = 'https://www.garmin.com/en-US/account/datamanagement/exportdata/'
const TEXT = 'mb-4 text-sm leading-relaxed text-slate-600'

/** Shown once after a sign-up: where to get the Strava or Garmin archive, and where to drop it. */
export function WelcomeModal({ onDone }: { onDone: () => void }) {
  const t = useT()
  return (
    <Modal title={t('Welcome to AsphaltBurner')} onClose={onDone}>
      <p className={TEXT}>
        {t('Your account is ready. Bring your past activities with you: request your archive from Strava or Garmin, then drop the .zip file in the Activities section.')}
      </p>
      <div className="flex flex-col gap-2.5">
        <a href={STRAVA_ARCHIVE} target="_blank" rel="noreferrer" className={BTN_SECONDARY}>
          {t('Request your Strava archive')}
        </a>
        <a href={GARMIN_EXPORT} target="_blank" rel="noreferrer" className={BTN_SECONDARY}>
          {t('Request your Garmin export')}
        </a>
      </div>
      <p className="mt-3 text-xs text-slate-500">{t('The archive arrives by email. Then drop the .zip here.')}</p>
      <button type="button" onClick={onDone} className={`mt-5 w-full ${BTN_PRIMARY}`}>
        {t('Got it')}
      </button>
    </Modal>
  )
}
