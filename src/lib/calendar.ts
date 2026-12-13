import { SPORT_LABEL } from './format'
import { DEFAULT_ZONES, INTENSITY_CELL, INTENSITY_LABEL, intensityOf, type HrBasis, type Intensity, type ZoneEdges } from './intensity'
import { fmtDate, monthName, num, plural, t } from './i18n'
import { formatDayInput, startOfWeek } from './period'
import type { Activity, Sport } from '../types'

const INTENSITIES: Intensity[] = ['easy', 'medium', 'hard']

export type DayCell = {
  key: string
  day: number
  inMonth: boolean
  isToday: boolean
  bg: string
  fg: string
  /** Soft left-edge tint for session cards; empty on rest days. */
  accent: string
  ring: string
  bars: [number, number, number] | null
  sports: Sport[]
  km: string
  unit: string
  tip: string
  sessions: Activity[]
}

export type WeekMetric = {
  label: string
  value: string
  unit: string
}

export type WeekRow = {
  id: string
  label: string
  range: string
  isCurrent: boolean
  border: string
  metrics: WeekMetric[]
  days: DayCell[]
}

export type MonthTile = {
  label: string
  value: string
  unit: string
  sub: string
}

export type MonthCalendar = {
  title: string
  tiles: MonthTile[]
  weeks: WeekRow[]
  legend: { id: Intensity; name: string; days: number; bg: string; fg: string; bars: [number, number, number] }[]
  restDays: number
}

export function localDayKey(iso: string): string | null {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return null
  return formatDayInput(date)
}

export function monthOfLatest(activities: Activity[]): { year: number; month: number } | null {
  let latest: Date | null = null
  for (const activity of activities) {
    const date = new Date(activity.date)
    if (Number.isNaN(date.getTime())) continue
    if (!latest || date.getTime() > latest.getTime()) latest = date
  }
  if (!latest) return null
  return { year: latest.getFullYear(), month: latest.getMonth() }
}

function formatHm(seconds: number): string {
  const minutes = Math.max(0, Math.round(seconds / 60))
  const hours = Math.floor(minutes / 60)
  return `${hours}h${String(minutes % 60).padStart(2, '0')}`
}

export function isoWeekNumber(monday: Date): number {
  const thursday = new Date(monday)
  thursday.setDate(monday.getDate() + 3)
  const jan4 = new Date(thursday.getFullYear(), 0, 4)
  const weekOne = startOfWeek(jan4)
  return 1 + Math.round((monday.getTime() - weekOne.getTime()) / (7 * 24 * 60 * 60 * 1000))
}

export function rangeLabel(start: Date, end: Date): string {
  if (start.getMonth() === end.getMonth()) {
    return `${start.getDate()} – ${end.getDate()} ${fmtDate(end, { month: 'short' })}`
  }
  return `${start.getDate()} ${fmtDate(start, { month: 'short' })} – ${end.getDate()} ${fmtDate(end, { month: 'short' })}`
}

function addDays(date: Date, days: number): Date {
  const next = new Date(date)
  next.setDate(next.getDate() + days)
  return next
}

function daysWithSession(count: number): string {
  return plural(count, '{count} day with a session', '{count} days with a session')
}

/** Up to three different sports: more sessions first, then longer distance (strength has 0 m). */
function sportsOnDay(sessions: Activity[]): Sport[] {
  const meters = new Map<Sport, number>()
  const counts = new Map<Sport, number>()
  for (const activity of sessions) {
    meters.set(activity.sport, (meters.get(activity.sport) ?? 0) + activity.distanceM)
    counts.set(activity.sport, (counts.get(activity.sport) ?? 0) + 1)
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || (meters.get(b[0]) ?? 0) - (meters.get(a[0]) ?? 0) || a[0].localeCompare(b[0]))
    .slice(0, 3)
    .map(([sport]) => sport)
}

function sum(activities: Activity[]) {
  return activities.reduce(
    (total, activity) => ({
      seconds: total.seconds + activity.movingSec,
      meters: total.meters + activity.distanceM,
      elevation: total.elevation + activity.elevationM,
      sessions: total.sessions + 1,
    }),
    { seconds: 0, meters: 0, elevation: 0, sessions: 0 },
  )
}

/**
 * Month grid from the Monday of the first week through the Sunday of the last.
 * Week totals include neighbouring-month days. Month tiles do not.
 */
export function buildMonthCalendar(activities: Activity[], year: number, month: number, maxHr: number, now = new Date(), zones: ZoneEdges = DEFAULT_ZONES, basis?: HrBasis): MonthCalendar {
  const todayKey = formatDayInput(now)
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const byDay = new Map<string, Activity[]>()
  for (const activity of activities) {
    const key = localDayKey(activity.date)
    if (!key) continue
    const list = byDay.get(key)
    if (list) list.push(activity)
    else byDay.set(key, [activity])
  }
  for (const list of byDay.values()) {
    list.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime() || a.id.localeCompare(b.id))
  }

  const gridStart = startOfWeek(new Date(year, month, 1))
  const gridEnd = addDays(startOfWeek(new Date(year, month + 1, 0)), 6)

  const monthTotals = { seconds: 0, meters: 0, elevation: 0, sessions: 0, days: 0 }
  const intensityDays: Record<Intensity, number> = { easy: 0, medium: 0, hard: 0 }
  let restDays = 0
  const weeks: WeekRow[] = []

  for (let cursor = new Date(gridStart); cursor.getTime() <= gridEnd.getTime(); cursor = addDays(cursor, 7)) {
    const monday = new Date(cursor)
    const weekActivities: Activity[] = []
    let isCurrent = false
    const days: DayCell[] = []

    for (let offset = 0; offset < 7; offset += 1) {
      const date = addDays(monday, offset)
      const key = formatDayInput(date)
      const inMonth = date.getMonth() === month && date.getFullYear() === year
      const future = date.getTime() > todayStart.getTime()
      const isToday = key === todayKey
      if (isToday) isCurrent = true
      // Logged activities stay visible even on future days (e.g. strength added from the calendar +).
      const sessions = byDay.get(key) ?? []
      const head = fmtDate(date, { weekday: 'short', day: 'numeric', month: 'short' })

      if (sessions.length === 0) {
        const live = inMonth && !future
        if (live) restDays += 1
        days.push({
          key,
          day: date.getDate(),
          inMonth,
          isToday,
          bg: live ? '#F8FAFC' : '#FCFCFD',
          fg: live ? '#64748B' : '#94A3B8',
          accent: '',
          ring: isToday ? 'inset 0 0 0 2px #0EA5E9' : live ? 'none' : 'inset 0 0 0 1px #E2E8F0',
          bars: null,
          sports: [],
          km: '',
          unit: '',
          tip: `${head} · ${future ? t('upcoming') : t('rest')}`,
          sessions: [],
        })
        continue
      }

      const lead = sessions.reduce((best, activity) => {
        const bestLevel = intensityOf(best, maxHr, zones, basis)
        const nextLevel = intensityOf(activity, maxHr, zones, basis)
        const bestRank = bestLevel === 'hard' ? 2 : bestLevel === 'medium' ? 1 : bestLevel === 'easy' ? 0 : -1
        const nextRank = nextLevel === 'hard' ? 2 : nextLevel === 'medium' ? 1 : nextLevel === 'easy' ? 0 : -1
        if (nextRank !== bestRank) return nextRank > bestRank ? activity : best
        return activity.distanceM > best.distanceM ? activity : best
      })
      const sports = sportsOnDay(sessions)
      const level = intensityOf(lead, maxHr, zones, basis)
      const strengthOnly = sessions.every((activity) => activity.sport === 'strength')
      const palette = level
        ? INTENSITY_CELL[level]
        : strengthOnly
          ? { bg: '#FDF2F8', fg: '#9D174D', accent: '#F472B6', bars: null as [number, number, number] | null }
          : null
      const totals = sum(sessions)
      const strengthExercises = sessions
        .filter((activity) => activity.sport === 'strength')
        .reduce((n, activity) => {
          const sets = activity.metrics?.strength?.sets ?? []
          const ids = new Set(sets.map((set) => set.exerciseId || set.exercise).filter(Boolean))
          return n + (ids.size || (sets.length ? 1 : 0))
        }, 0)
      const km = strengthOnly ? String(strengthExercises || sessions.length) : num(totals.meters / 1000, 1)
      const unit = strengthOnly ? 'Exo' : 'km'
      weekActivities.push(...sessions)
      if (inMonth) {
        monthTotals.seconds += totals.seconds
        monthTotals.meters += totals.meters
        monthTotals.elevation += totals.elevation
        monthTotals.sessions += totals.sessions
        monthTotals.days += 1
        if (level) intensityDays[level] += 1
      }
      const tipExtra = strengthOnly
        ? plural(strengthExercises || sessions.length, '{count} exercise', '{count} exercises')
        : `${km} km · ${formatHm(totals.seconds)} · ${Math.round(totals.elevation)} m`
      days.push({
        key,
        day: date.getDate(),
        inMonth,
        isToday,
        bg: palette ? palette.bg : '#F1F5F9',
        fg: palette ? palette.fg : '#334155',
        accent: palette ? palette.accent : '#CBD5E1',
        ring: isToday ? 'inset 0 0 0 2px #0EA5E9' : 'none',
        bars: palette?.bars ?? null,
        sports,
        km,
        unit,
        tip: `${head} · ${sports.map((sport) => t(SPORT_LABEL[sport])).join(', ')}${level ? ` · ${t(INTENSITY_LABEL[level])}` : ''} · ${tipExtra}`,
        sessions,
      })
    }

    const started = monday.getTime() <= todayStart.getTime()
    const week = sum(weekActivities)
    const sunday = addDays(monday, 6)
    weeks.push({
      id: formatDayInput(monday),
      label: t('W{week}', { week: isoWeekNumber(monday) }),
      range: rangeLabel(monday, sunday),
      isCurrent,
      border: isCurrent ? '#0EA5E9' : '#E2E8F0',
      metrics: [
        { label: t('Time'), value: started ? formatHm(week.seconds) : '—', unit: '' },
        { label: t('Distance'), value: started ? num(week.meters / 1000, 1) : '—', unit: started ? 'km' : '' },
        { label: t('Sessions'), value: started ? String(week.sessions) : '—', unit: '' },
        { label: t('Elevation'), value: started ? num(Math.round(week.elevation)) : '—', unit: started ? 'm' : '' },
      ],
      days,
    })
  }

  const hasData = monthTotals.sessions > 0
  const km = monthTotals.meters / 1000
  const tiles: MonthTile[] = [
    {
      label: t('Time'),
      value: hasData ? formatHm(monthTotals.seconds) : '—',
      unit: '',
      sub: hasData ? t('avg {time} per session', { time: formatHm(monthTotals.seconds / monthTotals.sessions) }) : t('No sessions yet'),
    },
    {
      label: t('Distance'),
      value: hasData ? num(km, 1) : '—',
      unit: hasData ? 'km' : '',
      sub: hasData ? t('avg {distance} km per session', { distance: num(km / monthTotals.sessions, 1) }) : t('No sessions yet'),
    },
    {
      label: t('Sessions'),
      value: hasData ? String(monthTotals.sessions) : '—',
      unit: '',
      sub: hasData ? daysWithSession(monthTotals.days) : t('No sessions yet'),
    },
    {
      label: t('Elevation'),
      value: hasData ? num(Math.round(monthTotals.elevation)) : '—',
      unit: hasData ? 'm' : '',
      sub: hasData ? t('{value} m per km', { value: km > 0 ? Math.round(monthTotals.elevation / km) : 0 }) : t('No sessions yet'),
    },
  ]

  return {
    title: `${monthName(month)} ${year}`,
    tiles,
    weeks,
    legend: INTENSITIES.map((id) => ({
      id,
      name: t(INTENSITY_LABEL[id]),
      days: intensityDays[id],
      bg: INTENSITY_CELL[id].bg,
      fg: INTENSITY_CELL[id].fg,
      bars: INTENSITY_CELL[id].bars,
    })),
    restDays,
  }
}
