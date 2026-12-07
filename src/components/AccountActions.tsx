import { useState } from 'react'
import { useSync } from '../lib/server/SyncProvider'
import { useT } from '../lib/i18n'
import { ShareIcon } from './icons'
import { Modal } from './Modal'
import { BTN_DANGER, BTN_PRIMARY, BTN_SECONDARY } from './ui'

/** Saves everything to the account, then wipes this device and returns to the sign-in page. */
export function LogoutButton() {
  const t = useT()
  const sync = useSync()
  const [leaving, setLeaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)

  /** Resolves only when the logout stopped: a successful logout reloads the page instead. */
  const leave = async (force: boolean) => {
    setLeaving(true)
    const result = await sync.logout({ force })
    if (result.ok || result.stage !== 'save') return
    setSaveError(result.error)
    setLeaving(false)
  }

  return (
    <>
      <button type="button" disabled={leaving} onClick={() => void leave(false)} className={`${BTN_DANGER} w-full disabled:opacity-50`}>
        {leaving ? t('Logging out…') : t('Log out')}
      </button>

      {saveError !== null ? (
        <Modal
          title={t('Could not save your data to the server')}
          onClose={() => {
            if (!leaving) setSaveError(null)
          }}
        >
          <p className="mb-2 text-sm leading-relaxed text-slate-600">{t('Log out and delete local data anyway?')}</p>
          <p className="mb-4 text-sm leading-relaxed text-slate-600">
            {t('What is not on the server yet is lost. Cancel keeps you signed in with your data on this device.')}
          </p>
          {saveError ? <p className="mb-4 break-words text-xs text-rose-600">{saveError}</p> : null}
          <div className="flex flex-col gap-2.5">
            <button type="button" disabled={leaving} onClick={() => void leave(true)} className={`${BTN_DANGER} disabled:opacity-50`}>
              {t('Log out and delete local data')}
            </button>
            <button type="button" autoFocus disabled={leaving} onClick={() => setSaveError(null)} className={`${BTN_SECONDARY} disabled:opacity-50`}>
              {t('Cancel')}
            </button>
          </div>
        </Modal>
      ) : null}
    </>
  )
}

/** Creates a one-time invite code for a friend and shows it with a copy button. */
export function InviteButton() {
  const t = useT()
  const sync = useSync()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [code, setCode] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  const create = async () => {
    setBusy(true)
    setError(null)
    setCopied(false)
    try {
      setCode(await sync.createInvite())
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not create invite'))
    } finally {
      setBusy(false)
    }
  }

  const copy = async () => {
    if (!code) return
    try {
      await navigator.clipboard.writeText(code)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

  return (
    <div className="space-y-2">
      <button type="button" disabled={busy} onClick={() => void create()} className={`${BTN_SECONDARY} w-full disabled:opacity-50`}>
        <ShareIcon size={16} />
        {t('Invite a friend')}
      </button>
      {error ? <p className="text-xs text-rose-600">{error}</p> : null}

      {code ? (
        <Modal
          title={t('Invite code ready')}
          onClose={() => {
            setCode(null)
            setCopied(false)
          }}
        >
          <p className="mb-4 text-sm leading-relaxed text-slate-600">
            {t('Share this code with a friend so they can create an account. It works once.')}
          </p>
          <p className="mb-4 break-all rounded-md border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-sm text-slate-900">{code}</p>
          <div className="flex flex-col gap-2.5">
            <button type="button" onClick={() => void copy()} className={BTN_PRIMARY}>
              {copied ? t('Copied') : t('Copy code')}
            </button>
            <button
              type="button"
              onClick={() => {
                setCode(null)
                setCopied(false)
              }}
              className={BTN_SECONDARY}
            >
              OK
            </button>
          </div>
        </Modal>
      ) : null}
    </div>
  )
}
