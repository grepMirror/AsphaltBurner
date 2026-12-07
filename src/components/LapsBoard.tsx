import { useEffect, useMemo, useState } from 'react'
import { useActivities } from '../lib/activities'
import { copyText } from '../lib/clipboard'
import { num, plural, useT } from '../lib/i18n'
import { STROKE_LABEL, isSwim, lapsOrSplits, pacePer100, pacePerKm, stepsPerMinute, strokesPerLength, swolf } from '../lib/laps'
import { formatPace } from '../lib/series'
import { clock, sessionText } from '../lib/sessionText'
import type { Activity, Lap } from '../types'
import { CopyIcon } from './icons'
import { CheckIcon } from './PlanSession'
import { BTN_SECONDARY, ROUND_ICON } from './ui'

const TH = 'whitespace-nowrap px-2 py-2 text-left text-[11px] font-medium text-slate-400 first:pl-0 last:pr-0'
const TD = 'whitespace-nowrap px-2 py-2 tabular-nums first:pl-0 last:pr-0'

/** Every lap of the session, rests included, with a button that copies the whole session as text. */
export function LapsBoard({ activity }: { activity: Activity }) {
  const t = useT()
  const swim = isSwim(activity)
  const { laps, fromStream } = useMemo(() => lapsOrSplits(activity), [activity])
  const rests = laps.filter((lap) => lap.kind === 'rest').length
  const subtitle = swim
    ? `${plural(laps.length - rests, '{count} interval', '{count} intervals')} · ${plural(rests, '{count} rest', '{count} rests')}`
    : fromStream
      ? t('No laps in the file: 1 km splits from the stream.')
      : plural(laps.length, '{count} lap', '{count} laps')

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-display text-sm font-semibold">{swim ? t('Intervals and rests') : t('Laps')}</h2>
          {laps.length > 0 ? <p className="mt-1 text-xs text-slate-400">{subtitle}</p> : null}
        </div>
        <CopySession activity={activity} />
      </div>
      {laps.length === 0 ? <MissingLaps activity={activity} /> : swim ? <SwimTable laps={laps} /> : <LandTable activity={activity} laps={laps} />}
    </section>
  )
}

function CopySession({ activity }: { activity: Activity }) {
  const t = useT()
  const [state, setState] = useState<'idle' | 'done' | 'failed'>('idle')
  useEffect(() => {
    if (state === 'idle') return
    const timer = window.setTimeout(() => setState('idle'), 2000)
    return () => window.clearTimeout(timer)
  }, [state])
  const label = t('Copy the session as text')
  return (
    <div className="flex shrink-0 items-center gap-1">
      <span aria-live="polite" className={`text-xs font-medium ${state === 'failed' ? 'text-rose-600' : 'text-emerald-600'}`}>
        {state === 'done' ? t('Copied') : state === 'failed' ? t('Copy failed') : ''}
      </span>
      <button
        type="button"
        onClick={async () => setState((await copyText(sessionText(activity))) ? 'done' : 'failed')}
        aria-label={label}
        title={label}
        className={`${ROUND_ICON} -my-1.5 -mr-1.5`}
      >
        {state === 'done' ? (
          <span className="text-emerald-600">
            <CheckIcon />
          </span>
        ) : (
          <CopyIcon />
        )}
      </button>
    </div>
  )
}

/** Rows saved before laps were kept: a Garmin row can be read again, others need their file imported again. */
function MissingLaps({ activity }: { activity: Activity }) {
  const t = useT()
  const { garmin, garminBusy, refreshFromGarmin } = useActivities()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const canRead = activity.laps === undefined && activity.source === 'garmin' && Boolean(garmin)
  if (activity.laps !== undefined) return <p className="mt-3 text-sm text-slate-400">{t('No lap recorded for this session.')}</p>
  return (
    <div className="mt-3 space-y-3">
      <p className="text-sm text-slate-400">{t('This session was saved before laps were kept. Import its file again to see them.')}</p>
      {canRead ? (
        <button
          type="button"
          disabled={busy || garminBusy}
          onClick={async () => {
            setBusy(true)
            setError(null)
            try {
              if (!(await refreshFromGarmin(activity.id))) setError(t('Garmin has no readable file for this session.'))
            } catch (cause) {
              setError(cause instanceof Error ? cause.message : t('Garmin has no readable file for this session.'))
            } finally {
              setBusy(false)
            }
          }}
          className={`${BTN_SECONDARY} px-3 py-2 text-xs disabled:opacity-50`}
        >
          {busy ? t('Reading…') : t('Read laps from Garmin')}
        </button>
      ) : null}
      {error ? <p className="text-xs text-rose-600">{error}</p> : null}
    </div>
  )
}

const hrText = (lap: Lap) => (lap.avgHr ? `${Math.round(lap.avgHr)}` : '—')

function SwimTable({ laps }: { laps: Lap[] }) {
  const t = useT()
  return (
    <div className="-mx-4 mt-3 overflow-x-auto px-4">
      <table className="w-full text-sm">
        <thead className="border-b border-slate-200">
          <tr>
            <th className={TH}>#</th>
            <th className={TH} />
            <th className={TH}>{t('Distance')}</th>
            <th className={TH}>{t('Time')}</th>
            <th className={TH}>{t('Pace /100 m')}</th>
            <th className={TH}>{t('Stroke')}</th>
            <th className={TH}>SWOLF</th>
            <th className={TH}>{t('Strokes/length')}</th>
            <th className={TH}>{t('Avg. HR')}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {laps.map((lap, index) => {
            const number = index + 1
            if (lap.kind === 'rest') {
              return (
                <tr key={index} className="bg-breeze/50 text-slate-400">
                  <td className={TD}>{number}</td>
                  <td className={`${TD} text-xs font-medium uppercase tracking-wide`}>{t('Rest')}</td>
                  <td className={TD} />
                  <td className={`${TD} text-slate-600`}>{clock(lap.timerSec || lap.elapsedSec)}</td>
                  <td className={TD} colSpan={4} />
                  <td className={TD}>{hrText(lap)}</td>
                </tr>
              )
            }
            const perLength = strokesPerLength(lap)
            const score = swolf(lap)
            const pace = pacePer100(lap.distanceM, lap.timerSec)
            return (
              <tr key={index} className="text-slate-900">
                <td className={`${TD} text-slate-400`}>{number}</td>
                <td className={`${TD} font-medium`}>{t('Interval {n}', { n: number })}</td>
                <td className={TD}>{Math.round(lap.distanceM)} m</td>
                <td className={TD}>{clock(lap.timerSec)}</td>
                <td className={TD}>{pace === null ? '—' : clock(pace)}</td>
                <td className={TD}>{lap.stroke ? t(STROKE_LABEL[lap.stroke]) : '—'}</td>
                <td className={TD}>{score ?? '—'}</td>
                <td className={TD}>{perLength === null ? '—' : num(perLength, 1)}</td>
                <td className={TD}>{hrText(lap)}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function LandTable({ activity, laps }: { activity: Activity; laps: Lap[] }) {
  const t = useT()
  const ride = activity.sport === 'ride'
  const run = activity.sport === 'run'
  const hasCadence = laps.some((lap) => lap.avgCadence)
  const hasAscent = laps.some((lap) => lap.ascentM)
  return (
    <div className="-mx-4 mt-3 overflow-x-auto px-4">
      <table className="w-full text-sm">
        <thead className="border-b border-slate-200">
          <tr>
            <th className={TH}>#</th>
            <th className={TH}>{t('Distance')}</th>
            <th className={TH}>{t('Time')}</th>
            <th className={TH}>{ride ? t('Speed') : t('Pace')}</th>
            <th className={TH}>{t('Avg. HR')}</th>
            <th className={TH}>{t('Max HR')}</th>
            {hasCadence ? <th className={TH}>{t('Cadence')}</th> : null}
            {hasAscent ? <th className={TH}>{t('Elevation')}</th> : null}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {laps.map((lap, index) => {
            const rest = lap.kind === 'rest'
            const cadence = run ? stepsPerMinute(lap.avgCadence) : lap.avgCadence
            return (
              <tr key={index} className={rest ? 'bg-breeze/50 text-slate-400' : 'text-slate-900'}>
                <td className={`${TD} text-slate-400`}>{rest ? t('Rest') : index + 1}</td>
                <td className={TD}>{num(lap.distanceM / 1000, 2)} km</td>
                <td className={TD}>{clock(lap.timerSec)}</td>
                <td className={TD}>
                  {ride
                    ? lap.distanceM > 0 && lap.timerSec > 0
                      ? `${num(lap.distanceM / 1000 / (lap.timerSec / 3600), 1)} km/h`
                      : '—'
                    : formatPace(pacePerKm(lap.distanceM, lap.timerSec))}
                </td>
                <td className={TD}>{hrText(lap)}</td>
                <td className={TD}>{lap.maxHr ? Math.round(lap.maxHr) : '—'}</td>
                {hasCadence ? <td className={TD}>{cadence ? Math.round(cadence) : '—'}</td> : null}
                {hasAscent ? <td className={TD}>{lap.ascentM ? `+${Math.round(lap.ascentM)} m` : '—'}</td> : null}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
