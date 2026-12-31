import { useEffect, useId, useState, type ReactNode } from 'react'
import { NAME_MAX, type HrSettings, type Profile } from '../lib/profiles'
import { useT } from '../lib/i18n'
import { useSync } from '../lib/server/SyncProvider'
import { InviteButton, LogoutButton } from './AccountActions'
import { CONNECTORS_ID, ConnectorsPanel } from './Connectors'
import { HeartRatePanel } from './HeartRatePanel'
import { ImportZip, IMPORT_ZONE_ID } from './ImportZip'
import { LanguageSwitch } from './LanguageSwitch'
import { PasswordPanel } from './PasswordPanel'
import { SharingPanel } from './SharingPanel'
import { Modal } from './Modal'
import { INPUT, LABEL, SECTION_TITLE } from './ui'

type Props = {
  profile: Profile
  revision: number
  /** Scrolls to and rings the archive drop zone (set right after sign-up). */
  focusImport?: boolean
  /** Scrolls to the connectors (set by the reconnect warning). */
  focusConnectors?: boolean
  onRename: (name: string) => void
  onHr: (patch: Partial<HrSettings>) => void
  onWipeLocal: () => Promise<void>
  onClose: () => void
}

/** Profile popup: the name, the heart rate, the activities import, the connectors, the language and the account. */
export function ProfileModal({ profile, revision, focusImport = false, focusConnectors = false, onRename, onHr, onWipeLocal, onClose }: Props) {
  const t = useT()
  const sync = useSync()
  // While acting as an athlete the name is the athlete's account username.
  const lockedName = sync.signedIn ? (sync.actingAs ?? sync.user)?.username ?? profile.name : null

  useEffect(() => {
    if (focusImport) document.getElementById(IMPORT_ZONE_ID)?.scrollIntoView({ block: 'center' })
    else if (focusConnectors) document.getElementById(CONNECTORS_ID)?.scrollIntoView({ block: 'start' })
  }, [focusImport, focusConnectors])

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

        {/* An athlete's activities and connector logins are never imported or started from a coach's device. */}
        {sync.actingAs ? null : (
          <Section title={t('Activities')}>
            <ImportZip onWipeLocal={onWipeLocal} highlight={focusImport} />
          </Section>
        )}

        {sync.actingAs ? null : (
          <Section title={t('Connectors')}>
            <ConnectorsPanel profileName={profile.name} />
          </Section>
        )}

        {sync.signedIn && !sync.actingAs ? (
          <Section title={t('Sharing')}>
            <SharingPanel />
          </Section>
        ) : null}

        {sync.signedIn && !sync.actingAs ? (
          <Section title={t('Password')}>
            <PasswordPanel />
          </Section>
        ) : null}

        <LanguageSwitch />

        <div className="grid grid-cols-2 gap-2.5 border-t border-slate-100 pt-5">
          {sync.actingAs ? null : <InviteButton />}
          <LogoutButton />
        </div>
      </div>
    </Modal>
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
    </div>
  )
}
