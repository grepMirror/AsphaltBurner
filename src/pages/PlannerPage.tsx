import { Fragment, useEffect, useId, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode, type TouchEvent as ReactTouchEvent } from 'react'
import { PAGE_INNER } from '../components/layout'
import { BTN_PRIMARY } from '../components/ui'
import { SkyPillSubtabs } from '../components/SkyPillSubtabs'
import { ContextMenu, menuPoint } from '../components/ContextMenu'
import { PlanForm, PlanPicker } from '../components/PlanPicker'
import { PlanStats } from '../components/PlanStats'
import { BlockTypesModal } from '../components/WeekTags'
import { addKind, clearPlanTags, kindLabel, kindsOf, loadBlocks, removeKind, runOf, saveBlocks, tagWeeks, tagsOf, weeksBetween, type BlockBook, type BlockKind } from '../lib/blocks'
import { LoadChange } from '../components/SessionLoad'
import { SessionEditor, SessionViewer, WorkoutStrip } from '../components/PlanSession'
import { StrengthActivityView } from '../components/StrengthSession'
import { SportIcon } from '../components/SportIcon'
import { SessionView } from '../components/SessionView'
import { useActivities } from '../lib/activities'
import { isoWeekNumber, localDayKey, rangeLabel } from '../lib/calendar'
import { formatDistance, formatDuration } from '../lib/format'
import { fmtDate, num, plural, useT, weekdayName } from '../lib/i18n'
import { defaultDoneDay, strengthActivity, strengthLoad } from '../lib/strengthLog'
import { Modal } from '../components/Modal'
import { zoneCutBpm, type HrMethod, type ZoneEdges } from '../lib/intensity'
import { buildPaceCost } from '../lib/physiology'
import {
  blocksSummary,
  dailyKm,
  isSimple,
  loadPlan,
  newSession,
  savePlan,
  shiftWeek,
  simpleBlocks,
  tagLabel,
  totalsText,
  type SessionTag,
  weekOf,
  weekRuns,
  zone1Pace,
  type PlannedSession,
} from '../lib/plan'
import { buildSpeedProfile, estimatePaceZones } from '../lib/speed'
import { loadChange, loadKm, loadSec, planSpan, weekLoads, type WeekLoad } from '../lib/weekLoad'
import { parseDay } from '../lib/period'
import { activePlan, addPlan, loadBook, raceText, removePlan, saveBook, selectPlan, updatePlan, type PlanBook, type PlanDraft, type PlanInfo } from '../lib/plans'
import type { Activity } from '../types'

type Pane = 'week' | 'stats'
type Open = { mode: 'edit' | 'view'; session: PlannedSession; isNew: boolean }

/** Same threshold as MonthCalendar: a clear sideways glide changes the week. */
const WEEK_SWIPE_MIN_PX = 56

/** What the week list needs to show block tags, and to change them. */
type Tagging = {
  /** Monday of week -> block kind id, for the active plan. */
  tags: Record<string, string>
  kinds: BlockKind[]
  /** Monday of the run day's week, if the plan has one. */
  raceWeek: string | null
  /** Open the block type window for these weeks. */
  onTag: (weeks: string[]) => void
  /** Remove the tag of these weeks, a whole block. */
  onClear: (weeks: string[]) => void
  /** A block was stretched or shrunk: it covered `run` and now covers `weeks`. */
  onStretch: (run: string[], weeks: string[], kindId: string) => void
}

/** First letter of each weekday, Monday first. */
const dayLetter = (index: number): string => weekdayName(index, 'short').charAt(0)

/** Plans, sessions and week tags of the active profile. The page is remounted when the profile changes. */
export function PlannerPage({ profileId, maxHr, restHr, method, split }: { profileId: string; maxHr: number; restHr: number; method: HrMethod; split: ZoneEdges }) {
  const t = useT()
  const { ready, activities, recordActivity } = useActivities()
  const [pane, setPane] = useState<Pane>('week')
  const [book, setBook] = useState(() => loadBook(profileId))
  const [sessionsOfAll, setSessionsOfAll] = useState(() => loadPlan(profileId))
  const [week, setWeek] = useState(() => weekOf(new Date()))
  const [slide, setSlide] = useState<'next' | 'prev' | null>(null)
  const [creating, setCreating] = useState(false)
  /** Closed by default: the sessions of the week are what the page is for. */
  const [timelineOpen, setTimelineOpen] = useState(false)
  const [open, setOpen] = useState<Open | null>(null)
  const [detailId, setDetailId] = useState<string | null>(null)
  const [blocks, setBlocks] = useState(() => loadBlocks(profileId))
  const [typesFor, setTypesFor] = useState<string[] | null>(null)

  const pace = useMemo(() => {
    if (!ready) return null
    const now = Date.now()
    const cutoff = now - 90 * 24 * 60 * 60 * 1000
    const recent = activities.filter((activity) => {
      const time = new Date(activity.date).getTime()
      return time >= cutoff && time <= now
    })
    // Prefer VDOT / Critical Speed from the last 90 days; fall back to HR zone 1 when neither fits.
    return estimatePaceZones(buildSpeedProfile(recent, now))?.ef ?? zone1Pace(buildPaceCost(recent).points, zoneCutBpm(maxHr, split, { restHr, method })[0])
  }, [ready, activities, maxHr, restHr, method, split])
  const kmh = pace?.mid ?? null
  const byId = useMemo(() => new Map(activities.map((activity) => [activity.id, activity])), [activities])

  // Every tab reads the active plan. The other plans' sessions are kept untouched in storage.
  const info = activePlan(book)
  const plan = useMemo(() => sessionsOfAll.filter((session) => session.planId === info.id), [sessionsOfAll, info.id])
  // Same count as the load of the session editor, so both pages always show the same week.
  const weekLoad = useMemo(
    () => weekLoads({ plan, activities, week, currentWeek: weekOf(new Date()), kmh, zones: { maxHr, restHr, method, split } }, 2),
    [plan, activities, week, kmh, maxHr, restHr, method, split],
  )
  // Block tags of the active plan. A week without an entry has no tag.
  const tags = tagsOf(blocks, info.id)
  const raceWeek = info.raceDate ? weekOf(parseDay(info.raceDate)) : null
  /** Sport of the sessions of each week, for the weeks that have no km. */
  const weekSports = useMemo(() => {
    const sports = new Map<string, PlannedSession['sport']>()
    for (const session of plan) if (session.status !== 'cancelled' && sports.get(session.week) !== 'run') sports.set(session.week, session.sport)
    return sports
  }, [plan])
  const marks = [...weekSports.keys(), ...Object.keys(tags), ...(raceWeek ? [raceWeek] : [])]
  const { first, last } = planSpan(marks, weekOf(new Date()), week)
  const planLoads = useMemo(
    () => weekLoads({ plan, activities, week: last, currentWeek: weekOf(new Date()), kmh, zones: { maxHr, restHr, method, split } }, weeksBetween(first, last).length),
    [plan, activities, first, last, kmh, maxHr, restHr, method, split],
  )
  const commit = (next: PlannedSession[]) =>
    setSessionsOfAll(savePlan(profileId, [...sessionsOfAll.filter((session) => session.planId !== info.id), ...next.map((session) => ({ ...session, planId: info.id }))]))
  const changeBook = (next: PlanBook) => setBook(saveBook(profileId, next))
  const switchPlan = (id: string) => {
    if (id === info.id) return
    changeBook(selectPlan(book, id))
    setOpen(null)
    setDetailId(null)
  }
  const createPlan = (draft: PlanDraft) => {
    changeBook(addPlan(book, draft).book)
    setOpen(null)
    setDetailId(null)
  }
  const deletePlan = (id: string) => {
    setSessionsOfAll(savePlan(profileId, sessionsOfAll.filter((session) => session.planId !== id)))
    changeBlocks(clearPlanTags(blocks, id))
    changeBook(removePlan(book, id))
    setOpen(null)
    setDetailId(null)
  }

  const changeBlocks = (next: BlockBook) => setBlocks(saveBlocks(profileId, next))
  const tagState: Tagging = {
    tags,
    kinds: kindsOf(blocks),
    raceWeek,
    onTag: setTypesFor,
    onClear: (weeks) => changeBlocks(tagWeeks(blocks, info.id, weeks, null)),
    onStretch: (run, weeks, kindId) => changeBlocks(tagWeeks(tagWeeks(blocks, info.id, run, null), info.id, weeks, kindId)),
  }
  const shared = new Set((typesFor ?? []).map((item) => tags[item] ?? null))

  const upsert = (session: PlannedSession) => commit(plan.some((item) => item.id === session.id) ? plan.map((item) => (item.id === session.id ? session : item)) : [...plan, session])
  /** A run with no session becomes a completed EF session of its week, linked to the run. */
  const logAsEf = (run: Activity) =>
    upsert({ ...newSession(week, 'ef', info.id), blocks: simpleBlocks(Math.max(60, Math.round(run.movingSec / 60) * 60)), status: 'done', activityId: run.id })
  const goWeek = (next: string, slide: 'next' | 'prev' | null = null) => {
    setSlide(slide)
    setWeek(next)
  }
  const weekTouch = useRef<{ x: number; y: number } | null>(null)
  const onWeekTouchStart = (event: ReactTouchEvent) => {
    const touch = event.touches[0]
    weekTouch.current = event.touches.length === 1 && touch ? { x: touch.clientX, y: touch.clientY } : null
  }
  const onWeekTouchEnd = (event: ReactTouchEvent) => {
    const start = weekTouch.current
    const touch = event.changedTouches[0]
    weekTouch.current = null
    if (!start || !touch) return
    const dx = touch.clientX - start.x
    const dy = touch.clientY - start.y
    if (Math.abs(dx) < WEEK_SWIPE_MIN_PX || Math.abs(dx) < Math.abs(dy) * 1.5) return
    // Swiping left brings the next week, swiping right the previous one.
    goWeek(shiftWeek(week, dx < 0 ? 1 : -1), dx < 0 ? 'next' : 'prev')
  }

  if (!ready) return <p className="calendar-page px-10 py-10 text-sm text-slate-400">{t('Loading saved sessions…')}</p>

  const detail = detailId ? (byId.get(detailId) ?? null) : null
  if (detail) {
    return (
      <Frame>
        <SessionView activity={detail} maxHr={maxHr} split={split} restHr={restHr} method={method} backLabel={t('← Back to session')} onBack={() => setDetailId(null)} />
      </Frame>
    )
  }

  if (open?.mode === 'edit') {
    return (
      <Frame>
        <SessionEditor
          key={open.session.id}
          initial={open.session}
          isNew={open.isNew}
          plan={plan}
          pace={pace}
          activities={byId}
          zones={{ maxHr, restHr, method, split }}
          onBack={() => setOpen(null)}
          onSave={(session) => {
            if (session.sport === 'strength' && session.status === 'done' && session.activityId) {
              const existing = byId.get(session.activityId)
              const day = existing ? localDayKey(existing.date) : null
              if (day) void recordActivity(strengthActivity(session, day))
            }
            upsert(session)
            setOpen(null)
          }}
          onDelete={() => {
            commit(plan.filter((item) => item.id !== open.session.id))
            setOpen(null)
          }}
        />
      </Frame>
    )
  }

  if (open?.mode === 'view') {
    const session = plan.find((item) => item.id === open.session.id) ?? open.session
    const logged = session.sport === 'strength' && session.activityId ? (byId.get(session.activityId) ?? null) : null
    if (logged) {
      const leave = () => {
        setSessionsOfAll(loadPlan(profileId))
        setOpen(null)
      }
      return (
        <Frame>
          <StrengthActivityView activity={logged} backLabel={t('← Week')} onBack={leave} onDeleted={leave} />
        </Frame>
      )
    }
    return (
      <Frame>
        <SessionViewer
          session={session}
          activity={session.activityId ? (byId.get(session.activityId) ?? null) : null}
          kmh={kmh}
          onBack={() => setOpen(null)}
          onTag={(tag) => upsert({ ...session, tag })}
          onEdit={() => setOpen({ mode: 'edit', session, isNew: false })}
          onUncomplete={() => {
            upsert({ ...session, status: 'planned', activityId: null })
            setOpen(null)
          }}
          onOpenActivity={setDetailId}
        />
      </Frame>
    )
  }

  const sessions = plan.filter((session) => session.week === week)
  const linked = new Set(plan.map((session) => session.activityId).filter((id): id is string => id !== null))
  const free = weekRuns(activities, week).filter((run) => !linked.has(run.id))
  const counted = sessions.filter((session) => session.status !== 'cancelled')

  const timeline = (
    <PlanTimeline
      week={week}
      loads={planLoads}
      sports={weekSports}
      empty={marks.length === 0}
      open={timelineOpen}
      onToggle={() => setTimelineOpen((value) => !value)}
      tagging={tagState}
      onWeek={goWeek}
      onCreate={() => setCreating(true)}
    />
  )

  return (
    <Frame>
      <div className={`${PAGE_INNER} flex flex-col gap-6`}>
        <Panes
          pane={pane}
          onPane={setPane}
          info={info}
          picker={
            <PlanPicker
              book={book}
              sessionCount={(id) => sessionsOfAll.filter((session) => session.planId === id).length}
              onSelect={switchPlan}
              onCreate={createPlan}
              onUpdate={(id, draft) => changeBook(updatePlan(book, id, draft))}
              onDelete={deletePlan}
            />
          }
        />
        {pane === 'stats' ? (
          <PlanStats plan={plan} kmh={kmh} byId={byId} tags={tags} kinds={tagState.kinds} raceWeek={raceWeek} />
        ) : (
          <div className="flex min-w-0 flex-col gap-4">
            {timeline}
            <section
              onTouchStart={onWeekTouchStart}
              onTouchEnd={onWeekTouchEnd}
              onTouchCancel={() => {
                weekTouch.current = null
              }}
              className="touch-pan-y rounded-3xl border border-slate-200/80 bg-white p-4 shadow-sky-sm sm:p-6"
            >
              <div key={week} className={`flex flex-col gap-5 sm:gap-6 ${slide ? `cal-slide-${slide}` : ''}`}>
              <WeekHeader
                week={week}
                km={dailyKm(activities, week)}
                load={weekLoad[1]}
                change={loadChange(weekLoad[1], weekLoad[0])}
                elevationM={weekRuns(activities, week).reduce((sum, run) => sum + Math.max(0, run.elevationM), 0)}
                done={counted.filter((session) => session.status === 'done').length}
                count={counted.length}
                onWeek={goWeek}
              />
              <div className="flex flex-col gap-3">
              <WeekSessionList
                sessions={sessions}
                kmh={kmh}
                runs={free}
                byId={byId}
                onOpen={(session) => setOpen({ mode: session.status === 'done' ? 'view' : 'edit', session, isNew: false })}
                onComplete={(session, activityId) => upsert({ ...session, status: 'done', activityId })}
                onCompleteDay={async (session, day) => {
                  const activity = strengthActivity(session, day)
                  await recordActivity(activity)
                  upsert({ ...session, status: 'done', activityId: activity.id })
                }}
                onDelete={(session) => commit(plan.filter((item) => item.id !== session.id))}
                onRestore={(session) => upsert({ ...session, status: 'planned' })}
                onDetach={(session) => upsert({ ...session, status: 'planned', activityId: null })}
                onReorder={(id, to) => {
                  const rows = plan.filter((item) => item.week === week)
                  const from = rows.findIndex((item) => item.id === id)
                  if (from < 0 || to === from || to === from + 1) return
                  const next = rows.slice()
                  const [moved] = next.splice(from, 1)
                  next.splice(to > from ? to - 1 : to, 0, moved)
                  let cursor = 0
                  commit(plan.map((item) => (item.week === week ? next[cursor++] : item)))
                }}
              />
              {free.length > 0 ? (
                <ul className="flex flex-col gap-3">
                  {free.map((run) => (
                    <li key={run.id} className="flex items-center gap-3 rounded-2xl border-l-4 border-l-slate-300 bg-slate-50 pr-3.5">
                      <button type="button" onClick={() => setDetailId(run.id)} className="min-w-0 flex-1 rounded-2xl p-3.5 text-left">
                        <span className="block truncate text-sm font-bold text-slate-900">{run.name}</span>
                        <span className="mt-1 block truncate text-xs tabular-nums text-slate-500">
                          {dayName(run.date)} · {formatDistance(run.distanceM)} · {formatDuration(run.movingSec)} · {t('Not planned')}
                        </span>
                      </button>
                      <button
                        type="button"
                        title={t('Log this run as a completed EF session')}
                        aria-label={t('Log {name} as an EF session', { name: run.name })}
                        onClick={() => logAsEf(run)}
                        className="shrink-0 rounded-full bg-sky-100 px-3.5 py-1.5 text-xs font-bold text-sky-800 transition-colors hover:bg-sky-200"
                      >
                        <span className="sm:hidden lg:inline xl:hidden">+ EF</span>
                        <span className="hidden sm:inline lg:hidden xl:inline">{t('Link as EF')}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
              <button
                type="button"
                onClick={() => setOpen({ mode: 'edit', session: newSession(week, 'ef', info.id), isNew: true })}
                className="flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-sky-200 bg-canvas/80 py-3.5 text-xs font-bold text-sky-700 transition-colors hover:border-sky-400 hover:bg-sky-50"
              >
                <span className="text-base leading-none">+</span> {t('Add session')}
              </button>
              </div>
              </div>
            </section>
          </div>
        )}
      </div>
      {creating ? (
        <PlanForm
          plan={null}
          canDelete={false}
          sessions={0}
          onClose={() => setCreating(false)}
          onSave={(draft) => {
            createPlan(draft)
            setCreating(false)
          }}
          onDelete={() => setCreating(false)}
        />
      ) : null}
      {typesFor ? (
        <BlockTypesModal
          book={blocks}
          weeks={typesFor.length}
          current={shared.size === 1 ? ([...shared][0] ?? null) : null}
          onClear={typesFor.some((item) => tags[item]) ? () => {
            changeBlocks(tagWeeks(blocks, info.id, typesFor, null))
            setTypesFor(null)
          } : null}
          onChoose={(kindId) => {
            changeBlocks(tagWeeks(blocks, info.id, typesFor, kindId))
            setTypesFor(null)
          }}
          onCreate={(label, color) => {
            const made = addKind(blocks, label, color)
            if (made.id === null) return
            changeBlocks(tagWeeks(made.book, info.id, typesFor, made.id))
            setTypesFor(null)
          }}
          onRemove={(kindId) => changeBlocks(removeKind(blocks, kindId))}
          onClose={() => setTypesFor(null)}
        />
      ) : null}
    </Frame>
  )
}

function Frame({ children }: { children: ReactNode }) {
  return (
    <div className="calendar-page min-h-[calc(100vh-3.5rem)] px-4 pb-12 pt-5 sm:px-8 sm:pt-8">
      <div className={PAGE_INNER}>{children}</div>
    </div>
  )
}

function Panes({ pane, onPane, info, picker }: { pane: Pane; onPane: (pane: Pane) => void; info: PlanInfo; picker: ReactNode }) {
  const t = useT()
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
      <PlanHeading info={info} picker={picker} />
      <SkyPillSubtabs
        label={t('Planner')}
        value={pane}
        onChange={onPane}
        options={[
          { id: 'week', label: t('Plan') },
          { id: 'stats', label: t('Stats') },
        ]}
      />
    </div>
  )
}

/** The plan: its name, which opens the list of plans, and what it aims for. */
function PlanHeading({ info, picker }: { info: PlanInfo; picker: ReactNode }) {
  const t = useT()
  const race = raceText(info.raceDate)
  return (
    <header className="min-w-0 flex-[1_1_18rem]">
      <div className="flex flex-nowrap items-center gap-2.5">
        {picker}
        {race ? (
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-amber-200/90 bg-amber-100 px-3 py-1 text-xs font-bold text-amber-900">
            <SportIcon sport="run" className="h-3.5 w-3.5" />
            {race}
          </span>
        ) : null}
      </div>
      {/* The note stays in the plan form: the timeline below already shows the blocks. */}
      {info.goal ? <p className="mt-1 text-sm text-slate-500">{t('Goal: {goal}', { goal: info.goal })}</p> : null}
    </header>
  )
}

/** The week in two lines: where you are, and what it adds up to. The day bars show its rhythm. */
function WeekHeader({
  week,
  km,
  load,
  change,
  elevationM,
  done,
  count,
  onWeek,
}: {
  week: string
  km: number[]
  load: WeekLoad
  change: number | null
  elevationM: number
  done: number
  count: number
  onWeek: (week: string, slide?: 'next' | 'prev' | null) => void
}) {
  const t = useT()
  const current = weekOf(new Date())
  const todayIndex = week === current ? (new Date().getDay() + 6) % 7 : -1
  const distance = loadKm(load)
  const seconds = loadSec(load)
  const about = load.plannedSec > 0 || load.unknown ? '≈ ' : ''
  const arrow = 'cal-btn grid h-9 w-9 place-items-center rounded-full border border-slate-200 bg-white p-0 text-slate-700'
  return (
    <header className="border-b border-slate-100 pb-4">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          {/* The arrows come first: they stay put while the length of the date changes. */}
          <div role="group" aria-label={t('Change week')} className="flex shrink-0 gap-1">
            <button type="button" className={arrow} onClick={() => onWeek(shiftWeek(week, -1), 'prev')} aria-label={t('Previous week')}>
              <Chevron left />
            </button>
            <button type="button" className={arrow} onClick={() => onWeek(shiftWeek(week, 1), 'next')} aria-label={t('Next week')}>
              <Chevron />
            </button>
          </div>
          <h2 className="whitespace-nowrap font-display text-xl font-extrabold leading-none tracking-tight text-slate-900 sm:text-2xl">{weekRange(week)}</h2>
          <span className="hidden text-sm font-medium text-slate-400 sm:inline">{t('W{n}', { n: isoWeekNumber(parseDay(week)) })}</span>
          {week === current ? null : (
            <button type="button" onClick={() => onWeek(current, null)} className="rounded-full px-2 py-1 text-xs font-semibold text-sky-700 transition-colors hover:bg-sky-50">
              {t('Today')}
            </button>
          )}
        </div>
      <div className="mt-3 flex items-end justify-between gap-4">
        <p className="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-1.5 text-sm tabular-nums text-slate-600">
          {distance > 0 ? (
            <span className="font-display text-lg font-bold leading-none text-slate-900">
              {about}
              {formatDistance(distance * 1000)}
            </span>
          ) : null}
          {seconds > 0 ? <span>{formatDuration(seconds)}</span> : null}
          {elevationM >= 1 ? <span>{t('{meters} m climb', { meters: num(Math.round(elevationM)) })}</span> : null}
          {count > 0 ? <span>{t('{done} of {count} done', { done, count })}</span> : seconds > 0 ? null : <span>{t('Nothing planned')}</span>}
          {change === null ? null : <LoadChange value={change} />}
        </p>
        {/* Only runs fill the bars, so a week without one has nothing to show. */}
        {km.some((value) => value > 0) ? <WeekBars km={km} todayIndex={todayIndex} /> : null}
      </div>
    </header>
  )
}

/** Km run on each day of the week. */
function WeekBars({ km, todayIndex }: { km: number[]; todayIndex: number }) {
  const t = useT()
  const max = Math.max(...km, 1)
  const total = km.reduce((sum, value) => sum + value, 0)
  return (
    <div className="flex shrink-0 items-end gap-1.5 sm:gap-2">
      <span className="sr-only">{t('{km} km run this week', { km: num(total, 1) })}</span>
      {km.map((value, index) => (
        <div key={index} className="flex w-2.5 flex-col items-center gap-1" aria-hidden title={value > 0 ? formatDistance(value * 1000) : undefined}>
          <span
            className="w-2 rounded-full"
            style={{ height: value > 0 ? `${Math.max(8, (value / max) * 36)}px` : '4px', background: value > 0 ? (index === todayIndex ? '#0EA5E9' : '#38BDF8') : '#E2E8F0' }}
          />
          <span className={`text-[10px] font-semibold leading-none ${index === todayIndex ? 'text-slate-900' : 'text-slate-400'}`}>{dayLetter(index)}</span>
        </div>
      ))}
    </div>
  )
}

/** Card colors from the workout-card reference. Long and climb follow the same recipe. */
const SESSION_CARD: Record<SessionTag, { card: string; badge: string; check: string }> = {
  ef: {
    card: 'bg-sky-50/80 border-l-sky-500',
    badge: 'bg-sky-100 text-sky-800',
    check: 'border-sky-200 hover:border-sky-500 hover:bg-sky-500',
  },
  threshold: {
    card: 'bg-amber-50/80 border-l-amber-500',
    badge: 'bg-amber-100 text-amber-800',
    check: 'border-amber-200 hover:border-amber-500 hover:bg-amber-500',
  },
  vma: {
    card: 'bg-rose-50/70 border-l-rose-400',
    badge: 'bg-rose-100 text-rose-800',
    check: 'border-rose-200 hover:border-rose-500 hover:bg-rose-500',
  },
  long: {
    card: 'bg-teal-50/80 border-l-teal-400',
    badge: 'bg-teal-100 text-teal-800',
    check: 'border-teal-200 hover:border-teal-500 hover:bg-teal-500',
  },
  climb: {
    card: 'bg-violet-50/80 border-l-violet-400',
    badge: 'bg-violet-100 text-violet-800',
    check: 'border-violet-200 hover:border-violet-500 hover:bg-violet-500',
  },
}

const STRENGTH_CARD = {
  card: 'bg-pink-50/80 border-l-pink-400',
  badge: 'bg-pink-100 text-pink-800',
  check: 'border-pink-200 hover:border-pink-500 hover:bg-pink-500',
}

type Press = { id: string; pointerId: number; x: number; y: number; moved: number; dragging: boolean; timer: number; to: number }

/** Where a held session would land: the gap before this row, or after the last one. */
function gapIndex(list: HTMLElement, y: number): number {
  const rows = [...list.querySelectorAll<HTMLElement>('[data-session-id]')]
  for (let index = 0; index < rows.length; index += 1) {
    const box = rows[index].getBoundingClientRect()
    if (y < box.top + box.height / 2) return index
  }
  return rows.length
}

function WeekSessionList({
  sessions,
  kmh,
  runs,
  byId,
  onOpen,
  onComplete,
  onCompleteDay,
  onDelete,
  onRestore,
  onDetach,
  onReorder,
}: {
  sessions: PlannedSession[]
  kmh: number | null
  /** Runs of this week that are not linked to a session yet. */
  runs: Activity[]
  byId: Map<string, Activity>
  onOpen: (session: PlannedSession) => void
  onComplete: (session: PlannedSession, activityId: string | null) => void
  onCompleteDay: (session: PlannedSession, day: string) => void
  onDelete: (session: PlannedSession) => void
  onRestore: (session: PlannedSession) => void
  onDetach: (session: PlannedSession) => void
  /** `to` is the gap index in the week, before the row was removed. */
  onReorder: (id: string, to: number) => void
}) {
  const listRef = useRef<HTMLUListElement>(null)
  const press = useRef<Press | null>(null)
  const ignoreClick = useRef(false)
  const [drag, setDrag] = useState<{ id: string; to: number } | null>(null)

  useEffect(() => {
    if (!drag) return
    const block = (event: TouchEvent) => event.preventDefault()
    document.addEventListener('touchmove', block, { passive: false })
    return () => document.removeEventListener('touchmove', block)
  }, [drag])

  useEffect(() => () => {
    if (press.current) window.clearTimeout(press.current.timer)
  }, [])

  const begin = (event: ReactPointerEvent<HTMLUListElement>) => {
    if (event.button !== 0) return
    const target = event.target as Element
    if (target.closest('button:not([data-open]), [role="menu"], [data-link]')) return
    const row = target.closest<HTMLElement>('[data-session-id]')
    if (!row?.dataset.sessionId || !listRef.current) return
    const pointerId = event.pointerId
    const id = row.dataset.sessionId
    const timer = window.setTimeout(() => {
      const current = press.current
      const list = listRef.current
      if (!current || current.pointerId !== pointerId || !list) return
      current.dragging = true
      try {
        list.setPointerCapture(pointerId)
      } catch {
        /* the pointer was already released */
      }
      const to = gapIndex(list, current.y)
      current.to = to
      setDrag({ id, to })
    }, 220)
    press.current = { id, pointerId, x: event.clientX, y: event.clientY, moved: 0, dragging: false, timer, to: 0 }
  }

  const move = (event: ReactPointerEvent<HTMLUListElement>) => {
    const current = press.current
    const list = listRef.current
    if (!current || current.pointerId !== event.pointerId || !list) return
    current.moved = Math.max(current.moved, Math.hypot(event.clientX - current.x, event.clientY - current.y))
    if (!current.dragging) {
      if (current.moved > 12) {
        window.clearTimeout(current.timer)
        ignoreClick.current = true
        press.current = null
        window.setTimeout(() => {
          ignoreClick.current = false
        }, 400)
      }
      return
    }
    event.preventDefault()
    const to = gapIndex(list, event.clientY)
    current.to = to
    current.y = event.clientY
    setDrag((value) => (value && value.to === to ? value : { id: current.id, to }))
  }

  const end = (event: ReactPointerEvent<HTMLUListElement>) => {
    const current = press.current
    if (!current || current.pointerId !== event.pointerId) return
    window.clearTimeout(current.timer)
    press.current = null
    if (current.dragging && current.moved > 12) {
      ignoreClick.current = true
      onReorder(current.id, current.to)
    }
    setDrag(null)
  }

  return (
    <ul
      ref={listRef}
      className={`flex flex-col gap-3 empty:hidden ${drag ? 'touch-none' : 'touch-pan-y'}`}
      onPointerDown={begin}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
      onClickCapture={(event) => {
        if (!ignoreClick.current) return
        ignoreClick.current = false
        event.preventDefault()
        event.stopPropagation()
      }}
    >
      {sessions.map((session, index) => (
        <Fragment key={session.id}>
          {drag && drag.id !== session.id && drag.to === index ? <li aria-hidden className="h-1 rounded-full bg-sky-500" /> : null}
          <SessionRow
            session={session}
            kmh={kmh}
            runs={runs}
            linked={session.activityId ? (byId.get(session.activityId) ?? null) : null}
            lifted={drag?.id === session.id}
            onOpen={() => onOpen(session)}
            onComplete={(activityId) => onComplete(session, activityId)}
            onCompleteDay={(day) => onCompleteDay(session, day)}
            onDelete={() => onDelete(session)}
            onRestore={() => onRestore(session)}
            onDetach={() => onDetach(session)}
          />
        </Fragment>
      ))}
      {drag && drag.to === sessions.length ? <li aria-hidden className="h-1 rounded-full bg-sky-500" /> : null}
    </ul>
  )
}

function SessionRow({
  session,
  kmh,
  runs,
  linked,
  lifted = false,
  onOpen,
  onComplete,
  onCompleteDay,
  onDelete,
  onRestore,
  onDetach,
}: {
  session: PlannedSession
  kmh: number | null
  /** Unlinked runs of this week, offered when the check is pressed. */
  runs: Activity[]
  linked: Activity | null
  lifted?: boolean
  onOpen: () => void
  onComplete: (activityId: string | null) => void
  onCompleteDay: (day: string) => void
  onDelete: () => void
  onRestore: () => void
  /** Back to planned, without the run. */
  onDetach: () => void
}) {
  const t = useT()
  const menuRef = useRef<HTMLDivElement>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [linking, setLinking] = useState(false)
  const [dating, setDating] = useState(false)
  const [doneDay, setDoneDay] = useState(() => defaultDoneDay(session.week))
  const strength = session.sport === 'strength'
  const zone = strength ? STRENGTH_CARD : SESSION_CARD[session.tag]
  const totals = totalsText(session.blocks, session.tag, kmh)
  // Once a run is linked, the card says what was run, not what was planned.
  const figures = linked && !strength ? { time: formatDuration(linked.movingSec), distance: formatDistance(linked.distanceM) } : totals
  const load = strength ? strengthLoad(session.strength ?? []) : null
  const done = session.status === 'done'
  const cancelled = session.status === 'cancelled'
  const summary = strength
    ? (session.strength ?? []).map((exercise) => exercise.name).join(' · ')
    : isSimple(session.tag)
      ? ''
      : blocksSummary(session.blocks)

  useEffect(() => {
    if (!menuOpen) return
    const onPointer = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) setMenuOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false)
    }
    document.addEventListener('mousedown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [menuOpen])

  const pickRun = (activityId: string | null) => {
    setLinking(false)
    onComplete(activityId)
  }

  return (
    <li data-session-id={session.id} className={`${menuOpen || lifted ? 'relative z-20' : ''} ${cancelled ? 'opacity-45' : ''}`}>
      <div className={`relative rounded-2xl border-l-4 transition-all ${lifted ? 'scale-[0.98] opacity-60 shadow-sky' : ''} ${done ? 'border-l-emerald-500 bg-emerald-50/50' : zone.card}`}>
        <div className="flex items-center justify-between gap-3">
          <button type="button" data-open onClick={onOpen} className="flex min-w-0 flex-1 items-center gap-3 p-3.5 text-left">
            <span className="min-w-0">
              <span className="flex flex-wrap items-center gap-2">
                <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${cancelled ? 'line-through' : ''} ${zone.badge}`}>
                  {strength ? (
                    <span className="inline-flex items-center gap-1">
                      <SportIcon sport="strength" className="h-3 w-3" />
                      {t('Strength')}
                    </span>
                  ) : (
                    tagLabel(session.tag)
                  )}
                </span>
                <span className="text-sm font-bold tabular-nums text-slate-900">
                  {strength
                    ? plural((session.strength ?? []).length, '{count} exercise', '{count} exercises', { count: (session.strength ?? []).length })
                    : figures.time}
                </span>
                {strength && load && load.volumeKg > 0 ? <span className="text-xs font-medium tabular-nums text-slate-500">{t('{volume} kg', { volume: num(Math.round(load.volumeKg)) })}</span> : null}
                {!strength && figures.distance !== '—' ? <span className="text-xs font-medium tabular-nums text-slate-500">{figures.distance}</span> : null}
                {done ? <span className="text-[11px] font-semibold text-emerald-700">✓ {t('Completed')}</span> : null}
              </span>
              {summary ? <span className="mt-1 block truncate text-xs text-slate-600">{summary}</span> : null}
            </span>
            {strength ? null : <WorkoutStrip blocks={session.blocks} tag={session.tag} kmh={kmh} small className="ml-auto hidden w-24 shrink-0 sm:flex" />}
          </button>
          <div ref={menuRef} className="flex shrink-0 items-center gap-1.5 py-3.5 pr-3.5">
            <button
              type="button"
              aria-pressed={done}
              aria-expanded={linking}
              aria-label={strength ? t('Mark as completed') : t('Link a run from this week')}
              title={strength ? t('Mark as completed') : t('Link a run from this week')}
              onClick={() => {
                if (cancelled) {
                  onRestore()
                  return
                }
                setMenuOpen(false)
                if (strength) {
                  setDoneDay(defaultDoneDay(session.week))
                  setDating(true)
                  return
                }
                setLinking((open) => !open)
              }}
              className={`flex h-8 w-8 items-center justify-center rounded-full transition-all active:scale-90 ${
                done ? 'bg-emerald-500 text-white shadow-sm' : `border bg-white text-slate-400 shadow-sm hover:text-white ${zone.check}`
              }`}
            >
              <CardCheckIcon />
            </button>
            <button
              type="button"
              aria-expanded={menuOpen}
              aria-haspopup="menu"
              aria-label={t('More options')}
              onClick={() => {
                setLinking(false)
                setMenuOpen((open) => !open)
              }}
              className={`flex h-8 w-7 items-center justify-center rounded-full transition-colors ${menuOpen ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-400 hover:bg-white/80 hover:text-slate-700'}`}
            >
              <CardMoreIcon />
            </button>
            {menuOpen ? (
              <div role="menu" className="absolute right-3 top-12 z-30 w-48 rounded-2xl border border-slate-200/90 bg-white p-1.5 text-xs shadow-lg shadow-sky-900/10">
                {cancelled ? (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false)
                      onRestore()
                    }}
                    className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left font-medium text-slate-700 transition-colors hover:bg-sky-50"
                  >
                    {t('Restore')}
                  </button>
                ) : (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false)
                      onOpen()
                    }}
                    className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left font-medium text-slate-700 transition-colors hover:bg-sky-50"
                  >
                    <CardPencilIcon />
                    <span>{t('Edit')}</span>
                  </button>
                )}
                {done ? (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false)
                      onDetach()
                    }}
                    className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left font-medium text-slate-700 transition-colors hover:bg-sky-50"
                  >
                    <span>{strength ? t('Mark as planned') : session.activityId ? t('Detach from run') : t('Mark as planned')}</span>
                  </button>
                ) : null}
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false)
                    onDelete()
                  }}
                  className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left font-semibold text-rose-600 transition-colors hover:bg-rose-50"
                >
                  <CardTrashIcon />
                  <span>{t('Delete')}</span>
                </button>
              </div>
            ) : null}
          </div>
        </div>
        {linking && !cancelled && !strength ? (
          <div data-link className="border-t border-slate-200/70 px-3.5 pb-3 pt-2.5">
            <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-slate-400">{t('Link a run from this week')}</p>
            {linked ? (
              <p className="mt-2 truncate text-xs font-semibold text-emerald-700">
                {t('Linked: {name} · {distance} · {time}', {
                  name: linked.name,
                  distance: formatDistance(linked.distanceM),
                  time: formatDuration(linked.movingSec),
                })}
              </p>
            ) : null}
            {runs.length === 0 ? (
              <p className="mt-2 text-sm text-slate-400">{t('No unlinked run this week.')}</p>
            ) : (
              <ul className="mt-1">
                {runs.map((run) => (
                  <li key={run.id}>
                    <button type="button" onClick={() => pickRun(run.id)} className="flex w-full items-center gap-3 rounded-xl py-2 text-left hover:bg-white/70">
                      <span className="w-10 shrink-0 text-xs font-semibold uppercase text-slate-400">{dayName(run.date)}</span>
                      <span className="min-w-0 flex-1 truncate text-sm text-slate-800">{run.name}</span>
                      <span className="shrink-0 text-xs tabular-nums text-slate-400">
                        {formatDistance(run.distanceM)} · {formatDuration(run.movingSec)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <button type="button" onClick={() => pickRun(null)} className="mt-1 text-xs font-semibold text-slate-400 hover:text-slate-900">
              {t('Complete without an activity')}
            </button>
          </div>
        ) : null}
        {dating ? (
          <Modal title={t('When did you do it?')} onClose={() => setDating(false)}>
            <div className="flex flex-col gap-3 px-5 pb-5">
              <input type="date" value={doneDay} onChange={(event) => setDoneDay(event.target.value)} className="rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 outline-none" />
              <button
                type="button"
                disabled={!/^\d{4}-\d{2}-\d{2}$/.test(doneDay)}
                onClick={() => {
                  setDating(false)
                  onCompleteDay(doneDay)
                }}
                className="rounded-2xl bg-sky-500 py-3 text-sm font-semibold text-white disabled:opacity-50"
              >
                {t('Mark as completed')}
              </button>
            </div>
          </Modal>
        ) : null}
      </div>
    </li>
  )
}

/** A block being stretched: the weeks it had, and the weeks it covers right now. */
type Stretch = { kind: string; edge: 'start' | 'end'; run: string[]; weeks: string[] }

/** Bar of a week that has no block type. */
const NO_BLOCK = '#94A3B8'

/**
 * The plan from left to right, up to the race. Closed, it is one line: the block of the open week, and where that week is in the plan.
 * Open, it shows the blocks as named bands, and under them the km of every week.
 */
function PlanTimeline({
  week,
  loads,
  sports,
  empty,
  open,
  onToggle,
  tagging,
  onWeek,
  onCreate,
}: {
  week: string
  /** Every week to list, in order. */
  loads: WeekLoad[]
  /** Sport of the sessions of each week, for the weeks that have no km. */
  sports: ReadonlyMap<string, PlannedSession['sport']>
  /** The plan has no session, no block and no race yet: only the last weeks are shown. */
  empty: boolean
  open: boolean
  onToggle: () => void
  tagging: Tagging
  onWeek: (week: string) => void
  onCreate: () => void
}) {
  const t = useT()
  const rootRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const detailsId = useId()
  const stretchRef = useRef<Stretch | null>(null)
  const [stretch, setStretch] = useState<Stretch | null>(null)

  // Keeps the open week in sight when the plan is wider than the screen. Only the timeline scrolls, never the page.
  useEffect(() => {
    const list = listRef.current
    const row = list?.querySelector<HTMLElement>(`[data-week="${week}"]`)
    if (!list || !row) return
    const [box, item] = [list.getBoundingClientRect(), row.getBoundingClientRect()]
    if (item.left < box.left || item.right > box.right) list.scrollLeft += item.left - box.left - (box.width - item.width) / 2
  }, [week, open])

  // While a block is stretched, the timeline shows the result before it is saved.
  const tags = useMemo(() => {
    if (!stretch) return tagging.tags
    const shown = { ...tagging.tags }
    for (const item of stretch.run) delete shown[item]
    for (const item of stretch.weeks) shown[item] = stretch.kind
    return shown
  }, [stretch, tagging.tags])

  // The week nearest to a point across the screen. The pointer is on the band, not on a week, while stretching.
  const weekAt = (x: number): string | null => {
    let best: string | null = null
    let bestDistance = Infinity
    rootRef.current?.querySelectorAll<HTMLElement>('[data-week]').forEach((row) => {
      const box = row.getBoundingClientRect()
      const distance = x < box.left ? box.left - x : x > box.right ? x - box.right : 0
      if (distance < bestDistance) {
        best = row.dataset.week ?? null
        bestDistance = distance
      }
    })
    return best
  }

  const begin = (kind: string, edge: 'start' | 'end', run: string[], event: ReactPointerEvent) => {
    event.preventDefault()
    // The root keeps the pointer even when the grip is redrawn under it.
    rootRef.current?.setPointerCapture(event.pointerId)
    const state: Stretch = { kind, edge, run, weeks: run }
    stretchRef.current = state
    setStretch(state)
  }
  const move = (event: ReactPointerEvent) => {
    const current = stretchRef.current
    const found = weekAt(event.clientX)
    if (!current || !found) return
    const first = current.run[0]
    const last = current.run[current.run.length - 1]
    // A block keeps at least one week: the edge cannot cross the other one.
    const weeks = current.edge === 'start' ? weeksBetween(found < last ? found : last, last) : weeksBetween(first, found > first ? found : first)
    if (weeks.join() === current.weeks.join()) return
    const updated = { ...current, weeks }
    stretchRef.current = updated
    setStretch(updated)
  }
  const finish = (event: ReactPointerEvent, save: boolean) => {
    const current = stretchRef.current
    if (!current) return
    stretchRef.current = null
    setStretch(null)
    if (rootRef.current?.hasPointerCapture(event.pointerId)) rootRef.current.releasePointerCapture(event.pointerId)
    if (save && current.weeks.join() !== current.run.join()) tagging.onStretch(current.run, current.weeks, current.kind)
  }

  // Consecutive weeks with the same block type share one band.
  const groups: { kind: string | null; rows: WeekLoad[] }[] = []
  for (const row of loads) {
    const kind = tags[row.week] ?? null
    const last = groups[groups.length - 1]
    if (last && kind !== null && last.kind === kind) last.rows.push(row)
    else groups.push({ kind, rows: [row] })
  }
  const kindById = new Map(tagging.kinds.map((kind) => [kind.id, kind]))
  const max = Math.max(...loads.map(loadKm), 1)
  const current = weekOf(new Date())
  const phase = kindById.get(tags[week] ?? '') ?? null
  const phaseWeeks = phase ? runOf(tags, week) : []
  return (
    <section
      ref={rootRef}
      aria-label={t('Weeks of the plan')}
      className={`rounded-3xl border border-slate-200/80 bg-white shadow-sky-sm ${stretch ? 'cursor-ew-resize select-none' : ''}`}
      onPointerMove={stretch ? move : undefined}
      onPointerUp={stretch ? (event) => finish(event, true) : undefined}
      onPointerCancel={stretch ? (event) => finish(event, false) : undefined}
    >
      <button
        type="button"
        aria-expanded={open}
        aria-controls={detailsId}
        onClick={onToggle}
        className="flex w-full items-center gap-3 rounded-3xl px-4 py-3 text-left text-sm transition-colors hover:bg-sky-50 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-sky-500/40 sm:px-6"
      >
        {empty ? (
          <span className="flex-1 text-slate-600">{t('Km run in the last weeks')}</span>
        ) : (
          <>
            <span className="shrink-0 font-semibold text-slate-900">{phase ? kindLabel(phase) : t('No block')}</span>
            {phase ? <span className="hidden shrink-0 tabular-nums text-slate-500 sm:inline">{t('week {n} of {count}', { n: phaseWeeks.indexOf(week) + 1, count: phaseWeeks.length })}</span> : null}
            <MiniPlan loads={loads} week={week} raceWeek={tagging.raceWeek} colorOf={(item) => kindById.get(tags[item] ?? '')?.color ?? '#CBD5E1'} />
          </>
        )}
        <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={`shrink-0 text-slate-400 transition-transform motion-reduce:transition-none ${open ? 'rotate-180' : ''}`}>
          <path d="M4.5 7.5 10 13l5.5-5.5" />
        </svg>
      </button>
      <div id={detailsId} hidden={!open} className="px-3 pb-3 sm:px-5 sm:pb-4">
      {empty ? null : <h3 className="mb-2 text-xs font-semibold text-slate-500">{t('Km per week')}</h3>}
      <div ref={listRef} className="flex overflow-x-auto pb-1 [scrollbar-color:#CBD5E1_transparent] [scrollbar-width:thin] [@media(hover:none)]:[scrollbar-width:none]">
        {groups.map((group) => {
          const kind = group.kind ? (kindById.get(group.kind) ?? null) : null
          const first = group.rows[0].week
          const run = kind ? runOf(tags, first) : []
          return (
            // A block is as wide as its weeks, so every week keeps the same width.
            <div key={first} style={{ flex: `${group.rows.length} 0 ${group.rows.length * WEEK_MIN_PX}px` }}>
              {kind ? (
                <BlockBand
                  kind={kind}
                  active={stretch !== null && stretch.kind === kind.id && stretch.weeks.includes(first)}
                  weeks={run.length}
                  onOpen={() => tagging.onTag(run)}
                  onDelete={() => tagging.onClear(run)}
                  onBegin={(edge, event) => begin(kind.id, edge, run, event)}
                />
              ) : empty ? null : (
                <button
                  type="button"
                  aria-label={t('Add a block type to {week}', { week: weekRange(first) })}
                  title={t('Add a block type')}
                  onClick={() => tagging.onTag([first])}
                  className="mx-0.5 grid h-7 w-[calc(100%-4px)] place-items-center rounded-lg border border-dashed border-slate-300 text-sm leading-none text-slate-500 transition-colors hover:border-sky-400 hover:bg-sky-50 hover:text-sky-700"
                >
                  +
                </button>
              )}
              <ul className="mt-1.5 flex">
                {group.rows.map((row) => (
                  <li key={row.week} data-week={row.week} className="min-w-0 flex-1">
                    <WeekColumn
                      row={row}
                      on={row.week === week}
                      current={row.week === current}
                      race={row.week === tagging.raceWeek}
                      // The month is written once, where it changes.
                      month={row === loads[0] || parseDay(row.week).getDate() <= 7}
                      max={max}
                      color={kind?.color ?? NO_BLOCK}
                      sport={sports.get(row.week) ?? null}
                      onOpen={() => onWeek(row.week)}
                    />
                  </li>
                ))}
              </ul>
            </div>
          )
        })}
      </div>
      </div>
      {empty ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-4 py-3 sm:px-6">
          <p className="text-sm text-slate-500">{t('Add a race date to see every week up to the race.')}</p>
          <button type="button" onClick={onCreate} className={BTN_PRIMARY}>
            {t('Create a plan')}
          </button>
        </div>
      ) : null}
    </section>
  )
}

/** The whole plan as one thin line in the colors of its blocks. The open week stands out, and the flag is the race. */
function MiniPlan({ loads, week, raceWeek, colorOf }: { loads: WeekLoad[]; week: string; raceWeek: string | null; colorOf: (week: string) => string }) {
  return (
    <span className="flex h-5 min-w-0 flex-1 items-center" aria-hidden="true">
      {loads.map((row) => (
        <Fragment key={row.week}>
          <span className={`min-w-0 flex-1 ${row.week === week ? 'h-4 rounded-sm ring-2 ring-slate-900' : 'h-1.5'}`} style={{ background: colorOf(row.week) }} />
          {row.week === raceWeek ? <span className="mx-0.5 shrink-0"><FlagIcon /></span> : null}
        </Fragment>
      ))}
    </span>
  )
}

/** Narrowest week: the longest built-in block name still fits over a single one. */
const WEEK_MIN_PX = 66
const BAR_MAX_PX = 44

/** One week: its km, the bar (run in full color, still to run lighter) and its Monday. */
function WeekColumn({
  row,
  on,
  current,
  race,
  month,
  max,
  color,
  sport,
  onOpen,
}: {
  row: WeekLoad
  on: boolean
  current: boolean
  race: boolean
  month: boolean
  /** Km of the biggest week, which has the tallest bar. */
  max: number
  color: string
  sport: PlannedSession['sport'] | null
  onOpen: () => void
}) {
  const t = useT()
  const km = loadKm(row)
  const { easy, medium, hard, plain } = row.done
  const done = km > 0 ? (easy + medium + hard + plain) / km : 0
  const monday = parseDay(row.week)
  const label = [weekRange(row.week), km > 0 ? `${num(Math.max(1, Math.round(km)))} km` : null, current ? t('This week') : null, race ? t('Run day') : null].filter(Boolean).join(', ')
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-current={on ? 'true' : undefined}
      onClick={onOpen}
      className={`flex w-full flex-col items-center rounded-xl pb-1.5 pt-1 text-xs tabular-nums transition-colors ${on ? 'bg-sky-50 ring-1 ring-inset ring-sky-400' : 'hover:bg-slate-50'}`}
    >
      <span className="flex flex-col items-center justify-end" style={{ height: BAR_MAX_PX + 20 }}>
        {km > 0 ? (
          <>
            <span className="flex items-center gap-1 font-semibold leading-5 text-slate-700">
              {race ? <FlagIcon /> : null}
              {num(Math.max(1, Math.round(km)))}
            </span>
            <span className="flex w-7 flex-col overflow-hidden rounded-md" style={{ height: Math.max(3, (km / max) * BAR_MAX_PX) }}>
              <span className="flex-1" style={{ background: color, opacity: 0.45 }} />
              <span style={{ height: `${done * 100}%`, background: color }} />
            </span>
          </>
        ) : race ? (
          <FlagIcon />
        ) : sport ? (
          <span className={sport === 'strength' ? 'text-pink-400' : 'text-slate-400'}>
            <SportIcon sport={sport} className="h-4 w-4" />
          </span>
        ) : (
          <span className="h-0.5 w-7 rounded-full bg-slate-200" />
        )}
      </span>
      <span className={`mt-1 whitespace-nowrap leading-4 ${current ? 'rounded-full bg-sky-600 px-1.5 font-semibold text-white' : on ? 'font-semibold text-slate-900' : 'text-slate-500'}`}>
        {month ? fmtDate(monday, { day: 'numeric', month: 'short' }) : monday.getDate()}
      </span>
    </button>
  )
}

/**
 * Band of a block: its name in its color, over the weeks it covers.
 * Hovering shows a grip at each end: drag a grip to stretch the block over more weeks, or to shrink it.
 * Clicking it opens the block type window for the whole block. Right-click (or a long press) offers to delete the tag of the whole block.
 */
function BlockBand({
  kind,
  active,
  weeks,
  onOpen,
  onDelete,
  onBegin,
}: {
  kind: BlockKind
  active: boolean
  /** Weeks the whole block covers. */
  weeks: number
  onOpen: () => void
  onDelete: () => void
  onBegin: (edge: 'start' | 'end', event: ReactPointerEvent) => void
}) {
  const t = useT()
  const name = kindLabel(kind)
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  const grip = (edge: 'start' | 'end') => (
    <span
      title={t('Drag to stretch the block')}
      onPointerDown={(event) => onBegin(edge, event)}
      style={{ touchAction: 'none' }}
      className={`absolute inset-y-0 z-10 flex w-2.5 cursor-ew-resize items-center justify-center transition-opacity ${edge === 'start' ? 'left-0' : 'right-0'} ${active ? 'opacity-100' : 'opacity-0 group-hover/band:opacity-100 [@media(hover:none)]:opacity-60'}`}
    >
      <span className="h-3.5 w-1 rounded-full" style={{ background: kind.color }} />
    </span>
  )
  return (
    <div className="group/band relative mx-0.5 h-7">
      <button
        type="button"
        aria-label={t('{name} block: change its type', { name })}
        title={t('{name} · click to change, right-click to delete, drag an end to stretch', { name })}
        onClick={onOpen}
        onContextMenu={(event) => {
          event.preventDefault()
          setMenu(menuPoint(event, event.currentTarget))
        }}
        className="h-full w-full truncate rounded-lg px-1 text-center text-[11px] font-semibold text-slate-900 outline-none transition-[filter] hover:brightness-95 focus-visible:ring-2 focus-visible:ring-sky-500"
        style={{ background: `${kind.color}4D` }}
      >
        {name}
      </button>
      {grip('start')}
      {grip('end')}
      {menu ? (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          label={t('{name} block', { name })}
          onClose={() => setMenu(null)}
          items={[{ label: plural(weeks, 'Delete tag · {count} week', 'Delete tag · {count} weeks'), icon: <BinIcon />, danger: true, onSelect: onDelete }]}
        />
      ) : null}
    </div>
  )
}

/** The race, at the end of the timeline. */
function FlagIcon() {
  return (
    <svg className="h-3.5 w-3.5 shrink-0 text-amber-600" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <path d="M3 1.5a.75.75 0 0 1 1.5 0V2h8a.6.6 0 0 1 .5.95L11.3 5.5 13 8.05a.6.6 0 0 1-.5.95h-8v5.5a.75.75 0 0 1-1.5 0v-13Z" />
    </svg>
  )
}

function weekRange(week: string): string {
  const monday = parseDay(week)
  const sunday = new Date(monday)
  sunday.setDate(monday.getDate() + 6)
  return rangeLabel(monday, sunday)
}

function dayName(iso: string): string {
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? '' : weekdayName((date.getDay() + 6) % 7, 'short')
}

function CardCheckIcon() {
  return (
    <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M20 6 9 17l-5-5" />
    </svg>
  )
}

function CardMoreIcon() {
  return (
    <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="1" />
      <circle cx="12" cy="5" r="1" />
      <circle cx="12" cy="19" r="1" />
    </svg>
  )
}

function CardPencilIcon() {
  return (
    <svg className="h-3.5 w-3.5 text-sky-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z" />
      <path d="m15 5 4 4" />
    </svg>
  )
}

function CardTrashIcon() {
  return (
    <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 6h18" />
      <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
      <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
      <path d="M10 11v6" />
      <path d="M14 11v6" />
    </svg>
  )
}

function BinIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3.5 4.5h9M6.2 4.4V3.2h3.6v1.2M4.4 4.5l.5 8.2h6.2l.5-8.2" />
    </svg>
  )
}

function Chevron({ left = false }: { left?: boolean }) {
  return (
    <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={left ? 'M12.5 4.5 7 10l5.5 5.5' : 'M7.5 4.5 13 10l-5.5 5.5'} />
    </svg>
  )
}
