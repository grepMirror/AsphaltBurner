import { useId, useState, type FormEvent } from 'react'
import * as api from '../lib/server/api'
import { useT, type Key } from '../lib/i18n'
import { BTN_PRIMARY, BTN_SECONDARY, INPUT, LABEL } from './ui'

const MIN_LENGTH = 8

const PASSWORD_ERRORS: Record<string, Key> = {
  'Current password is incorrect': 'Current password is incorrect.',
  'Too many attempts. Try again later.': 'Too many attempts. Try again later.',
  'Password too short': 'The password needs at least 8 characters.',
  Unauthorized: 'Your session has expired. Sign in again.',
}

function isNetworkError(raw: string): boolean {
  return /failed to fetch|networkerror|load failed/i.test(raw)
}

/**
 * Collapsible password update panel for the signed-in account.
 * Stays compact until opened, validates length and confirmation inline, and keeps the session active.
 */
export function PasswordPanel() {
  const t = useT()
  const currentId = useId()
  const nextId = useId()
  const confirmId = useId()

  const [open, setOpen] = useState(false)
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPasswords, setShowPasswords] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)

  const tooShort = newPassword.length > 0 && newPassword.length < MIN_LENGTH
  const mismatch = confirmPassword.length > 0 && confirmPassword !== newPassword
  const canSubmit = !busy && currentPassword !== '' && newPassword.length >= MIN_LENGTH && confirmPassword === newPassword

  const reset = () => {
    setCurrentPassword('')
    setNewPassword('')
    setConfirmPassword('')
    setShowPasswords(false)
    setError(null)
  }

  const handleOpen = () => {
    setSaved(false)
    setError(null)
    setOpen(true)
  }

  const handleCancel = () => {
    reset()
    setOpen(false)
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!canSubmit) return
    setBusy(true)
    setError(null)
    try {
      await api.changePassword(currentPassword, newPassword)
      reset()
      setOpen(false)
      setSaved(true)
    } catch (cause) {
      const raw = cause instanceof Error ? cause.message : ''
      if (isNetworkError(raw)) {
        setError(t('Could not reach the server. Check your connection and try again.'))
      } else {
        const key = PASSWORD_ERRORS[raw]
        setError(key ? t(key) : t('Something went wrong. Try again.'))
      }
    } finally {
      setBusy(false)
    }
  }

  if (!open) {
    return (
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 px-3.5 py-2.5">
          <span className="text-sm text-slate-600">{t('Update your account password')}</span>
          <button type="button" onClick={handleOpen} className={`${BTN_SECONDARY} shrink-0 px-3 py-1.5`}>
            {t('Change password')}
          </button>
        </div>
        {saved ? (
          <p role="status" className="text-xs font-medium text-emerald-600">
            {t('Password updated.')}
          </p>
        ) : null}
      </div>
    )
  }

  const inputType = showPasswords ? 'text' : 'password'

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-3.5 rounded-xl border border-slate-200 bg-slate-50/60 p-4">
      <div>
        <label htmlFor={currentId} className={LABEL}>
          {t('Current password')}
        </label>
        <input
          id={currentId}
          type={inputType}
          value={currentPassword}
          onChange={(event) => {
            setCurrentPassword(event.target.value)
            setError(null)
          }}
          autoComplete="current-password"
          className={INPUT}
        />
      </div>

      <div>
        <label htmlFor={nextId} className={LABEL}>
          {t('New password')}
        </label>
        <input
          id={nextId}
          type={inputType}
          value={newPassword}
          onChange={(event) => {
            setNewPassword(event.target.value)
            setError(null)
          }}
          autoComplete="new-password"
          className={INPUT}
        />
        <p className={`mt-1 text-xs ${tooShort ? 'text-rose-600' : 'text-slate-400'}`}>
          {t('At least 8 characters.')}
        </p>
      </div>

      <div>
        <label htmlFor={confirmId} className={LABEL}>
          {t('Confirm new password')}
        </label>
        <input
          id={confirmId}
          type={inputType}
          value={confirmPassword}
          onChange={(event) => {
            setConfirmPassword(event.target.value)
            setError(null)
          }}
          autoComplete="new-password"
          className={INPUT}
        />
        {mismatch ? <p className="mt-1 text-xs text-rose-600">{t('Passwords do not match.')}</p> : null}
      </div>

      <label className="inline-flex w-fit cursor-pointer items-center gap-2 text-xs text-slate-500 select-none">
        <input
          type="checkbox"
          checked={showPasswords}
          onChange={(event) => setShowPasswords(event.target.checked)}
          className="h-3.5 w-3.5 rounded border-slate-300 text-sky-500 focus:ring-sky-500/30"
        />
        {t('Show passwords')}
      </label>

      {error ? (
        <p role="alert" className="text-xs text-rose-600">
          {error}
        </p>
      ) : null}

      <div className="flex items-center justify-end gap-2 pt-1">
        <button type="button" onClick={handleCancel} disabled={busy} className={`${BTN_SECONDARY} px-3.5 py-2 disabled:opacity-50`}>
          {t('Cancel')}
        </button>
        <button type="submit" disabled={!canSubmit} className={`${BTN_PRIMARY} px-3.5 py-2 disabled:opacity-50`}>
          {busy ? t('Updating…') : t('Update password')}
        </button>
      </div>
    </form>
  )
}
