import { useState } from 'react'
import type { Activity, DateWindow, MetricId, RangeId, Sport } from '../types'
import { SportIcon } from './SportIcon'
import { formatDistance, formatHours, SPORT_COLOR, SPORT_LABEL } from '../lib/format'
import { activeWeeks, buildBuckets, formatWindow, grainFor, periodBounds, windowBounds } from '../lib/period'
import { BaseChart } from './BaseChart'
import { num, plural, useT, type Key } from '../lib/i18n'
import { Segment } from './Segment'
import { BOARD_PAD, BTN_PRIMARY, INPUT, MUTED, SECTION_TITLE, SOFT } from './ui'

const RANGES: { id: Exclude<RangeId, 'custom'>; label: Key }[] = [
  { id: '4w', label: '4 wk' },
  { id: '12w', label: '12 wk' },
  { id: '12m', label: '12 mo' },
  { id: 'all', label: 'All' },
]

const METRICS: { id: MetricId; label: Key }[] = [
  { id: 'km', label: 'Km' },
  { id: 'h', label: 'Hours' },
  { id: 'sessions', label: 'Sessions' },
  { id: 'elev', label: 'd+' },
]

const STACK: Sport[] = ['run', 'swim', 'ride', 'other']

type VolumeRow = {
  label: string
  start: number
  end: number
  run: number
  swim: number
  ride: number
  other: number
  km: number
  hours: number
  sessions: number
}

function formatTotal(metric: MetricId, value: number): string {
  if (metric === 'sessions') return `${Math.round(value)}`
  if (metric === 'elev') return `${Math.round(value)}`
  if (value < 10) return num(value, 1)
  return `${Math.round(value)}`
}

export function VolumeChart({
  activities,
  range,
  custom,
  metric,
  focus,
  highlightTime,
  onRange,
  onCustom,
  onMetric,
  onClearFocus,
}: {
  activities: Activity[]
  range: RangeId
  custom: DateWindow | null
  metric: MetricId
  focus: DateWindow | null
  highlightTime: number | null
  onRange: (range: Exclude<RangeId, 'custom'>) => void
  onCustom: (window: DateWindow) => void
  onMetric: (metric: MetricId) => void
  onClearFocus: () => void
}) {
  const t = useT()
  const bounds = focus ? windowBounds(focus) : periodBounds(range, new Date(), custom)
  const grain = focus ? 'day' : grainFor(range, bounds)
  const buckets = buildBuckets(activities, bounds, metric, grain)
  const weeks = activeWeeks(activities, bounds)
  const visible = activities.filter((activity) => {
    const time = new Date(activity.date).getTime()
    return time >= bounds.start && time <= bounds.end
  })
  const distanceKm = visible.reduce((sum, activity) => sum + activity.distanceM, 0) / 1000
  const hours = visible.reduce((sum, activity) => sum + activity.movingSec, 0) / 3600
  const rows: VolumeRow[] = buckets.map((bucket) => ({
    label: bucket.label,
    start: bucket.start,
    end: bucket.end,
    run: bucket.values.run,
    swim: bucket.values.swim,
    ride: bucket.values.ride,
    other: bucket.values.other,
    km: bucket.km,
    hours: bucket.hours,
    sessions: bucket.sessions,
  }))
  const [datesOpen, setDatesOpen] = useState(false)
  const [draftStart, setDraftStart] = useState(custom?.start ?? focus?.start ?? '')
  const [draftEnd, setDraftEnd] = useState(custom?.end ?? focus?.end ?? '')

  return (
    <section className={BOARD_PAD}>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className={`mr-1 ${SECTION_TITLE} mb-0`}>{t('VOLUME')}</h2>
        <Segment
          label={t('Date range')}
          value={range}
          options={[
            ...RANGES.map((item) => ({ id: item.id, label: t(item.label) })),
            { id: 'custom', label: !focus && range === 'custom' && custom ? formatWindow(custom) : t('Custom') },
          ]}
          onChange={(next) => {
            if (next !== 'custom') {
              setDatesOpen(false)
              onRange(next)
              return
            }
            setDraftStart(custom?.start ?? focus?.start ?? draftStart)
            setDraftEnd(custom?.end ?? focus?.end ?? draftEnd)
            setDatesOpen((open) => !open)
          }}
        />
        <Segment label={t('Metric')} value={metric} options={METRICS.map((item) => ({ id: item.id, label: t(item.label) }))} onChange={onMetric} />
      </div>

      {datesOpen ? (
        <form
          className="mt-3 flex flex-wrap items-end gap-2 rounded-2xl border border-slate-200 bg-breeze p-3"
          onSubmit={(event) => {
            event.preventDefault()
            if (!draftStart || !draftEnd) return
            onCustom({ start: draftStart, end: draftEnd })
            setDatesOpen(false)
          }}
        >
          <label className={`text-xs ${MUTED}`}>
            {t('From')}
            <input
              required
              type="date"
              value={draftStart}
              onChange={(event) => setDraftStart(event.target.value)}
              className={`mt-1 block ${INPUT} w-auto py-1.5`}
            />
          </label>
          <label className={`text-xs ${MUTED}`}>
            {t('To')}
            <input
              required
              type="date"
              value={draftEnd}
              onChange={(event) => setDraftEnd(event.target.value)}
              className={`mt-1 block ${INPUT} w-auto py-1.5`}
            />
          </label>
          <button type="submit" className={`${BTN_PRIMARY} px-3 py-1.5 text-sm`}>
            {t('Apply')}
          </button>
        </form>
      ) : null}

      <p className="mt-3 flex flex-wrap items-baseline gap-x-4 gap-y-1 text-sm text-slate-700">
        <span>
          <strong className="text-lg font-semibold tabular-nums text-slate-900">{num(distanceKm, distanceKm < 10 ? 1 : 0)}</strong>{' '}km
        </span>
        <span>
          <strong className="text-lg font-semibold tabular-nums text-slate-900">{visible.length}</strong> {plural(visible.length, 'session', 'sessions')}
        </span>
        <span>
          <strong className="text-lg font-semibold tabular-nums text-slate-900">{num(hours, hours < 10 ? 1 : 0)}</strong>{' '}h
        </span>
        <span className={MUTED}>
          <strong className="text-lg font-semibold tabular-nums text-slate-900">{weeks.active}</strong>/{weeks.total} {t('active wk')}
        </span>
        {focus ? (
          <button type="button" onClick={onClearFocus} className="text-xs font-semibold text-sky-600 hover:text-sky-700">
            {t('Week of {window} · show full period', { window: formatWindow(focus) })}
          </button>
        ) : null}
      </p>

      <div className={`mt-2 flex flex-wrap gap-3 text-[11px] ${SOFT}`}>
        {STACK.map((sport) => (
          <span key={sport} className="flex items-center gap-1.5">
            <SportIcon sport={sport} className="h-3.5 w-3.5" />
            <span className="h-2 w-2 rounded-sm" style={{ background: SPORT_COLOR[sport] }} />
            {t(SPORT_LABEL[sport])}
          </span>
        ))}
      </div>

      <BaseChart
        label={t('Volume')}
        rows={rows}
        xKey="label"
        className="mt-2 h-48 rounded-xl bg-breeze/60"
        yWidth={36}
        yFormat={(value) => formatTotal(metric, value)}
        bars={STACK.map((sport) => ({ key: sport, color: SPORT_COLOR[sport], stackId: 'volume', maxBarSize: 28 }))}
        rowStyle={(row) => ({ outline: highlightTime !== null && highlightTime >= row.start && highlightTime < row.end ? 'rgba(14,165,233,0.95)' : undefined })}
        tooltip={(row) => <VolumeTip row={row} metric={metric} />}
      />
    </section>
  )
}

function VolumeTip({ row, metric }: { row: VolumeRow; metric: MetricId }) {
  const total = row.run + row.swim + row.ride + row.other
  return (
    <>
      <p className="inline-flex rounded-full bg-sky-100 px-2 py-0.5 text-[11px] font-semibold text-sky-700">{row.label}</p>
      <p className="mt-1.5 font-semibold text-slate-900">
        {metric === 'sessions' ? plural(Math.round(total), '{count} session', '{count} sessions') : `${formatTotal(metric, total)} ${metric === 'km' ? 'km' : metric === 'h' ? 'h' : 'm'}`}
      </p>
      <p className="text-slate-500">
        {formatDistance(row.km * 1000)} · {formatHours(row.hours * 3600)} · {plural(row.sessions, '{count} session', '{count} sessions')}
      </p>
    </>
  )
}
