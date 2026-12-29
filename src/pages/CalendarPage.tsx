import { useEffect, useMemo, useRef, useState } from 'react'

import { PAGE_INNER } from '../components/layout'
import { BOARD } from '../components/ui'
import { OpenIcon } from '../components/icons'
import { ActivityMap } from '../components/ActivityMap'
import { MonthCalendar } from '../components/MonthCalendar'
import { SessionView } from '../components/SessionView'
import { StrengthActivityView } from '../components/StrengthSession'
import { SportIcon } from '../components/SportIcon'
import { exercisesFromActivity, MUSCLE_LABEL, strengthActivity, strengthMuscleGroups, type MuscleGroup } from '../lib/strengthLog'
import { fetchExercises } from '../lib/server/api'
import { SessionEditor } from '../components/PlanSession'
import { loadPlan, newSession, savePlan, weekOf, type PlannedSession } from '../lib/plan'
import { parseDay } from '../lib/period'
import { activePlan, loadBook } from '../lib/plans'
import { loadProfiles } from '../lib/profiles'
import { useActivities } from '../lib/activities'
import type { HrMethod, ZoneEdges } from '../lib/intensity'
import { buildMonthCalendar, monthOfLatest, type DayCell } from '../lib/calendar'
import { SPORT_LABEL, formatDistance, formatDuration, formatPaceOrSpeed } from '../lib/format'
import { capitalize, fmtDate, getLang, plural, useT } from '../lib/i18n'
import type { Activity, Sport } from '../types'

export function CalendarPage({ maxHr, restHr, method, split }: { maxHr: number; restHr: number; method: HrMethod; split: ZoneEdges }) {
  const t = useT()
  const { ready, activities, recordActivity } = useActivities()
  const profileId = loadProfiles().activeId
  const [cursor, setCursor] = useState(() => {
    const now = new Date()
    return { year: now.getFullYear(), month: now.getMonth() }
  })
  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  const [detailId, setDetailId] = useState<string | null>(null)
  const [sports, setSports] = useState<Set<Sport>>(() => new Set(['run', 'strength']))
  const [draft, setDraft] = useState<{ session: PlannedSession; day: string } | null>(null)
  const [planTick, setPlanTick] = useState(0)

  const bootRef = useRef(false)
  useEffect(() => {
    if (bootRef.current) return
    if (!ready || activities.length === 0) return
    bootRef.current = true
    const runs = activities.filter((activity) => activity.sport === 'run')
    const latest = monthOfLatest(runs.length > 0 ? runs : activities)
    if (latest) setCursor(latest)
  }, [ready, activities])

  const visible = useMemo(() => activities.filter((activity) => sports.has(activity.sport)), [activities, sports])
  const model = useMemo(
    () => buildMonthCalendar(visible, cursor.year, cursor.month, maxHr, new Date(), split, { restHr, method }),
    [visible, cursor.year, cursor.month, maxHr, split, restHr, method, getLang()],
  )
  const selectedDay = model.weeks.flatMap((week) => week.days).find((day) => day.key === selectedKey) ?? null
  const detail = activities.find((activity) => activity.id === detailId) ?? null
  const byId = useMemo(() => new Map(activities.map((activity) => [activity.id, activity])), [activities])
  const plan = useMemo(() => {
    void planTick
    const info = activePlan(loadBook(profileId))
    return loadPlan(profileId).filter((session) => session.planId === info.id)
  }, [profileId, planTick])

  const lastRun = useMemo(() => {
    const sorted = [...visible].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
    return sorted[0] ?? null
  }, [visible])

  const shiftMonth = (delta: number) => {
    setCursor((current) => {
      const date = new Date(current.year, current.month + delta, 1)
      return { year: date.getFullYear(), month: date.getMonth() }
    })
    setSelectedKey(null)
  }

  const toggleSport = (sport: Sport) => {
    setSports((current) => {
      const next = new Set(current)
      if (next.has(sport)) {
        if (next.size === 1) return current
        next.delete(sport)
      } else {
        next.add(sport)
      }
      return next
    })
    setSelectedKey(null)
  }

  const beginStrength = (day: DayCell) => {
    const info = activePlan(loadBook(profileId))
    const week = weekOf(parseDay(day.key))
    setDraft({
      day: day.key,
      session: { ...newSession(week, 'ef', info.id), sport: 'strength', blocks: [], strength: [] },
    })
  }

  if (!ready) {
    return <p className="calendar-page px-10 py-10 text-sm text-slate-400">{t('Loading saved sessions…')}</p>
  }

  if (draft) {
    return (
      <div className="calendar-page min-h-[calc(100vh-3.5rem)] px-4 py-5 sm:px-8 sm:py-8">
        <div className={PAGE_INNER}>
          <SessionEditor
            key={draft.session.id}
            initial={draft.session}
            isNew
            plan={plan}
            pace={null}
            activities={byId}
            zones={{ maxHr, restHr, method, split }}
            onBack={() => setDraft(null)}
            onSave={(session) => {
              const day = draft.day
              const logged = strengthActivity({ ...session, status: 'done' }, day)
              const next: PlannedSession = { ...session, sport: 'strength', blocks: [], status: 'done', activityId: logged.id }
              const info = activePlan(loadBook(profileId))
              const all = loadPlan(profileId)
              savePlan(profileId, [...all.filter((item) => item.planId !== info.id), ...plan.filter((item) => item.id !== next.id), { ...next, planId: info.id }])
              setSports((current) => new Set(current).add('strength'))
              setSelectedKey(day)
              setPlanTick((tick) => tick + 1)
              setDraft(null)
              void recordActivity(logged)
            }}
            onDelete={() => setDraft(null)}
          />
        </div>
      </div>
    )
  }

  if (detail) {
    return (
      <div className="calendar-page min-h-[calc(100vh-3.5rem)] px-4 py-5 sm:px-8 sm:py-8">
        <div className={PAGE_INNER}>
          {detail.sport === 'strength' ? (
            <StrengthActivityView
              activity={detail}
              backLabel={t('← Back to calendar')}
              onBack={() => setDetailId(null)}
              onDeleted={() => setDetailId(null)}
            />
          ) : (
            <SessionView activity={detail} maxHr={maxHr} split={split} restHr={restHr} method={method} backLabel={t('← Back to calendar')} onBack={() => setDetailId(null)} />
          )}
        </div>
      </div>
    )
  }

  const rail =
    selectedDay && selectedDay.sessions.length > 0 ? (
      <DaySessions day={selectedDay} maxHr={maxHr} restHr={restHr} method={method} split={split} onOpen={setDetailId} />
    ) : lastRun ? (
      <LastRunCard activity={lastRun} maxHr={maxHr} restHr={restHr} method={method} split={split} onOpen={setDetailId} />
    ) : (
      <section className={`${BOARD} p-5 text-center`}>
        <p className="font-display text-lg font-semibold text-slate-800">{t('No activity found')}</p>
      </section>
    )

  return (
    <div className="calendar-page min-h-[calc(100vh-3.5rem)] px-4 pb-10 pt-5 sm:px-8 sm:pb-14 sm:pt-8">
      <div className={PAGE_INNER}>
        <MonthCalendar
          model={model}
          sports={sports}
          onToggleSport={toggleSport}
          selectedKey={selectedKey}
          rail={rail}
          onPrev={() => shiftMonth(-1)}
          onNext={() => shiftMonth(1)}
          onToday={() => {
            const now = new Date()
            setCursor({ year: now.getFullYear(), month: now.getMonth() })
            setSelectedKey(null)
          }}
          onSelectDay={(day) => setSelectedKey((current) => (current === day.key ? null : day.key))}
          onAddStrength={beginStrength}
        />
        {ready && activities.length === 0 ? <p className="mt-4 text-sm text-slate-400">{t('No activity found')}</p> : null}
      </div>
    </div>
  )
}

function TrackPreview({
  activity,
  maxHr,
  restHr,
  method,
  split,
}: {
  activity: Activity
  maxHr: number
  restHr: number
  method: HrMethod
  split: ZoneEdges
}) {
  if (activity.track.length < 2) return null
  return <ActivityMap activities={[activity]} selectedId={activity.id} maxHr={maxHr} restHr={restHr} method={method} split={split} compact onSelect={() => {}} />
}

function LastRunCard({
  activity,
  maxHr,
  restHr,
  method,
  split,
  onOpen,
}: {
  activity: Activity
  maxHr: number
  restHr: number
  method: HrMethod
  split: ZoneEdges
  onOpen: (id: string) => void
}) {
  const t = useT()
  const groups = useStrengthGroups(activity)
  const stamp = new Date(activity.date)
  const title = Number.isNaN(stamp.getTime())
    ? activity.name
    : capitalize(fmtDate(stamp, { weekday: 'long', day: 'numeric', month: 'long' }))
  const heading = groups.length > 0 ? groups.map((group) => t(MUSCLE_LABEL[group])).join(', ') : activity.name
  return (
    <section className={`${BOARD} overflow-hidden`}>
      <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3 text-xs text-slate-400">
        <span className="capitalize">{title}</span>
        <SportIcon sport={activity.sport} className="h-4 w-4 text-sky-500" />
      </div>
      <div className="p-4">
        <p className="font-display text-lg font-semibold text-slate-900">{heading}</p>
        <p className="mt-1 flex flex-wrap items-center gap-x-1.5 text-xs text-slate-400">
          <SportIcon sport={activity.sport} className="h-3.5 w-3.5" />
          <span>
            {t(SPORT_LABEL[activity.sport])}
            {` · ${formatDistance(activity.distanceM)}`}
            {` · ${formatPaceOrSpeed(activity)}`}
          </span>
        </p>
        <div className="mt-3">
          <TrackPreview activity={activity} maxHr={maxHr} restHr={restHr} method={method} split={split} />
        </div>
        <dl className="mt-4 grid grid-cols-3 justify-items-center gap-2 text-center">
          <Stat label={t('Km')} value={formatDistance(activity.distanceM)} />
          <Stat label={t('Hours')} value={formatDuration(activity.movingSec)} />
          <Stat label={t('Pace')} value={formatPaceOrSpeed(activity)} />
        </dl>
        <button
          type="button"
          onClick={() => onOpen(activity.id)}
          className="mt-4 flex w-full items-center justify-between border-t border-slate-100 pt-3 text-sm font-semibold text-sky-600 hover:text-sky-700"
        >
          {t('Open session')}
          <OpenIcon size={18} />
        </button>
      </div>
    </section>
  )
}

function useStrengthGroups(activity: Activity): MuscleGroup[] {
  const [groups, setGroups] = useState<MuscleGroup[]>([])
  useEffect(() => {
    if (activity.sport !== 'strength') return
    let live = true
    fetchExercises()
      .then((body) => {
        if (live) setGroups(strengthMuscleGroups(activity, body.items as { id: string; muscleGroup: MuscleGroup }[]))
      })
      .catch(() => {
        if (live) setGroups([])
      })
    return () => {
      live = false
    }
  }, [activity])
  return activity.sport === 'strength' ? groups : []
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="cal-num text-base font-semibold tabular-nums text-slate-900">{value}</span>
      <span className="text-[10px] uppercase tracking-[0.08em] text-slate-400">{label}</span>
    </div>
  )
}

function DaySessions({
  day,
  maxHr,
  restHr,
  method,
  split,
  onOpen,
}: {
  day: DayCell
  maxHr: number
  restHr: number
  method: HrMethod
  split: ZoneEdges
  onOpen: (id: string) => void
}) {
  const t = useT()
  const when = new Date(`${day.key}T12:00:00`)
  const title = capitalize(fmtDate(when, { weekday: 'long', day: 'numeric', month: 'long' }))
  const rootRef = useRef<HTMLElement>(null)
  const mapped = day.sessions.find((activity) => activity.track.length >= 2) ?? day.sessions[0]
  useEffect(() => {
    rootRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }, [day.key])
  return (
    <section ref={rootRef} className={`${BOARD} scroll-mb-20 overflow-hidden`}>
      <div className="border-b border-slate-100 px-4 py-3">
        <h2 className="font-display text-lg font-semibold text-slate-900">{title}</h2>
      </div>
      <div className="p-4">
        {mapped && mapped.track.length >= 2 ? (
          <div className="mb-3">
            <TrackPreview activity={mapped} maxHr={maxHr} restHr={restHr} method={method} split={split} />
          </div>
        ) : null}
        <ul className="divide-y divide-slate-100">
          {day.sessions.map((activity) => {
            const stamp = new Date(activity.date)
            const time = Number.isNaN(stamp.getTime()) ? '' : fmtDate(stamp, { hour: '2-digit', minute: '2-digit' })
            const strength = activity.sport === 'strength'
            const exercises = strength ? exercisesFromActivity(activity) : []
            return (
              <li key={activity.id} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-slate-800">{activity.name}</p>
                  <p className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-slate-400">
                    <SportIcon sport={activity.sport} className="h-3.5 w-3.5" />
                    <span>
                      {t(SPORT_LABEL[activity.sport])}
                      {time ? ` · ${time}` : ''}
                      {strength
                        ? ''
                        : ` · ${Math.round(activity.elevationM)} m${activity.track.length < 2 ? ` · ${t('no GPS track')}` : ''}`}
                    </span>
                  </p>
                </div>
                <p className="shrink-0 text-right text-xs text-slate-400">
                  {strength ? (
                    <span className="cal-num block text-sm font-semibold text-slate-900">
                      {plural(exercises.length, '{count} exercise', '{count} exercises')}
                    </span>
                  ) : (
                    <>
                      <span className="cal-num block text-sm font-semibold text-slate-900">{formatDistance(activity.distanceM)}</span>
                      <span className="whitespace-nowrap">
                        {formatDuration(activity.movingSec)} · {formatPaceOrSpeed(activity)}
                      </span>
                    </>
                  )}
                </p>
                <button
                  type="button"
                  onClick={() => onOpen(activity.id)}
                  aria-label={t('Open {name}', { name: activity.name })}
                  title={t('Open session')}
                  className="-mr-1 grid h-8 w-8 shrink-0 place-items-center rounded-lg text-slate-400 transition-colors hover:bg-sky-50 hover:text-sky-700"
                >
                  <OpenIcon size={18} />
                </button>
              </li>
            )
          })}
        </ul>
      </div>
    </section>
  )
}
