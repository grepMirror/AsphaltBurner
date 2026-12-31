import { useState } from 'react'
import { useActivities } from '../lib/activities'
import { useT } from '../lib/i18n'
import { WarningIcon } from './icons'

/** Says that Garmin or COROS refuses the login. Closing it hides the message only: the connector keeps its warning icon. */
export function ConnectorWarning({ athlete, onReconnect }: { athlete: string | null; onReconnect: () => void }) {
  const t = useT()
  const { garmin, coros } = useActivities()
  const [closed, setClosed] = useState('')
  const service = [garmin?.refused ? 'Garmin' : null, coros?.refused ? 'COROS' : null].filter(Boolean).join(' + ')
  if (!service || closed === service) return null
  return (
    <div role="alert" className="flex items-center gap-3 border-b border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-900">
      <WarningIcon className="shrink-0 text-amber-600" />
      <p className="min-w-0 flex-1">
        {athlete
          ? t('{service}: the login of {name} no longer works. New workouts will arrive once {name} reconnects it.', { service, name: athlete })
          : t('{service}: your login no longer works. Reconnect it to keep receiving your workouts.', { service })}
      </p>
      {athlete ? null : (
        <button type="button" onClick={onReconnect} className="shrink-0 rounded-md border border-amber-300 bg-white px-2.5 py-1 text-xs font-semibold hover:bg-amber-100">
          {t('Reconnect')}
        </button>
      )}
      <button type="button" aria-label={t('Close')} title={t('Close')} onClick={() => setClosed(service)} className="shrink-0 px-1 text-lg leading-none text-amber-700 hover:text-amber-900">
        ×
      </button>
    </div>
  )
}
