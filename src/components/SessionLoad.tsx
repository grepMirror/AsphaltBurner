import { useId, useMemo, useState, type ReactNode } from 'react'
import { Line } from 'recharts'
import { BaseChart } from './BaseChart'
import { InfoChips, type InfoChip } from './InfoChips'
import { LoadWindow } from './LoadWindow'
import { Modal } from './Modal'
import { SessionBrief, StepList, STRENGTH_TONE, TAG_PALETTE, WorkoutStrip, runLine } from './PlanSession'
import { SportIcon } from './SportIcon'
import { BTN_PRIMARY } from './ui'
import { rangeLabel } from '../lib/calendar'
import { formatDistance, formatDuration } from '../lib/format'
import { fmtDate, num, plural, useT } from '../lib/i18n'
import { ZONE_BANDS } from '../lib/load'
import { parseDay } from '../lib/period'
import { cloneBlocks, isSimple, lastWeekMean, shiftWeek, tagLabel, totalsText, weekOf, weekRuns, type Block, type PlannedSession } from '../lib/plan'
import { SAFE_CHANGE, addSession, loadChange, loadKm, loadSec, weekLoads, type HrZones, type WeekLoad } from '../lib/weekLoad'
import type { Activity } from '../types'

const BANDS = ZONE_BANDS['3']
/** Runs without heart rate have no zone. */
const PLAIN = '#94A3B8'
const PLANNED_OPACITY = 0.4

type Row = WeekLoad & { label: string; km: number; bandLow: number | null; bandHigh: number | null }

const km = (value: number): string => formatDistance(value * 1000)

/**
 * The load around a session, at the foot of its card. Closed, it is one row: the km of the week with this session counted live,
 * and the change from last week. Opened, it adds the chart and the sessions of this week and of last week.
 */
export function SessionLoad({
  draft,
  plan,
  kmh,
  activities,
  zones,
  onReuse,
}: {
  draft: PlannedSession
  plan: PlannedSession[]
  kmh: number | null
  activities: ReadonlyMap<string, Activity>
  zones: HrZones
  onReuse: (blocks: Block[]) => void
}) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const [reuseOpen, setReuseOpen] = useState(false)
  const detailsId = useId()
  const currentWeek = weekOf(new Date())
  const previous = shiftWeek(draft.week, -1)
  const { maxHr, restHr, method, split } = zones
  // Reading the heart rate of six weeks of runs is the slow part, so an edit of the session does not redo it.
  const base = useMemo(
    () => weekLoads({ plan, activities: [...activities.values()], week: draft.week, currentWeek, kmh, zones: { maxHr, restHr, method, split }, skipId: draft.id }),
    [plan, activities, draft.week, draft.id, currentWeek, kmh, maxHr, restHr, method, split],
  )
  // The session being edited always counts, also when it is added to a week already gone.
  const weeks = base.map((row, index) => (index === base.length - 1 ? addSession(row, draft, activities, kmh, draft.week) : row))
  const rows: Row[] = weeks.map((row, index) => {
    const before = index > 0 ? loadKm(weeks[index - 1]) : 0
    return {
      ...row,
      label: fmtDate(parseDay(row.week), { day: 'numeric', month: 'short' }),
      km: loadKm(row),
      bandLow: before > 0 ? before * (1 - SAFE_CHANGE) : null,
      bandHigh: before > 0 ? before * (1 + SAFE_CHANGE) : null,
    }
  })
  const now = rows[rows.length - 1]
  const last = rows[rows.length - 2]
  const change = loadChange(now, last)
  const plain = rows.some((row) => row.done.plain > 0)

  const linked = new Set(plan.map((session) => session.activityId).filter((id): id is string => id !== null))
  const chipsOf = (week: string): InfoChip[] => [
    ...plan
      .filter((session) => session.week === week && session.status !== 'cancelled' && session.id !== draft.id)
      .map((session) => {
        const strength = session.sport === 'strength'
        const run = session.status === 'done' && session.activityId ? (activities.get(session.activityId) ?? null) : null
        return {
          id: session.id,
          label: strength ? t('Strength') : tagLabel(session.tag),
          icon: strength ? <SportIcon sport="strength" className="h-3.5 w-3.5" /> : undefined,
          color: strength ? STRENGTH_TONE.text : TAG_PALETTE[session.tag].text,
          done: session.status === 'done',
          body: <SessionBrief session={session} run={run} kmh={kmh} />,
        }
      }),
    ...weekRuns([...activities.values()], week)
      .filter((run) => !linked.has(run.id))
      .map((run) => ({
        id: run.id,
        label: t('Run'),
        color: '#64748B',
        done: true,
        body: (
          <div className="flex flex-col gap-1.5">
            <p className="flex items-baseline justify-between gap-2">
              <span className="truncate text-sm font-semibold text-slate-900">{run.name}</span>
              <span className="shrink-0 text-[10px] font-medium uppercase tracking-[0.12em] text-slate-400">{t('Not planned')}</span>
            </p>
            <p className="tabular-nums text-slate-900">{runLine(run)}</p>
          </div>
        ),
      })),
  ]

  // VMA and threshold are close enough to start one from the other.
  const quality = draft.tag === 'vma' || draft.tag === 'threshold'
  const templates = plan
    .filter((session) => session.sport === 'run' && session.week === previous && session.status !== 'cancelled' && session.id !== draft.id && (quality ? session.tag === 'vma' || session.tag === 'threshold' : session.tag === draft.tag))
    .slice(0, 8)
  const reuseTitle = quality ? t('VMA & Threshold last week') : t('{type} last week', { type: tagLabel(draft.tag) })

  const mean = isSimple(draft.tag)
    ? lastWeekMean(plan, draft.week, draft.tag, kmh, draft.id, (id) => {
        const run = activities.get(id)
        return run ? { seconds: run.movingSec, meters: run.distanceM } : null
      })
    : null
  const meanText = mean
    ? [
        `${tagLabel(draft.tag)} ${t('avg {value}', { value: mean.seconds != null ? formatDuration(mean.seconds) : '—' })}`,
        mean.meters != null ? `${mean.done === mean.count ? '' : '≈ '}${formatDistance(mean.meters)}` : null,
        plural(mean.count, '{count} session', '{count} sessions'),
      ]
        .filter(Boolean)
        .join(' · ')
    : null

  return (
    <div className="-mx-4 -mb-4 mt-5 border-t border-slate-100 sm:-mx-5 sm:-mb-5">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={detailsId}
        onClick={() => setOpen((current) => !current)}
        className="flex w-full items-center gap-3 rounded-b-[18px] px-4 py-3 text-left transition-colors duration-[180ms] hover:bg-sky-50 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-sky-500/40 sm:px-5"
      >
        <MiniBars values={rows.map((row) => row.km)} />
        <span className="min-w-0 flex-1 text-sm text-slate-600">
          {t('Week load')}{' '}
          <span className="whitespace-nowrap font-semibold tabular-nums text-slate-900">
            {now.plannedSec > 0 || now.unknown ? '≈ ' : ''}
            {km(now.km)}
          </span>
        </span>
        {change === null ? null : <LoadChange value={change} />}
        <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={`shrink-0 text-slate-400 transition-transform motion-reduce:transition-none ${open ? 'rotate-180' : ''}`}>
          <path d="M4.5 7.5 10 13l5.5-5.5" />
        </svg>
      </button>

      <div id={detailsId} hidden={!open} className="px-4 pb-4 sm:px-5 sm:pb-5">
        {open ? (
          <>
            {now.unknown ? <p className="mb-2 text-xs text-slate-500">{t('Some sessions have no pace yet, so the load reads short. Import runs with heart rate.')}</p> : null}
            <div className="grid gap-x-6 gap-y-3 sm:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
              <div className="min-w-0">
      <BaseChart
        label={t('Load')}
        fullscreen={false}
        rows={rows}
        xKey="label"
        current={now.label}
        summary={rows.map((row) => `${row.label} ${km(row.km)}`).join(', ')}
        className="h-40"
        yWidth={30}
        xInterval={0}
        bars={[
          ...BANDS.map((band) => ({ key: `done.${band.key}`, color: band.color, stackId: 'load', maxBarSize: 34 })),
          { key: 'done.plain', color: PLAIN, stackId: 'load', maxBarSize: 34 },
          ...BANDS.map((band) => ({ key: `planned.${band.key}`, color: band.color, stackId: 'load', maxBarSize: 34, opacity: PLANNED_OPACITY })),
        ]}
        tooltip={(row) => <LoadTip row={row} />}
      >
        {/* Keeps the ±20% range inside the axis. */}
        <Line dataKey="bandHigh" stroke="none" dot={false} activeDot={false} legendType="none" tooltipType="none" isAnimationActive={false} />
        <LoadWindow rows={rows} />
      </BaseChart>
      <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-500">
        {BANDS.map((band) => (
          <Legend key={band.key} color={band.color}>
            {band.label}
          </Legend>
        ))}
        {plain ? <Legend color={PLAIN}>{t('No heart rate')}</Legend> : null}
        <Legend color={BANDS[0].color} opacity={PLANNED_OPACITY}>
          {t('Planned')}
        </Legend>
        <Legend color="#E0F2FE">{t('±20% of previous week')}</Legend>
      </ul>
              </div>
              <div className="min-w-0 divide-y divide-slate-100 max-sm:border-t max-sm:border-slate-100">
        <WeekLine title={t('This week')} row={now} chips={chipsOf(draft.week)} none={t('No other session')} />
        <WeekLine
          title={t('Last week')}
          row={last}
          chips={chipsOf(previous)}
          note={meanText}
          none={t('Nothing planned')}
          action={
            templates.length > 0 ? (
              <button type="button" onClick={() => setReuseOpen(true)} className="mt-2.5 text-xs font-semibold text-sky-700 hover:text-sky-900">
                {t('Reuse a session')}
              </button>
            ) : null
          }
        />
              </div>
            </div>
          </>
        ) : null}
      </div>

      {reuseOpen ? (
        <Modal wide title={reuseTitle} onClose={() => setReuseOpen(false)}>
          <div className="flex flex-col gap-3 pb-2">
            {templates.map((session) => {
              const totals = totalsText(session.blocks, session.tag, kmh)
              return (
                <div key={session.id} className="rounded-2xl border border-slate-200 bg-breeze p-4">
                  <p className="flex items-baseline justify-between gap-2">
                    <span className="text-sm font-semibold" style={{ color: TAG_PALETTE[session.tag].text }}>
                      {tagLabel(session.tag)}
                    </span>
                    <span className="text-xs tabular-nums text-slate-500">
                      {totals.time} · {totals.distance}
                    </span>
                  </p>
                  <WorkoutStrip blocks={session.blocks} tag={session.tag} kmh={kmh} className="mt-3" />
                  <ol className="mt-4 flex flex-col gap-2">
                    {session.blocks.map((block, index) => (
                      <li key={index} className="flex items-start gap-3 text-sm">
                        <span className="w-9 shrink-0 pt-0.5 text-right text-xs tabular-nums text-slate-400">{block.repeat > 1 ? `${block.repeat}×` : ''}</span>
                        <StepList block={block} tag={session.tag} kmh={kmh} />
                      </li>
                    ))}
                  </ol>
                  <button
                    type="button"
                    onClick={() => {
                      onReuse(cloneBlocks(session.blocks))
                      setReuseOpen(false)
                    }}
                    className={`${BTN_PRIMARY} mt-4`}
                  >
                    {t('Use')}
                  </button>
                </div>
              )
            })}
          </div>
        </Modal>
      ) : null}
    </div>
  )
}

/** The six weeks as a sketch. The last bar, the week of the session, stands out. */
function MiniBars({ values }: { values: number[] }) {
  const top = Math.max(...values, 1)
  return (
    <span aria-hidden="true" className="flex h-6 shrink-0 items-end gap-[3px]">
      {values.map((value, index) => (
        <span key={index} className={`w-1 rounded-sm ${index === values.length - 1 ? 'bg-sky-500' : 'bg-sky-200'}`} style={{ height: `${Math.max(8, (value / top) * 100)}%` }} />
      ))}
    </span>
  )
}

/** Change against last week. Amber once it goes over the ±20% range. */
export function LoadChange({ value }: { value: number }) {
  const t = useT()
  // The color follows the percent on screen, so +20% never reads as over the limit.
  const percent = Math.round(value * 100)
  const limit = SAFE_CHANGE * 100
  const change = `${percent > 0 ? '+' : ''}${num(percent)}`
  const tone = percent > limit ? 'border-amber-200 bg-amber-50 text-amber-800' : percent < -limit ? 'border-slate-200 bg-slate-50 text-slate-600' : 'border-emerald-200 bg-emerald-50 text-emerald-700'
  return (
    <span className={`shrink-0 rounded-full border px-2.5 py-1 text-xs font-semibold tabular-nums ${tone}`}>
      <span className="sm:hidden">{t('{change}%', { change })}</span>
      <span className="hidden sm:inline">{t('{change}% vs last week', { change })}</span>
    </span>
  )
}

function WeekLine({ title, row, chips, none, note, action }: { title: string; row: Row; chips: InfoChip[]; none: string; note?: string | null; action?: ReactNode }) {
  return (
    <div className="py-3 last:pb-0 sm:first:pt-1">
      <p className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="text-sm font-semibold text-slate-900">{title}</span>
        <span className="text-xs font-medium tabular-nums text-slate-600">
          {row.km > 0 || loadSec(row) > 0 ? `${km(row.km)} · ${formatDuration(loadSec(row))}` : '—'}
        </span>
      </p>
      <div className="mt-2">{chips.length > 0 ? <InfoChips chips={chips} /> : <p className="text-xs text-slate-400">{none}</p>}</div>
      {note ? <p className="mt-2 text-xs tabular-nums text-slate-500">{note}</p> : null}
      {action}
    </div>
  )
}

function Legend({ color, opacity = 1, children }: { color: string; opacity?: number; children: ReactNode }) {
  return (
    <li className="flex items-center gap-1.5">
      <span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: color, opacity }} />
      {children}
    </li>
  )
}

function LoadTip({ row }: { row: Row }) {
  const t = useT()
  const monday = parseDay(row.week)
  const sunday = new Date(monday)
  sunday.setDate(monday.getDate() + 6)
  const planned = row.planned.easy + row.planned.medium + row.planned.hard
  return (
    <>
      <p className="text-slate-500">{rangeLabel(monday, sunday)}</p>
      <p className="mt-1 text-sm font-semibold tabular-nums text-slate-900">{km(row.km)}</p>
      {planned > 0 ? (
        <p className="tabular-nums text-slate-500">
          {t('Planned')} ≈ {km(planned)}
        </p>
      ) : null}
      {row.km > 0 ? (
        <ul className="mt-1.5 space-y-0.5 tabular-nums text-slate-600">
          {BANDS.map((band) => {
            const key = band.key as 'easy' | 'medium' | 'hard'
            return (
              <li key={key} className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-[2px]" style={{ background: band.color }} />
                <span className="flex-1">{band.label}</span>
                {km(row.done[key] + row.planned[key])}
              </li>
            )
          })}
        </ul>
      ) : null}
    </>
  )
}
