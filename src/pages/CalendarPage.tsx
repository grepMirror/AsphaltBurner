import { useEffect, useMemo, useRef, useState } from 'react'
import { PAGE_INNER } from '../components/layout'
import { OpenIcon } from '../components/icons'
import { MonthCalendar } from '../components/MonthCalendar'
import { SessionView } from '../components/SessionView'
import { SportIcon } from '../components/SportIcon'
import { useActivities } from '../lib/activities'
import type { HrMethod, ZoneEdges } from '../lib/intensity'
import { buildMonthCalendar, monthOfLatest, type DayCell } from '../lib/calendar'
import { SPORT_LABEL, formatDistance, formatDuration, formatPaceOrSpeed } from '../lib/format'
import { capitalize, fmtDate, getLang, useT } from '../lib/i18n'
import type { Sport } from '../types'

export function CalendarPage({ maxHr, restHr, method, split }: { maxHr: number; restHr: number; method: HrMethod; split: ZoneEdges }) {
  const t = useT()
  const { ready, activities } = useActivities()
  const [cursor, setCursor] = useState(() => {
    const now = new Date()
    return { year: now.getFullYear(), month: now.getMonth() }
  })
  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  const [detailId, setDetailId] = useState<string | null>(null)
  const [sports, setSports] = useState<Set<Sport>>(() => new Set(['run']))

  useEffect(() => {
    const runs = activities.filter((activity) => activity.sport === 'run')
    const latest = monthOfLatest(runs.length > 0 ? runs : activities)
    if (latest) setCursor(latest)
    setSelectedKey(null)
    setDetailId(null)
  }, [activities])

  const visible = useMemo(() => activities.filter((activity) => sports.has(activity.sport)), [activities, sports])
  const model = useMemo(() => buildMonthCalendar(visible, cursor.year, cursor.month, maxHr, new Date(), split, { restHr, method }), [visible, cursor.year, cursor.month, maxHr, split, restHr, method, getLang()])
  const selectedDay = model.weeks.flatMap((week) => week.days).find((day) => day.key === selectedKey) ?? null
  const detail = activities.find((activity) => activity.id === detailId) ?? null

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

  if (!ready) {
    return <p className="calendar-page px-10 py-10 text-sm text-[#9AA3B5]">{t('Loading saved sessions…')}</p>
  }

  if (detail) {
    return (
      <div className="calendar-page min-h-[calc(100vh-3.5rem)] px-4 py-5 sm:px-8 sm:py-8">
        <div className={PAGE_INNER}>
          <SessionView activity={detail} maxHr={maxHr} split={split} restHr={restHr} method={method} backLabel={t('← Back to calendar')} onBack={() => setDetailId(null)} />
        </div>
      </div>
    )
  }

  return (
    <div className="calendar-page min-h-[calc(100vh-3.5rem)] px-4 pb-10 pt-5 sm:px-8 sm:pb-14 sm:pt-10">
      <MonthCalendar
        model={model}
        sports={sports}
        onToggleSport={toggleSport}
        selectedKey={selectedKey}
        onPrev={() => shiftMonth(-1)}
        onNext={() => shiftMonth(1)}
        onToday={() => {
          const now = new Date()
          setCursor({ year: now.getFullYear(), month: now.getMonth() })
          setSelectedKey(null)
        }}
        onSelectDay={(day) => setSelectedKey((current) => (current === day.key ? null : day.key))}
      />
      <div className={`${PAGE_INNER} mt-4 flex flex-col gap-4`}>
        {ready && activities.length === 0 ? <p className="text-sm text-[#9AA3B5]">{t('No activity found')}</p> : null}
        {selectedDay && selectedDay.sessions.length > 0 ? <DaySessions day={selectedDay} onOpen={setDetailId} /> : null}
      </div>
    </div>
  )
}

function DaySessions({ day, onOpen }: { day: DayCell; onOpen: (id: string) => void }) {
  const t = useT()
  const when = new Date(`${day.key}T12:00:00`)
  const title = capitalize(fmtDate(when, { weekday: 'long', day: 'numeric', month: 'long' }))
  const rootRef = useRef<HTMLElement>(null)
  useEffect(() => {
    rootRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }, [day.key])
  return (
    <section ref={rootRef} className="scroll-mb-20 rounded-[22px] border border-[#1E2330] bg-[#10131A] p-4 sm:p-[22px]">
      <h2 className="font-display text-xl font-semibold">{title}</h2>
      <ul className="mt-4 divide-y divide-[#1E2330]">
        {day.sessions.map((activity) => {
          const stamp = new Date(activity.date)
          const time = Number.isNaN(stamp.getTime()) ? '' : fmtDate(stamp, { hour: '2-digit', minute: '2-digit' })
          return (
            <li key={activity.id} className="flex items-center gap-3 py-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold">{activity.name}</p>
                <p className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-[#9AA3B5]">
                  <SportIcon sport={activity.sport} className="h-3.5 w-3.5" />
                  <span>
                    {t(SPORT_LABEL[activity.sport])}
                    {time ? ` · ${time}` : ''}
                    {` · ${Math.round(activity.elevationM)} m`}
                    {activity.track.length < 2 ? ` · ${t('no GPS track')}` : ''}
                  </span>
                </p>
              </div>
              <p className="shrink-0 text-right text-xs text-[#9AA3B5]">
                <span className="cal-num block text-sm font-semibold text-[#E8EAF0]">{formatDistance(activity.distanceM)}</span>
                <span className="whitespace-nowrap">
                  {formatDuration(activity.movingSec)} · {formatPaceOrSpeed(activity)}
                </span>
              </p>
              <button
                type="button"
                onClick={() => onOpen(activity.id)}
                aria-label={t('Open {name}', { name: activity.name })}
                title={t('Open session')}
                className="-mr-1 grid h-8 w-8 shrink-0 place-items-center rounded-lg text-[#9AA3B5] transition-colors hover:bg-white/10 hover:text-[#E8EAF0]"
              >
                <OpenIcon size={18} />
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
