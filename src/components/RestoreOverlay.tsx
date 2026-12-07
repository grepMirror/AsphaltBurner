import { useId } from 'react'
import { num, useT } from '../lib/i18n'
import { useSync } from '../lib/server/SyncProvider'
import { RunTrackLoader } from './RunTrackLoader'

/**
 * Blocks the app while the history of the account is loaded onto a device that has none cached.
 * It can take a while for a long history, so it shows how far it got.
 */
export function RestoreOverlay() {
  const t = useT()
  const { restoring } = useSync()
  const titleId = useId()
  const textId = useId()
  if (!restoring) return null
  const known = restoring.total > 0
  const percent = known ? Math.round((restoring.done / restoring.total) * 100) : 0

  return (
    <div className="fixed inset-0 z-[70] grid place-items-center bg-slate-900/40 p-4 backdrop-blur-[5px]">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={textId}
        className="arrive w-full max-w-sm rounded-[22px] border border-slate-200 bg-white px-6 pb-6 pt-5 text-center text-slate-900 shadow-sky"
      >
        <RunTrackLoader />
        <h2 id={titleId} className="mt-2 font-display text-lg font-semibold">
          {t('Loading your data')}
        </h2>
        <p id={textId} className="mt-1.5 text-sm leading-relaxed text-slate-600">
          {t('Your profile and activities are being loaded from your account. This only happens once on a new device.')}
        </p>
        <div
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={known ? restoring.total : undefined}
          aria-valuenow={known ? restoring.done : undefined}
          className="mt-4 h-1.5 overflow-hidden rounded-full bg-slate-100"
        >
          <div
            className={`h-full rounded-full bg-sky-500 transition-[width] duration-300 ${known ? '' : 'w-1/3 animate-pulse'}`}
            style={known ? { width: `${percent}%` } : undefined}
          />
        </div>
        {known ? (
          <p aria-live="polite" className="mt-2 text-xs tabular-nums text-slate-500">
            {t('{done} / {total} activities', { done: num(restoring.done), total: num(restoring.total) })}
          </p>
        ) : null}
      </div>
    </div>
  )
}
