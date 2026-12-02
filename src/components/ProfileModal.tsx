import { useEffect, useId, useState, type ReactNode } from 'react'
import { NAME_MAX, type HrSettings, type Profile } from '../lib/profiles'
import { setLang, useLang, useT, type Lang } from '../lib/i18n'
import { ConnectorsPanel } from './Connectors'
import { DRIVE_CONNECTOR_ID } from './DriveCard'
import { HeartRatePanel } from './HeartRatePanel'
import { ImportZip } from './ImportZip'
import { Modal } from './Modal'

type Props = {
  profile: Profile
  /** Bumped when a sync or an erase changed the profile under the screen, so the fields start again from it. */
  revision: number
  /** Scrolls the popup to the Google Drive connector when it opens. */
  focusDrive?: boolean
  onRename: (name: string) => void
  onHr: (patch: Partial<HrSettings>) => void
  onClose: () => void
}

/** Profile popup: the name, the heart rate, the activities import, the connectors and the language. */
export function ProfileModal({ profile, revision, focusDrive = false, onRename, onHr, onClose }: Props) {
  const t = useT()

  useEffect(() => {
    if (!focusDrive) return
    document.getElementById(DRIVE_CONNECTOR_ID)?.scrollIntoView({ block: 'center' })
  }, [focusDrive])

  return (
    <Modal title={t('Profile')} onClose={onClose} wide>
      <div className="flex flex-col gap-6">
        <NameField key={revision} value={profile.name} onCommit={onRename} />

        <Section title={t('Heart rate')}>
          <HeartRatePanel key={revision} values={profile} onChange={onHr} />
        </Section>

        <Section title={t('Activities')}>
          <ImportZip />
        </Section>

        <Section title={t('Connectors')}>
          <ConnectorsPanel profileName={profile.name} />
        </Section>

        <LanguageSwitch />

        <button type="button" onClick={onClose} className="w-full rounded-2xl bg-[#E8EAF0] py-3 text-sm font-semibold text-[#0B0D12] hover:bg-white">
          {t('Done')}
        </button>
      </div>
    </Modal>
  )
}

/** Language switch under the connectors. French and English flags; the active side is lit. */
function LanguageSwitch() {
  const t = useT()
  const lang = useLang()
  return (
    <div role="group" aria-label={t('Language')} className="flex rounded-md bg-white/5 p-0.5">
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
      className={`flex flex-1 items-center justify-center gap-2 rounded px-3 py-2 ${active ? 'bg-white/15 text-white' : 'text-white/45 hover:text-white/70'}`}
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
      <h3 className="mb-3 text-[11px] font-medium uppercase tracking-[0.14em] text-[#9AA3B5]">{title}</h3>
      {children}
    </section>
  )
}

/** Name of the profile. Saved when the field loses focus or on Enter; an empty name goes back to the old one. */
function NameField({ value, onCommit }: { value: string; onCommit: (name: string) => void }) {
  const t = useT()
  const id = useId()
  const [draft, setDraft] = useState(value)
  const commit = () => {
    if (draft.trim() === '') {
      setDraft(value)
      return
    }
    onCommit(draft)
    setDraft(draft.replace(/\s+/g, ' ').trim().slice(0, NAME_MAX))
  }
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-[11px] font-medium uppercase tracking-[0.14em] text-[#9AA3B5]">
        {t('Name')}
      </label>
      <input
        id={id}
        value={draft}
        maxLength={NAME_MAX}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur()
        }}
        className="w-full rounded-xl border border-[#1E2330] bg-[#0F1218] px-3.5 py-2.5 text-sm text-[#E8EAF0] outline-none focus:border-[#4A5264]"
      />
    </div>
  )
}
