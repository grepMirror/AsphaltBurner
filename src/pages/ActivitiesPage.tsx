import { useEffect, useMemo, useRef, useState } from 'react'
import { ActivityMap } from '../components/ActivityMap'
import { Collapse } from '../components/Collapse'
import { LED_GREEN, TITLE } from '../components/layout'
import { SessionView } from '../components/SessionView'
import { StrengthActivityView } from '../components/StrengthSession'
import { SportIcon } from '../components/SportIcon'
import { VolumeChart } from '../components/VolumeChart'
import { BOARD, BTN_PRIMARY, INPUT, MUTED, SOFT } from '../components/ui'
import { useActivities } from '../lib/activities'
import type { HrMethod, ZoneEdges } from '../lib/intensity'
import { SPORTS, SPORT_LABEL, formatDistance, formatDuration, formatPaceOrSpeed, formatWhen } from '../lib/format'
import { fmtDate, plural, useT } from '../lib/i18n'
import { formatWindow, inPeriod, weekWindow, windowBounds } from '../lib/period'
import type { Activity, DateWindow, MetricId, RangeId, Sport } from '../types'

export function ActivitiesPage({ maxHr, restHr, method, split }: { maxHr: number; restHr: number; method: HrMethod; split: ZoneEdges }) {
  const t = useT()
  const { ready, activities, report } = useActivities()
  const [sports, setSports] = useState<Set<Sport>>(() => new Set(SPORTS))
  const [range, setRange] = useState<RangeId>('12m')
  const [custom, setCustom] = useState<DateWindow | null>(null)
  const [focusWeek, setFocusWeek] = useState<DateWindow | null>(null)
  const [metric, setMetric] = useState<MetricId>('km')
  const [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [sessionOpen, setSessionOpen] = useState(false)
  const [detailId, setDetailId] = useState<string | null>(null)
  // An import or a sync changes the list; laps read again for one activity keep the page where it is.
  const idsKey = useMemo(() => activities.map((activity) => activity.id).join('\n'), [activities])

  useEffect(() => {
    setSelectedId(null)
    setSessionOpen(false)
    setDetailId(null)
    setFocusWeek(null)
    setRange('12m')
  }, [idsKey])

  const sportFiltered = useMemo(
    () => activities.filter((activity) => sports.has(activity.sport)),
    [activities, sports],
  )

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return sportFiltered
      .filter((activity) => inPeriod(activity, range, new Date(), custom))
      .filter((activity) => {
        if (!needle) return true
        return activity.name.toLowerCase().includes(needle) || activity.type.toLowerCase().includes(needle)
      })
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
  }, [sportFiltered, range, custom, query])

  const selected = activities.find((activity) => activity.id === selectedId) ?? null

  const selectActivity = (id: string) => {
    setSelectedId(id)
    setSessionOpen(true)
    const activity = activities.find((item) => item.id === id)
    if (!activity) return
    const when = new Date(activity.date)
    if (Number.isNaN(when.getTime())) return
    setFocusWeek(weekWindow(when))
  }

  const toggleSport = (sport: Sport) => {
    setSports((current) => {
      const next = new Set(current)
      if (next.has(sport)) next.delete(sport)
      else next.add(sport)
      return next
    })
  }

  const detail = activities.find((activity) => activity.id === detailId) ?? null

  if (!ready) {
    return <p className={`text-sm ${MUTED}`}>{t('Loading saved sessions…')}</p>
  }

  if (detail) {
    if (detail.sport === 'strength') {
      return (
        <StrengthActivityView
          activity={detail}
          backLabel={t('← Back to activities')}
          onBack={() => setDetailId(null)}
          onDeleted={() => setDetailId(null)}
        />
      )
    }
    return <SessionView activity={detail} maxHr={maxHr} split={split} restHr={restHr} method={method} onBack={() => setDetailId(null)} />
  }

  return (
    <div className="relative">
      <header className="mb-4">
        <h1 className={`flex items-center gap-2.5 ${TITLE}`}>
          <SportIcon sport="run" className={`h-6 w-6 ${LED_GREEN}`} />
          {t('Activities')}
        </h1>
      </header>

      {report && (report.source === 'zip' || report.source === 'garmin') ? (
        <p className={`mb-4 text-sm ${MUTED}`}>
          {plural(report.sessions, '{count} session · {tracks} with a map', '{count} sessions · {tracks} with a map', { tracks: report.tracks })}
          {report.skipped ? ` · ${plural(report.skipped, '{count} file skipped', '{count} files skipped')}` : ''}
          {report.unreadable ? ` · ${t('{count} unreadable', { count: report.unreadable })}` : ''}
        </p>
      ) : null}

      {activities.length === 0 ? <p className={`py-16 text-center text-sm ${MUTED}`}>{t('No activity found')}</p> : (
        <div className="space-y-4">
          <div className="grid grid-cols-4 gap-2">
            {SPORTS.map((sport) => {
              const on = sports.has(sport)
              return (
                <button
                  key={sport}
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggleSport(sport)}
                  className={`flex items-center justify-center gap-2 rounded-xl border px-2 py-2.5 text-left text-sm sm:justify-between sm:px-3 sm:py-3 ${
                    on ? 'border-sky-200 bg-sky-50 text-sky-700' : 'border-slate-200 bg-white text-slate-400'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-1.5 sm:gap-2">
                    <SportIcon sport={sport} className="h-4 w-4" />
                    <span className="truncate">{t(SPORT_LABEL[sport])}</span>
                  </span>
                  <span className={`hidden sm:inline ${on ? 'text-sky-600' : 'text-slate-300'}`}>{on ? '✓' : ''}</span>
                </button>
              )
            })}
          </div>

          <VolumeChart
            activities={sportFiltered}
            range={range}
            custom={custom}
            metric={metric}
            focus={focusWeek}
            highlightTime={selected ? new Date(selected.date).getTime() : null}
            onRange={(next) => {
              setRange(next)
              setFocusWeek(null)
            }}
            onCustom={(window) => {
              setCustom(window)
              setRange('custom')
              setFocusWeek(null)
            }}
            onMetric={setMetric}
            onClearFocus={() => setFocusWeek(null)}
          />

          <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
            <section className={`order-2 ${BOARD} lg:order-1`}>
              <Collapse label={t('Sessions · {count}', { count: visible.length })} className="px-4 lg:px-0">
                <div className="border-b border-slate-100 p-3">
                  <input
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder={t('Search sessions')}
                    className={INPUT}
                  />
                </div>
                {visible.length === 0 ? (
                  <p className={`px-4 py-10 text-center text-sm ${SOFT}`}>{t('No session in this period.')}</p>
                ) : (
                  <ul className="max-h-[45vh] divide-y divide-slate-100 overflow-auto lg:max-h-[640px]">
                    {visible.map((activity) => {
                      const active = activity.id === selectedId
                      return (
                        <li key={activity.id}>
                          <button
                            type="button"
                            onClick={() => selectActivity(activity.id)}
                            className={`flex w-full items-start justify-between gap-3 px-4 py-3 text-left ${active ? 'bg-sky-50' : 'hover:bg-breeze'}`}
                          >
                            <span>
                              <span className="block text-sm font-medium text-slate-900">{activity.name}</span>
                              <span className={`mt-1 flex items-center gap-2 text-xs ${SOFT}`}>
                                <SportIcon sport={activity.sport} className="h-3.5 w-3.5" />
                                {t(SPORT_LABEL[activity.sport])} · {formatWhen(activity.date)}
                              </span>
                            </span>
                            <span className={`text-right text-xs ${MUTED}`}>
                              <span className="block text-slate-700">{formatDistance(activity.distanceM)}</span>
                              <span className={SOFT}>{formatDuration(activity.movingSec)}</span>
                            </span>
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                )}
              </Collapse>
            </section>
            <div className="order-1 flex flex-col gap-4 lg:order-2">
              <ActivityMap activities={visible} maxHr={maxHr} split={split} restHr={restHr} method={method} selectedId={selected?.id ?? null} onSelect={selectActivity} />
              {selected ? (
                <Collapse label={selected.name} open={sessionOpen} onOpenChange={setSessionOpen} className={`${BOARD} px-4 lg:order-last lg:border-0 lg:bg-transparent lg:px-0 lg:shadow-none`}>
                  <ActivityDetail activity={selected} peers={sportFiltered} onOpen={() => setDetailId(selected.id)} />
                </Collapse>
              ) : null}
            </div>
          </div>
        </div>
      )}

    </div>
  )
}

function ActivityDetail({ activity, peers, onOpen }: { activity: Activity; peers: Activity[]; onOpen: () => void }) {
  const t = useT()
  const when = new Date(activity.date)
  const week = weekWindow(when)
  const bounds = windowBounds(week)
  const inWeek = peers
    .filter((item) => {
      const time = new Date(item.date).getTime()
      return time >= bounds.start && time <= bounds.end
    })
    .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime() || a.id.localeCompare(b.id))
  const index = Math.max(1, inWeek.findIndex((item) => item.id === activity.id) + 1)
  const weekKm = inWeek.reduce((sum, item) => sum + item.distanceM, 0)
  const share = weekKm > 0 ? Math.round((activity.distanceM / weekKm) * 100) : 0
  const stamp = Number.isNaN(when.getTime())
    ? activity.date
    : `${fmtDate(when, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })} · ${fmtDate(when, { hour: '2-digit', minute: '2-digit' })}`
  const rootRef = useRef<HTMLElement>(null)
  useEffect(() => {
    if (window.matchMedia('(max-width: 1023px)').matches) rootRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }, [activity.id])

  return (
    <section ref={rootRef} className="scroll-mb-20 scroll-mt-16 py-3 lg:rounded-[18px] lg:border lg:border-slate-200/80 lg:bg-white lg:p-5 lg:shadow-[0_3px_12px_rgba(14,165,233,0.06)]">
      <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.14em] text-sky-700">
        <SportIcon sport={activity.sport} className="h-3.5 w-3.5" />
        {t(SPORT_LABEL[activity.sport])}
      </p>
      <h2 className="mt-1 font-display text-xl font-semibold text-slate-900">{activity.name}</h2>
      <p className={`mt-1 text-sm ${MUTED}`}>
        {activity.type} · {stamp}
        {activity.track.length < 2 ? ` · ${t('no GPS track')}` : ''}
      </p>
      <dl className="mt-4 grid grid-cols-3 gap-3 sm:grid-cols-5">
        <Stat label={t('Distance')} value={formatDistance(activity.distanceM)} />
        <Stat label={t('Time')} value={formatDuration(activity.movingSec)} />
        <Stat label={activity.sport === 'ride' ? t('Avg. speed') : t('Avg. pace')} value={formatPaceOrSpeed(activity)} />
        <Stat label={t('Elevation')} value={`${Math.round(activity.elevationM)} m`} />
        <Stat label={t('Avg. HR')} value={activity.avgHr === null ? '—' : `${Math.round(activity.avgHr)} bpm`} />
      </dl>
      <p className={`mt-4 text-sm ${MUTED}`}>
        {t('In the week: session {index} of {total} · {share} % of the volume', { index, total: inWeek.length || 1, share })}
        <span className={SOFT}> · {formatWindow(week)}</span>
      </p>
      <button type="button" onClick={onOpen} className={`${BTN_PRIMARY} mt-4 w-full`}>
        {t('See details')}
      </button>
    </section>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className={`text-[11px] uppercase tracking-wide ${SOFT}`}>{label}</dt>
      <dd className="font-semibold tabular-nums text-slate-900">{value}</dd>
    </div>
  )
}
