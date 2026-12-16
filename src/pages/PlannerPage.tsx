import { Fragment, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode, type TouchEvent as ReactTouchEvent } from 'react'
import { PAGE_INNER, PAGE_TOOLS } from '../components/layout'
import { SkyPillSubtabs } from '../components/SkyPillSubtabs'
import { ContextMenu, menuPoint } from '../components/ContextMenu'
import { PlanPicker } from '../components/PlanPicker'
import { PlanStats } from '../components/PlanStats'
import { BlockTypesModal } from '../components/WeekTags'
import { addKind, clearPlanTags, kindLabel, kindsOf, loadBlocks, removeKind, runOf, saveBlocks, tagWeeks, tagsOf, weeksBetween, type BlockBook, type BlockKind } from '../lib/blocks'
import { SessionEditor, SessionViewer, TAG_PALETTE, WorkoutStrip } from '../components/PlanSession'
import { StrengthActivityView } from '../components/StrengthSession'
import { SportIcon } from '../components/SportIcon'
import { SessionView } from '../components/SessionView'
import { useActivities } from '../lib/activities'
import { isoWeekNumber, localDayKey, rangeLabel } from '../lib/calendar'
import { formatDistance, formatDuration } from '../lib/format'
import { fmtDate, monthName, num, plural, useT, weekdayName } from '../lib/i18n'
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
  weekFacts,
  weekOf,
  weekRuns,
  zone1Pace,
  type PlannedSession,
  type WeekFacts,
} from '../lib/plan'
import { buildSpeedProfile, estimatePaceZones } from '../lib/speed'
import { formatDayInput, parseDay, startOfWeek } from '../lib/period'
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
  const [shown, setShown] = useState(() => {
    const monday = parseDay(weekOf(new Date()))
    return { year: monday.getFullYear(), month: monday.getMonth() }
  })
  const [calendarOpen, setCalendarOpen] = useState(false)
  const [open, setOpen] = useState<Open | null>(null)
  const [detailId, setDetailId] = useState<string | null>(null)
  const [blocks, setBlocks] = useState(() => loadBlocks(profileId))
  const [typesFor, setTypesFor] = useState<string[] | null>(null)

  useEffect(() => {
    if (!calendarOpen) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setCalendarOpen(false)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [calendarOpen])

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

  // Block tags of the active plan. A week without an entry has no tag.
  const tags = tagsOf(blocks, info.id)
  const raceWeek = info.raceDate ? weekOf(parseDay(info.raceDate)) : null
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
  const goWeek = (next: string, slide: boolean | 'next' | 'prev' | null = true) => {
    const follow = slide !== false
    setSlide(slide === 'next' || slide === 'prev' ? slide : null)
    setWeek(next)
    if (!follow) return
    const monday = parseDay(next)
    setShown({ year: monday.getFullYear(), month: monday.getMonth() })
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
  const shiftMonth = (delta: number) => {
    const date = new Date(shown.year, shown.month + delta, 1)
    setShown({ year: date.getFullYear(), month: date.getMonth() })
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
  const facts = weekFacts(plan, week, kmh, activities)

  const pickWeek = (next: string) => {
    goWeek(next, false)
    setCalendarOpen(false)
  }

  return (
    <Frame>
      <div className={`${PAGE_INNER} flex flex-col gap-6`}>
        <Panes
          pane={pane}
          onPane={setPane}
          info={info}
          phase={tags[week] ? tagState.kinds.find((kind) => kind.id === tags[week]) ?? null : null}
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
          <div className="flex items-start gap-6 lg:gap-8">
            <aside className="sticky top-16 hidden w-[340px] shrink-0 lg:block">
              <div className="space-y-5 rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sky-sm">
                <MonthList year={shown.year} month={shown.month} week={week} plan={plan} tagging={tagState} onMonth={shiftMonth} onWeek={pickWeek} />
              </div>
            </aside>
            <div className="flex min-w-0 flex-1 flex-col gap-2.5">
            <PhoneWeekFacts week={week} km={dailyKm(activities, week)} facts={facts} />
            <section
              onTouchStart={onWeekTouchStart}
              onTouchEnd={onWeekTouchEnd}
              onTouchCancel={() => {
                weekTouch.current = null
              }}
              className="touch-pan-y rounded-3xl border border-slate-200/80 bg-white p-4 shadow-sky-sm sm:p-6"
            >
              <div key={week} className={`flex flex-col gap-5 sm:gap-6 ${slide ? `cal-slide-${slide}` : ''}`}>
              <WeekHeader week={week} km={dailyKm(activities, week)} facts={facts} onWeek={goWeek} onOpenCalendar={() => setCalendarOpen(true)} />
              <div className="hidden flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-1 sm:flex">
                <div>
                  <h2 className="font-display text-lg font-bold text-slate-900">{t('Week sessions')}</h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {facts.count === 0
                      ? free.length === 0
                        ? t('Nothing planned')
                        : plural(free.length, '{count} run this week', '{count} runs this week')
                      : t('{done} of {count} completed', { done: facts.done, count: facts.count })}
                  </p>
                </div>
                {facts.count > 0 ? (
                  <span className="rounded-full border border-emerald-200/70 bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-700">
                    {t('{percent}% complete', { percent: Math.round((facts.done / facts.count) * 100) })}
                  </span>
                ) : null}
              </div>
              <WeekKpis facts={facts} />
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
              >
                <li>
                  <button
                    type="button"
                    onClick={() => setOpen({ mode: 'edit', session: newSession(week, 'ef', info.id), isNew: true })}
                    className="flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-sky-200 bg-canvas/80 py-3.5 text-xs font-bold text-sky-700 transition-all hover:border-sky-400 hover:bg-sky-50"
                  >
                    <span className="text-base leading-none">+</span> {t('Add session')}
                  </button>
                </li>
              </WeekSessionList>
              <ul className="flex flex-col gap-3">
                {free.map((run) => (
                  <li key={run.id} className="flex flex-col gap-3 rounded-2xl border border-slate-200/80 bg-slate-50 p-3.5 sm:flex-row sm:items-center sm:justify-between">
                    <button type="button" onClick={() => setDetailId(run.id)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                      <span className="rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-[10px] font-extrabold uppercase text-slate-600">{dayName(run.date)}</span>
                      <span className="min-w-0">
                        <span className="block truncate text-xs font-bold text-slate-800">{t('Unlinked run: {name}', { name: run.name })}</span>
                        <span className="text-[11px] text-slate-500">
                          {formatDistance(run.distanceM)} · {formatDuration(run.movingSec)}
                        </span>
                      </span>
                    </button>
                    <button
                      type="button"
                      title={t('Log this run as a completed EF session')}
                      aria-label={t('Log {name} as an EF session', { name: run.name })}
                      onClick={() => logAsEf(run)}
                      className="self-start rounded-full bg-sky-100 px-3.5 py-1.5 text-xs font-bold text-sky-800 transition-all hover:bg-sky-200 sm:self-auto"
                    >
                      {t('Link as EF')}
                    </button>
                  </li>
                ))}
              </ul>
              </div>
            </section>
            </div>
          </div>
        )}
      </div>
      {calendarOpen && pane === 'week' ? (
        <div className="fixed inset-0 z-40 flex items-end justify-center bg-slate-900/40 p-4 sm:items-center lg:hidden" onClick={() => setCalendarOpen(false)}>
          <div role="dialog" aria-label={t('Calendar')} className="max-h-[80vh] w-full max-w-sm overflow-y-auto rounded-[22px] border border-slate-200 bg-white p-4" onClick={(event) => event.stopPropagation()}>
            <MonthList year={shown.year} month={shown.month} week={week} plan={plan} tagging={tagState} onMonth={shiftMonth} onWeek={pickWeek} />
          </div>
        </div>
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

function Panes({
  pane,
  onPane,
  info,
  phase,
  picker,
}: {
  pane: Pane
  onPane: (pane: Pane) => void
  info: PlanInfo
  phase: BlockKind | null
  picker: ReactNode
}) {
  const t = useT()
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
        <PlanHeading info={info} />
        <div className="shrink-0 self-start sm:self-center">{picker}</div>
      </div>
      <div className={`${PAGE_TOOLS} !mb-0`}>
        <SkyPillSubtabs
          label={t('Planner')}
          value={pane}
          onChange={onPane}
          options={[
            { id: 'week', label: t('Plan') },
            { id: 'stats', label: t('Stats') },
          ]}
        />
        {phase ? (
          <span className="hidden items-center gap-1.5 text-[11px] font-semibold text-slate-500 sm:inline-flex">
            <span className="h-2 w-2 rounded-full bg-sky-500" aria-hidden />
            {t('Block · {name}', { name: kindLabel(phase) })}
          </span>
        ) : null}
      </div>
    </div>
  )
}

/** Active plan hero — shared above Plan/Stats subtabs. */
function PlanHeading({ info }: { info: PlanInfo }) {
  const t = useT()
  const race = raceText(info.raceDate)
  const meta = [
    info.raceDate ? (
      <span key="race" className="font-semibold text-sky-700">
        {t('Run {date}', { date: fmtDate(parseDay(info.raceDate), { day: 'numeric', month: 'short', year: 'numeric' }) })}
      </span>
    ) : null,
    info.goal ? <span key="goal">{t('Goal: {goal}', { goal: info.goal })}</span> : null,
    info.objective ? <span key="note">{info.objective}</span> : null,
  ].filter(Boolean)
  return (
    <header className="min-w-0">
      <div className="flex flex-wrap items-center gap-2.5">
        <h1 className="font-display text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">{info.name}</h1>
        {race ? (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200/90 bg-amber-100 px-3 py-1 text-xs font-bold text-amber-900">
            <SunIcon />
            {race}
          </span>
        ) : null}
      </div>
      {meta.length > 0 ? (
        <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 sm:text-sm">
          {meta.map((part, index) => (
            <span key={index} className="inline-flex items-center gap-2">
              {index > 0 ? <span className="text-slate-300">•</span> : null}
              {part}
            </span>
          ))}
        </p>
      ) : null}
    </header>
  )
}

function WeekHeader({
  week,
  km,
  facts,
  onWeek,
  onOpenCalendar,
}: {
  week: string
  km: number[]
  facts: WeekFacts
  onWeek: (week: string, slide?: boolean | 'next' | 'prev' | null) => void
  onOpenCalendar: () => void
}) {
  const t = useT()
  const current = weekOf(new Date())
  const monday = parseDay(week)
  const sunday = parseDay(shiftWeek(week, 1))
  sunday.setDate(sunday.getDate() - 1)
  const todayIndex = week === current ? (new Date().getDay() + 6) % 7 : -1
  const pct = facts.delta == null ? null : Math.round(facts.delta * 100)
  return (
    <div>
      <div className="flex items-center justify-between gap-2 sm:hidden">
        <div className="flex min-w-0 items-center">
          <h2 className="whitespace-nowrap font-display text-lg font-extrabold leading-none tracking-tight text-slate-900">{rangeLabel(monday, sunday)}</h2>
          <CalendarButton onClick={onOpenCalendar} bare />
        </div>
        <WeekSwitcher week={week} onWeek={onWeek} compact />
      </div>
      <div className="hidden sm:flex sm:flex-row sm:items-center sm:justify-between sm:gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-lg bg-sky-50 px-2.5 py-0.5 font-mono text-xs font-bold text-sky-600">
              {monday.getFullYear()} · {t('W{n}', { n: isoWeekNumber(monday) })}
            </span>
            {pct != null && pct !== 0 ? (
              <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${pct > 0 ? 'bg-emerald-50 text-emerald-600' : 'bg-rose-50 text-rose-600'}`}>
                {`${pct > 0 ? '+' : ''}${pct}%`} {facts.deltaOf === 'time' ? t('Time vs last wk') : t('Vs last week')}
              </span>
            ) : null}
          </div>
          <h2 className="mt-1 font-display text-3xl font-extrabold tracking-tight text-slate-900">{rangeLabel(monday, sunday)}</h2>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <WeekBars km={km} todayIndex={todayIndex} />
          <CalendarButton onClick={onOpenCalendar} />
          <WeekSwitcher week={week} onWeek={onWeek} />
        </div>
      </div>
    </div>
  )
}

function WeekSwitcher({ week, onWeek, compact = false }: { week: string; onWeek: (week: string, slide?: 'next' | 'prev' | null) => void; compact?: boolean }) {
  const t = useT()
  const current = weekOf(new Date())
  const side = compact ? 'h-8 w-8' : 'h-9 w-9 sm:h-11 sm:w-11'
  const mid = compact ? 'h-8 px-2 text-xs' : 'h-9 px-2.5 text-sm sm:h-11 sm:px-5'
  return (
    <div role="group" aria-label={t('Change week')} className="flex shrink-0 items-center rounded-full border border-slate-200 bg-slate-50 p-0.5">
      <button type="button" className={`cal-btn grid place-items-center rounded-full p-0 text-slate-700 ${side}`} onClick={() => onWeek(shiftWeek(week, -1), 'prev')} aria-label={t('Previous week')}>
        <Chevron left />
      </button>
      <button type="button" className={`cal-btn rounded-full font-semibold text-slate-700 ${mid}`} onClick={() => onWeek(current, null)}>
        {t('Today')}
      </button>
      <button type="button" className={`cal-btn grid place-items-center rounded-full p-0 text-slate-700 ${side}`} onClick={() => onWeek(shiftWeek(week, 1), 'next')} aria-label={t('Next week')}>
        <Chevron />
      </button>
    </div>
  )
}

function CalendarButton({ onClick, bare = false }: { onClick: () => void; bare?: boolean }) {
  const t = useT()
  return (
    <button
      type="button"
      aria-label={t('Open calendar')}
      onClick={onClick}
      className={
        bare
          ? 'grid h-8 w-8 shrink-0 place-items-center rounded-lg text-slate-400 hover:text-sky-600 lg:hidden'
          : 'grid h-9 w-9 place-items-center rounded-xl border border-slate-200/70 bg-slate-50 text-slate-600 hover:bg-sky-50 hover:text-sky-600 lg:hidden'
      }
    >
      <CalendarIcon />
    </button>
  )
}

/** Phone-only week figures, sitting above the session card. */
function PhoneWeekFacts({ week, km, facts }: { week: string; km: number[]; facts: WeekFacts }) {
  const t = useT()
  const monday = parseDay(week)
  const todayIndex = week === weekOf(new Date()) ? (new Date().getDay() + 6) % 7 : -1
  const pct = facts.delta == null ? null : Math.round(facts.delta * 100)
  const distance = facts.meters == null ? null : `${facts.estimated ? '≈ ' : ''}${formatDistance(facts.meters)}`
  const time = facts.seconds == null ? null : formatDuration(facts.seconds)
  const parts: { key: string; text: string; className: string }[] = []
  if (facts.count > 0) parts.push({ key: 'done', text: `${facts.done}/${facts.count}`, className: 'font-bold text-slate-900' })
  if (distance) parts.push({ key: 'km', text: distance, className: 'text-slate-600' })
  if (time) parts.push({ key: 'time', text: time, className: 'text-slate-600' })
  if (pct != null && pct !== 0) parts.push({ key: 'pct', text: `${pct > 0 ? '+' : ''}${pct}%`, className: pct > 0 ? 'font-bold text-emerald-600' : 'font-bold text-rose-600' })
  parts.push({ key: 'week', text: t('W{n}', { n: isoWeekNumber(monday) }), className: 'font-mono font-bold text-sky-600' })
  return (
    <div className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white px-3.5 py-2 shadow-sky-sm sm:hidden">
      <p className="min-w-0 flex-1 truncate text-[11px] font-medium">
        {parts.map((part, index) => (
          <span key={part.key}>
            {index > 0 ? <span className="text-slate-300"> · </span> : null}
            <span className={part.className}>{part.text}</span>
          </span>
        ))}
      </p>
      <WeekBars km={km} todayIndex={todayIndex} compact />
    </div>
  )
}

function WeekBars({ km, todayIndex, compact = false }: { km: number[]; todayIndex: number; compact?: boolean }) {
  const t = useT()
  const max = Math.max(...km, 1)
  const total = km.reduce((sum, value) => sum + value, 0)
  const cap = compact ? 16 : 32
  const floor = compact ? 3 : 6
  return (
    <div className={compact ? 'flex items-end gap-1' : 'flex items-end gap-1.5 rounded-2xl border border-sky-100 bg-canvas px-3.5 py-2.5'}>
      <span className="sr-only">{t('{km} km run this week', { km: num(total, 1) })}</span>
      {km.map((value, index) => (
        <div key={index} className="flex flex-col items-center gap-0.5" aria-hidden>
          <span
            className={`${compact ? 'w-1.5' : 'w-2'} rounded-full`}
            style={{
              height: value > 0 ? `${Math.max(floor, (value / max) * cap)}px` : `${floor}px`,
              background: value > 0 ? (index === todayIndex ? '#0EA5E9' : '#38BDF8') : '#E2E8F0',
            }}
          />
          <span className={`font-bold ${compact ? 'text-[8px]' : 'text-[9px]'} ${index === todayIndex ? 'text-slate-700' : 'text-slate-400'}`}>{dayLetter(index)}</span>
        </div>
      ))}
    </div>
  )
}

function WeekKpis({ facts }: { facts: WeekFacts }) {
  const t = useT()
  return (
    <dl className="hidden flex-wrap items-baseline gap-x-5 gap-y-2 border-t border-slate-100 pt-1 sm:flex">
      <Kpi label={t('Distance')} value={facts.meters == null ? '—' : `${facts.estimated ? '≈ ' : ''}${formatDistance(facts.meters)}`} />
      <Kpi label={t('Time')} value={facts.seconds == null ? '—' : formatDuration(facts.seconds)} />
      <Kpi label={t('Elevation')} value={`${num(Math.round(facts.elevationM))}\u00a0m`} />
      <Kpi label={t('Hard')} value={String(facts.hard)} />
    </dl>
  )
}

function Kpi({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col">
      <dt className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">{label}</dt>
      <dd className="font-display text-base font-extrabold tabular-nums text-slate-900">{value}</dd>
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
  children,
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
  children: ReactNode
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
      className={`flex flex-col gap-3 ${drag ? 'touch-none' : 'touch-pan-y'}`}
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
      {children}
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
                <span className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold tracking-wide ${cancelled ? 'line-through' : ''} ${zone.badge}`}>
                  {strength ? (
                    <span className="inline-flex items-center gap-1">
                      <SportIcon sport="strength" className="h-3 w-3" />
                      {t('Strength')}
                    </span>
                  ) : (
                    tagLabel(session.tag)
                  )}
                </span>
                <span className={`text-sm font-extrabold transition-colors ${done ? 'text-slate-600 line-through decoration-emerald-400/80' : 'text-slate-900'}`}>
                  {strength
                    ? plural((session.strength ?? []).length, '{count} exercise', '{count} exercises', { count: (session.strength ?? []).length })
                    : totals.time}
                </span>
                {strength && load ? <span className="text-xs font-medium text-slate-400">{t('{volume} kg', { volume: num(load.volumeKg, 1) })}</span> : null}
                {!strength && totals.distance && totals.distance !== '—' ? <span className="text-xs font-medium text-slate-400">{totals.distance}</span> : null}
                {done ? <span className="text-[11px] font-semibold text-emerald-700">✓ {t('Completed')}</span> : null}
              </span>
              {summary ? <span className="mt-1 block truncate font-mono text-[11px] text-slate-600">{summary}</span> : null}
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

function MonthList({
  year,
  month,
  week,
  plan,
  tagging,
  onMonth,
  onWeek,
}: {
  year: number
  month: number
  week: string
  plan: PlannedSession[]
  tagging: Tagging
  onMonth: (delta: number) => void
  onWeek: (week: string) => void
}) {
  const next = addMonth(year, month, 1)
  const rootRef = useRef<HTMLDivElement>(null)
  const stretchRef = useRef<Stretch | null>(null)
  const [stretch, setStretch] = useState<Stretch | null>(null)

  // While a block is stretched, the list shows the result before it is saved.
  const tags = useMemo(() => {
    if (!stretch) return tagging.tags
    const shown = { ...tagging.tags }
    for (const item of stretch.run) delete shown[item]
    for (const item of stretch.weeks) shown[item] = stretch.kind
    return shown
  }, [stretch, tagging.tags])

  // The week nearest to a height on the screen. The pointer is on the rail, not on a row, while stretching.
  const weekAt = (y: number): string | null => {
    let best: string | null = null
    let bestDistance = Infinity
    rootRef.current?.querySelectorAll<HTMLElement>('[data-week]').forEach((row) => {
      const box = row.getBoundingClientRect()
      const distance = y < box.top ? box.top - y : y > box.bottom ? y - box.bottom : 0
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
    const found = weekAt(event.clientY)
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

  const shared = { week, plan, tagging, tags, stretch, onBegin: begin, onWeek }
  const t = useT()
  return (
    <div
      ref={rootRef}
      className={`flex flex-col gap-5 ${stretch ? 'cursor-ns-resize select-none' : ''}`}
      onPointerMove={stretch ? move : undefined}
      onPointerUp={stretch ? (event) => finish(event, true) : undefined}
      onPointerCancel={stretch ? (event) => finish(event, false) : undefined}
    >
      <div className="flex items-center justify-between gap-2">
        <div>
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">{t('Block calendar')}</span>
          <h3 className="font-display text-base font-bold text-slate-900">
            {monthName(month, 'long')} — {monthName(next.month, 'long')}
          </h3>
        </div>
        <div className="flex items-center gap-1">
          <button type="button" aria-label={t('Previous month')} onClick={() => onMonth(-1)} className="grid h-8 w-8 place-items-center rounded-xl border border-slate-200/70 bg-slate-50 text-slate-600 transition-all hover:bg-sky-50 hover:text-sky-600">
            <Chevron left />
          </button>
          <button type="button" aria-label={t('Next month')} onClick={() => onMonth(1)} className="grid h-8 w-8 place-items-center rounded-xl border border-slate-200/70 bg-slate-50 text-slate-600 transition-all hover:bg-sky-50 hover:text-sky-600">
            <Chevron />
          </button>
        </div>
      </div>
      <MonthPlan year={year} month={month} {...shared} />
      <MonthPlan year={next.year} month={next.month} {...shared} />
    </div>
  )
}

function MonthPlan({
  year,
  month,
  week,
  plan,
  tagging,
  tags,
  stretch,
  onBegin,
  onWeek,
}: {
  year: number
  month: number
  week: string
  plan: PlannedSession[]
  tagging: Tagging
  tags: Record<string, string>
  stretch: Stretch | null
  onBegin: (kind: string, edge: 'start' | 'end', run: string[], event: ReactPointerEvent) => void
  onWeek: (week: string) => void
}) {
  const t = useT()
  const title = monthName(month, 'long')
  const rows = weeksInMonth(year, month).map((monday) => ({
    monday,
    kind: tags[monday] ?? null,
    sessions: plan.filter((session) => session.week === monday && session.status !== 'cancelled'),
  }))
  // Consecutive weeks with the same block type share one rail.
  const groups: { kind: string | null; rows: typeof rows }[] = []
  for (const row of rows) {
    const last = groups[groups.length - 1]
    if (last && row.kind !== null && last.kind === row.kind) last.rows.push(row)
    else groups.push({ kind: row.kind, rows: [row] })
  }
  const kindById = new Map(tagging.kinds.map((kind) => [kind.id, kind]))
  return (
    <section>
      <h2 className="text-[11px] font-medium uppercase tracking-[0.16em] text-slate-400">{title}</h2>
      <div className="mt-3 flex flex-col gap-2">
        {groups.map((group) => {
          const kind = group.kind ? (kindById.get(group.kind) ?? null) : null
          const first = group.rows[0].monday
          const last = group.rows[group.rows.length - 1].monday
          const run = kind ? runOf(tags, first) : []
          return (
            <div key={first} className="group/week flex items-stretch gap-2">
              {kind ? (
                <BlockRail
                  kind={kind}
                  active={stretch !== null && stretch.kind === kind.id && stretch.weeks.includes(first)}
                  // A block that goes on in the other month has no grip on that side.
                  canStart={run[0] === first}
                  canEnd={run[run.length - 1] === last}
                  weeks={run.length}
                  onOpen={() => tagging.onTag(run)}
                  onDelete={() => tagging.onClear(run)}
                  onBegin={(edge, event) => onBegin(kind.id, edge, run, event)}
                />
              ) : (
                <span className="grid w-5 shrink-0 place-items-center">
                  <button
                    type="button"
                    aria-label={t('Add a block type to {week}', { week: weekRange(first) })}
                    title={t('Add a block type')}
                    onClick={() => tagging.onTag([first])}
                    className="grid h-5 w-5 place-items-center rounded-md text-slate-400 opacity-0 transition-opacity hover:bg-sky-50 hover:text-slate-900 focus-visible:opacity-100 group-hover/week:opacity-100 [@media(hover:none)]:opacity-40"
                  >
                    <TagIcon />
                  </button>
                </span>
              )}
              <ul className="flex min-w-0 flex-1 flex-col gap-2">
                {group.rows.map((row) => {
                  const on = row.monday === week
                  const done = row.sessions.filter((session) => session.status === 'done').length
                  return (
                    <li key={row.monday} data-week={row.monday}>
                      <button type="button" onClick={() => onWeek(row.monday)} className="flex w-full items-center gap-3 text-left">
                        <span className={`w-24 shrink-0 whitespace-nowrap text-xs leading-tight tabular-nums ${on ? 'font-extrabold text-sky-950' : 'font-semibold text-slate-700'}`}>
                          {weekRange(row.monday)}
                          {on && row.sessions.length > 0 ? (
                            <span className="mt-0.5 block text-[10px] font-semibold text-sky-600">{t('Active week · {done}/{count}', { done, count: row.sessions.length })}</span>
                          ) : null}
                        </span>
                        <span className={`flex min-h-10 flex-1 flex-wrap items-center gap-1.5 rounded-2xl border px-2.5 py-1.5 transition-all ${on ? 'border-2 border-sky-400 bg-sky-50/90 shadow-sky-sm' : 'border-slate-200/70 bg-slate-50/80 hover:bg-sky-50/70'}`}>
                          {row.sessions.map((session) =>
                            session.sport === 'strength' ? (
                              <span
                                key={session.id}
                                title={t('Strength')}
                                className={`inline-flex items-center rounded-full px-2 py-0.5 ${STRENGTH_CARD.badge}`}
                              >
                                <SportIcon sport="strength" className="h-3 w-3" />
                              </span>
                            ) : (
                              <span key={session.id} className="rounded-full px-2 py-0.5 text-[10px] font-bold" style={{ background: TAG_PALETTE[session.tag].badge, color: TAG_PALETTE[session.tag].text }}>
                                {tagLabel(session.tag)}
                              </span>
                            ),
                          )}
                          {row.monday === tagging.raceWeek ? <span className="ml-auto rounded-full border border-sky-200 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-sky-700">{t('Run day')}</span> : null}
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            </div>
          )
        })}
      </div>
    </section>
  )
}

/**
 * Rail of a block: the type name and a line, both in the type's color.
 * Hovering tints it and shows a grip at each end: drag a grip to stretch the block over more weeks, or to shrink it.
 * Clicking it opens the block type window for the whole block. Right-click (or a long press) offers to delete the tag of the whole block.
 */
function BlockRail({
  kind,
  active,
  canStart,
  canEnd,
  weeks,
  onOpen,
  onDelete,
  onBegin,
}: {
  kind: BlockKind
  active: boolean
  canStart: boolean
  canEnd: boolean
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
      className={`absolute -inset-x-1 z-10 flex h-4 cursor-ns-resize items-center justify-center transition-opacity ${edge === 'start' ? '-top-2' : '-bottom-2'} ${active ? 'opacity-100' : 'opacity-0 group-hover/rail:opacity-100 [@media(hover:none)]:opacity-70'}`}
    >
      <span className="h-1 w-3.5 rounded-full" style={{ background: kind.color }} />
    </span>
  )
  return (
    // Everything inside is absolute: the rail is exactly as tall as the weeks it covers, whatever the label length.
    <div className="group/rail relative w-5 shrink-0">
      <button
        type="button"
        aria-label={t('{name} block: change its type', { name })}
        title={t('{name} · click to change, right-click to delete, drag an end to stretch', { name })}
        onClick={onOpen}
        onContextMenu={(event) => {
          event.preventDefault()
          setMenu(menuPoint(event, event.currentTarget))
        }}
        className="absolute inset-0 overflow-hidden rounded-md outline-none focus-visible:ring-1 focus-visible:ring-sky-400/40"
      >
        <span aria-hidden="true" className={`absolute inset-0 rounded-md transition-opacity ${active ? 'opacity-100' : 'opacity-0 group-hover/rail:opacity-100'}`} style={{ background: `${kind.color}22` }} />
        <span aria-hidden="true" className="absolute inset-y-0 right-0.5 w-0.5 rounded-full" style={{ background: kind.color }} />
        <span className="absolute inset-y-0 left-0 right-1.5 flex items-center justify-center overflow-hidden py-1">
          <span className="max-h-full rotate-180 overflow-hidden text-ellipsis whitespace-nowrap text-[9px] font-bold uppercase tracking-[0.08em] [writing-mode:vertical-rl]" style={{ color: kind.color }}>
            {name}
          </span>
        </span>
      </button>
      {canStart ? grip('start') : null}
      {canEnd ? grip('end') : null}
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

function TagIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2.5 8.2V3.4a.9.9 0 0 1 .9-.9h4.8l5.3 5.3a.9.9 0 0 1 0 1.3l-4.5 4.5a.9.9 0 0 1-1.3 0L2.5 8.2Z" />
      <circle cx="5.7" cy="5.7" r="0.9" />
    </svg>
  )
}

function addMonth(year: number, month: number, delta: number): { year: number; month: number } {
  const date = new Date(year, month + delta, 1)
  return { year: date.getFullYear(), month: date.getMonth() }
}

function weeksInMonth(year: number, month: number): string[] {
  const start = startOfWeek(new Date(year, month, 1))
  const end = startOfWeek(new Date(year, month + 1, 0))
  const weeks: string[] = []
  for (const cursor = new Date(start); cursor.getTime() <= end.getTime(); cursor.setDate(cursor.getDate() + 7)) {
    if (cursor.getFullYear() === year && cursor.getMonth() === month) weeks.push(formatDayInput(cursor))
  }
  return weeks
}

function weekRange(week: string): string {
  const monday = parseDay(week)
  const sunday = new Date(monday)
  sunday.setDate(monday.getDate() + 6)
  return rangeLabel(monday, sunday)
}

function CalendarIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
      <rect x="2.5" y="3.5" width="13" height="12" rx="2" />
      <path d="M2.5 7.5h13M6 2.5v2M12 2.5v2" />
    </svg>
  )
}

function SunIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="text-amber-600">
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
    </svg>
  )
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
