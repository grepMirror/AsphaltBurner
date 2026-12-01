import { useEffect, useId, useState, type ReactNode } from 'react'
import { NAME_MAX, type HrSettings, type Profile } from '../lib/profiles'
import { LANGS, setLang, useLang, useT, type Lang } from '../lib/i18n'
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

/** Profile popup: the name, the language, the heart rate, the activities import and the connectors. */
export function ProfileModal({ profile, revision, focusDrive = false, onRename, onHr, onClose }: Props) {
  const t = useT()
  const lang = useLang()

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
          <ConnectorsPanel />
        </Section>

        <div className="flex items-center gap-3">
          <button type="button" onClick={onClose} className="min-w-0 flex-1 rounded-2xl bg-[#E8EAF0] py-3 text-sm font-semibold text-[#0B0D12] hover:bg-white">
            {t('Done')}
          </button>
          <LanguageToggle lang={lang} />
        </div>
      </div>
    </Modal>
  )
}

/** Compact language switch at the bottom of the popup. One press flips between French and English. */
function LanguageToggle({ lang }: { lang: Lang }) {
  const t = useT()
  const next = lang === 'fr' ? 'en' : 'fr'
  const label = LANGS.find((item) => item.id === next)?.label ?? next
  return (
    <button
      type="button"
      aria-label={t('Language')}
      title={label}
      onClick={() => setLang(next)}
      className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl border border-[#262C3B] bg-[#12161E] text-[#E8EAF0] hover:border-[#4A5264]"
    >
      <GlobeIcon />
    </button>
  )
}

function GlobeIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="10" cy="10" r="7.25" />
      <path d="M3 10h14M10 2.75c2 2.4 3 4.7 3 7.25s-1 4.85-3 7.25M10 2.75c-2 2.4-3 4.7-3 7.25s1 4.85 3 7.25" />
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
