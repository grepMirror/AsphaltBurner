import { useEffect, useId, useState, type ReactNode } from 'react'
import { NAME_MAX, type HrSettings, type Profile } from '../lib/profiles'
import { setLang, useLang, useT, type Lang } from '../lib/i18n'
import { useSync } from '../lib/server/SyncProvider'
import { ConnectorsPanel } from './Connectors'
import { SYNC_CONNECTOR_ID } from './SyncCard'
import { HeartRatePanel } from './HeartRatePanel'
import { ImportZip } from './ImportZip'
import { Modal } from './Modal'
import { BTN_PRIMARY, INPUT, LABEL, SECTION_TITLE } from './ui'

type Props = {
  profile: Profile
  revision: number
  focusDrive?: boolean
  onRename: (name: string) => void
  onHr: (patch: Partial<HrSettings>) => void
  onWipeLocal: () => Promise<void>
  onClose: () => void
}

/** Profile popup: the name, the heart rate, the activities import, the connectors and the language. */
export function ProfileModal({ profile, revision, focusDrive = false, onRename, onHr, onWipeLocal, onClose }: Props) {
  const t = useT()
  const sync = useSync()
  const lockedName = sync.signedIn ? sync.user?.username ?? profile.name : null

  useEffect(() => {
    if (!focusDrive) return
    document.getElementById(SYNC_CONNECTOR_ID)?.scrollIntoView({ block: 'center' })
  }, [focusDrive])

  return (
    <Modal title={t('Profile')} onClose={onClose} wide>
      <div className="flex flex-col gap-6">
        {lockedName ? (
          <NameField key={`locked:${lockedName}`} value={lockedName} locked onCommit={() => undefined} />
        ) : (
          <NameField key={revision} value={profile.name} onCommit={onRename} />
        )}

        <Section title={t('Heart rate')}>
          <HeartRatePanel key={revision} values={profile} onChange={onHr} />
        </Section>

        <Section title={t('Activities')}>
          <ImportZip onWipeLocal={onWipeLocal} />
        </Section>

        <Section title={t('Connectors')}>
          <ConnectorsPanel profileName={profile.name} />
        </Section>

        <LanguageSwitch />

        <button type="button" onClick={onClose} className={`w-full ${BTN_PRIMARY}`}>
          {t('Done')}
        </button>
      </div>
    </Modal>
  )
}

function LanguageSwitch() {
  const t = useT()
  const lang = useLang()
  return (
    <div role="group" aria-label={t('Language')} className="flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
      <LangOption id="fr" active={lang === 'fr'} label="Français" flag={<FrenchFlag />} />
      <LangOption id="en" active={lang === 'en'} label="English" flag={<BritishFlag />} />
    </div>
  )
}

function LangOption({ id, active, label, flag }: { id: Lang; active: boolean; label: string; flag: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      aria-label={label}
      title={label}
      onClick={() => setLang(id)}
      className={`flex flex-1 items-center justify-center gap-2 rounded-md px-3 py-2 transition-colors ${
        active ? 'bg-white text-sky-700 shadow-sm' : 'text-slate-400 hover:text-slate-600'
      }`}
    >
      {flag}
      <span className="text-xs font-medium">{label}</span>
    </button>
  )
}

function FrenchFlag() {
  return (
    <svg width="18" height="12" viewBox="0 0 18 12" aria-hidden="true" className="shrink-0 overflow-hidden rounded-[2px]">
      <rect width="6" height="12" fill="#002395" />
      <rect x="6" width="6" height="12" fill="#fff" />
      <rect x="12" width="6" height="12" fill="#ED2939" />
    </svg>
  )
}

function BritishFlag() {
  return (
    <svg width="18" height="12" viewBox="0 0 18 12" aria-hidden="true" className="shrink-0 overflow-hidden rounded-[2px]">
      <rect width="18" height="12" fill="#012169" />
      <path d="M0 0 18 12M18 0 0 12" stroke="#fff" strokeWidth="2.4" />
      <path d="M0 0 18 12M18 0 0 12" stroke="#C8102E" strokeWidth="1.2" />
      <path d="M9 0v12M0 6h18" stroke="#fff" strokeWidth="4" />
      <path d="M9 0v12M0 6h18" stroke="#C8102E" strokeWidth="2.2" />
    </svg>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className={SECTION_TITLE}>{title}</h3>
      {children}
    </section>
  )
}

function NameField({ value, onCommit, locked = false }: { value: string; onCommit: (name: string) => void; locked?: boolean }) {
  const t = useT()
  const id = useId()
  const [draft, setDraft] = useState(value)
  const commit = () => {
    if (locked) return
    if (draft.trim() === '') {
      setDraft(value)
      return
    }
    onCommit(draft)
    setDraft(draft.replace(/\s+/g, ' ').trim().slice(0, NAME_MAX))
  }
  return (
    <div>
      <label htmlFor={id} className={LABEL}>
        {t('Name')}
      </label>
      <input
        id={id}
        value={locked ? value : draft}
        maxLength={NAME_MAX}
        readOnly={locked}
        disabled={locked}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur()
        }}
        className={`${INPUT}${locked ? ' cursor-not-allowed bg-slate-50 text-slate-600' : ''}`}
      />
      {locked ? <p className="mt-1 text-xs text-slate-400">{t('Account username. Sign out to choose a local display name.')}</p> : null}
    </div>
  )
}
