import { useMemo, useState } from 'react'
import { Area, CartesianGrid, ComposedChart, Line, ResponsiveContainer, XAxis, YAxis } from 'recharts'
import type { TooltipContentProps } from 'recharts'
import {
  BAND_IQR,
  BAND_IQR_OPACITY,
  CROSSHAIR,
  DOT_INK,
  DOT_STROKE,
  GRID,
  GRID_DASH,
  LINE_BEFORE,
  LINE_BEFORE_THIN,
  LINE_NOW,
  LINE_NOW_THIN,
  SAMPLE_BAR,
  TICK,
} from '../components/chartChrome'
import { ChartFrame, ChartTooltip } from '../components/ChartFrame'
import { ChartNote } from '../components/ChartNote'
import { Segment } from '../components/Segment'
import { formatDuration, formatWhen } from '../lib/format'
import { fmtDate, num, t, useT } from '../lib/i18n'
import { paceWindows, type PaceCompare, type PaceSpan } from '../lib/physiology'
import {
  SWIM_PACE_SOLID_SEC,
  buildSwolfSeries,
  buildSwimPaceCost,
  poolLengthLabel,
  poolLengthsOf,
  swimPaceRows,
  type PoolLength,
  type SwimPaceCost,
  type SwimPaceRow,
  type SwolfPoint,
} from '../lib/swimProfile'
import type { Activity } from '../types'

type ChartId = 'pace' | 'swolf'

export function SwimProfile({ ready, activities }: { ready: boolean; activities: Activity[] }) {
  const t = useT()
  const [front, setFront] = useState<ChartId>('pace')
  const [span, setSpan] = useState<PaceSpan>('1y')
  const [compare, setCompare] = useState<PaceCompare>('year')
  const [year, setYear] = useState(() => new Date().getFullYear() - 1)
  const [allPaces, setAllPaces] = useState(false)
  const [pickedPool, setPickedPool] = useState<number | null>(null)
  const years = useMemo(() => swimYears(activities), [activities])
  const windows = useMemo(() => paceWindows(span, compare, Date.now(), year), [span, compare, year])
  const pace = useMemo(() => (ready ? buildSwimPaceCost(activitiesIn(activities, windows.start, windows.end)) : null), [ready, activities, windows])
  const prior = useMemo(() => (ready ? buildSwimPaceCost(activitiesIn(activities, windows.compareStart, windows.compareEnd)) : null), [ready, activities, windows])
  const pools = useMemo(() => (ready ? poolLengthsOf(activities) : []), [ready, activities])
  const pool = pools.find((group) => group.meters === pickedPool) ?? pools[0] ?? null
  const swolf = useMemo(() => (ready && pool ? buildSwolfSeries(activities, pool.meters) : []), [ready, activities, pool])

  if (!ready || !pace || !prior) return <p className="py-10 text-sm text-slate-500">{t('Loading saved sessions…')}</p>

  const paceCard = (compact = false) => (
    <PaceCard
      model={pace}
      prior={prior}
      span={span}
      compare={compare}
      year={year}
      years={years}
      allPaces={allPaces}
      onSpan={compact ? undefined : setSpan}
      onCompare={compact ? undefined : setCompare}
      onYear={compact ? undefined : setYear}
      onAllPaces={compact ? undefined : setAllPaces}
      compact={compact}
    />
  )
  const swolfCard = (compact = false) => (
    <SwolfCard points={swolf} pools={pools} pool={pool} onPool={compact ? undefined : setPickedPool} compact={compact} />
  )

  return (
    <div className="grid items-start gap-4 pt-4 lg:grid-cols-[minmax(0,1fr)_17rem]">
      <div className="min-w-0">{front === 'pace' ? paceCard() : swolfCard()}</div>
      <div className="relative min-w-0 rounded-[18px] border border-slate-200/80 bg-white shadow-[0_3px_12px_rgba(14,165,233,0.06)] p-3 hover:border-sky-300">
        <button
          type="button"
          onClick={() => setFront((current) => (current === 'pace' ? 'swolf' : 'pace'))}
          aria-label={front === 'pace' ? t('Show SWOLF evolution as the main chart') : t('Show swim pace cost as the main chart')}
          className="absolute inset-0 z-0 rounded-xl"
        />
        <div className="pointer-events-none relative z-10">{front === 'pace' ? swolfCard(true) : paceCard(true)}</div>
      </div>
    </div>
  )
}

function activitiesIn(activities: Activity[], start: number, end: number): Activity[] {
  return activities.filter((activity) => {
    const time = new Date(activity.date).getTime()
    return time >= start && time < end
  })
}

function swimYears(activities: Activity[]): number[] {
  const today = new Date().getFullYear()
  let earliest = today
  for (const activity of activities) {
    if (activity.sport !== 'swim') continue
    const value = new Date(activity.date).getFullYear()
    if (value < earliest) earliest = value
  }
  const list: number[] = []
  for (let value = today - 1; value >= Math.min(earliest, today - 1); value -= 1) list.push(value)
  return list
}

function PaceCard({
  model,
  prior,
  span,
  compare,
  year,
  years,
  allPaces,
  onSpan,
  onCompare,
  onYear,
  onAllPaces,
  compact = false,
}: {
  model: SwimPaceCost
  prior: SwimPaceCost
  span: PaceSpan
  compare: PaceCompare
  year: number
  years: number[]
  allPaces: boolean
  onSpan?: (span: PaceSpan) => void
  onCompare?: (compare: PaceCompare) => void
  onYear?: (year: number) => void
  onAllPaces?: (all: boolean) => void
  compact?: boolean
}) {
  const t = useT()
  const rows = useMemo(() => swimPaceRows(model.points, prior.points, allPaces), [model, prior, allPaces])
  const domain = paceDomain(rows)
  const yDomain = hrDomain(rows)
  const count = formatDuration(model.used)
  const compareLabel = compare === 'year' ? t('same days last year') : compare === 'custom' ? t('same days in {year}', { year }) : span === '1y' ? t('previous year') : t('previous 90 days')
  const summaryParams = { compare: compareLabel, count, bands: model.bands }
  const maxN = Math.max(1, ...rows.map((row) => row.n))
  const hasBefore = rows.some((row) => row.before !== null || row.beforeThin !== null)
  const hasSamples = model.points.some((point) => point.samples > 0)

  return (
    <section className={compact ? '' : 'rounded-[18px] border border-slate-200/80 bg-white shadow-[0_3px_12px_rgba(14,165,233,0.06)] p-4'}>
      <div className="flex items-start justify-between gap-3">
        <h2 className={`${compact ? 'text-xs' : 'text-sm'} font-medium`}>{t('What does your swim pace cost, in beats?')}</h2>
        {!compact ? (
          <ChartNote label={t('How swim pace cost is built')} align="right">
            <ul className="space-y-1.5">
              <li>{t('Swims only. Each kept lap is one sample, weighted by its time, so a long interval outweighs a short one.')}</li>
              <li>{t('Rests, laps tagged as drills, and pool laps with no stroke count are dropped. A pace faster than 1:10/100 m or slower than 4:00/100 m is dropped, so a 1:00/100 m drill reading never enters a bin. Heart rate outside 40–230 bpm is dropped.')}</li>
              <li>{t('Laps fall into 5 s/100 m bins. One swim is scaled until it is at most a quarter of the time in that bin.')}</li>
              <li>{t('Inside a bin, a heart rate outside the usual spread (1.5 times the interquartile range) is dropped, then the median and the band are computed again. A fast lap with a normal heart rate stays.')}</li>
              <li>{t('A pace is drawn only when this period has at least 20 laps and both periods have at least 3 different swims. Under 60 seconds the line fades and the band stays off.')}</li>
              <li>{t('Slower than 2:30/100 m, and the thin fast tail, stay off unless All paces is on.')}</li>
              <li>{t('The beats figure fits bins with at least 60 seconds, weighted by raw time.')}</li>
              <li>{t('No correction for water temperature, walls, or fatigue. A swim with no laps is missing from this chart.')}</li>
            </ul>
          </ChartNote>
        ) : null}
      </div>
      {!compact ? (
        <p className="mt-1 text-xs text-slate-400">
          {span === '1y' ? t('Last year · {compare} · {count} · {bands} bands', summaryParams) : t('Last 90 days · {compare} · {count} · {bands} bands', summaryParams)}
          {model.slope === null ? '' : ` · ${formatSlope(model.slope)}`}
        </p>
      ) : null}
      {!compact && onSpan && onCompare && onYear && onAllPaces ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Segment
            label={t('Period')}
            value={span}
            options={[
              { id: '90d', label: t('90d') },
              { id: '1y', label: t('1y') },
            ]}
            onChange={onSpan}
          />
          <Segment
            label={t('Compare to')}
            value={compare}
            options={[
              { id: 'previous', label: t('Previous') },
              { id: 'year', label: t('Last year') },
              { id: 'custom', label: t('Year') },
            ]}
            onChange={onCompare}
          />
          {compare === 'custom' ? (
            <details className="relative">
              <summary aria-label={t('Comparison year')} className="flex cursor-pointer list-none items-center gap-1 rounded bg-slate-50 px-2 py-1 text-xs text-slate-900 marker:content-none [&::-webkit-details-marker]:hidden">
                {year}
                <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
                  <path d="M2 3.5 5 6.5 8 3.5" />
                </svg>
              </summary>
              <div className="absolute left-0 z-30 mt-1 max-h-48 overflow-y-auto rounded-md border border-slate-200 bg-white py-1 shadow-lg">
                {years.map((option) => (
                  <button
                    key={option}
                    type="button"
                    aria-label={t('Comparison year {year}', { year: option })}
                    onClick={(event) => {
                      onYear(option)
                      event.currentTarget.closest('details')?.removeAttribute('open')
                    }}
                    className={`block w-full px-3 py-1 text-left text-xs ${option === year ? 'bg-sky-100 text-slate-900' : 'text-slate-600 hover:bg-sky-50 hover:text-slate-900'}`}
                  >
                    {option}
                  </button>
                ))}
              </div>
            </details>
          ) : null}
          <button
            type="button"
            aria-pressed={allPaces}
            onClick={() => onAllPaces(!allPaces)}
            className={`rounded px-2.5 py-1.5 text-xs ${allPaces ? 'bg-sky-100 text-slate-900' : 'text-slate-500'}`}
          >
            {t('All paces')}
          </button>
        </div>
      ) : null}
      {!hasSamples ? <p className="mt-6 text-sm text-slate-400">{t('No swim pace and heart-rate laps in this period.')}</p> : null}
      {hasSamples && rows.length === 0 ? <p className="mt-6 text-sm text-slate-400">{t('No pace has 20 laps and 3 swims on both sides.')}</p> : null}
      {rows.length > 0 && compact ? <PaceChart rows={rows} domain={domain} yDomain={yDomain} className="mt-2 h-36 overflow-hidden" /> : null}
      {rows.length > 0 && !compact ? (
        <ChartFrame label={t('What does your swim pace cost, in beats?')}>
          {(full) => (
            <div className={full ? 'flex h-full flex-col' : ''}>
              <PaceChart
                rows={rows}
                domain={domain}
                yDomain={yDomain}
                tip
                className={full ? 'min-h-0 flex-1 overflow-hidden' : 'mt-4 h-[260px] overflow-hidden sm:h-[360px]'}
              />
              <SampleBars rows={rows} maxN={maxN} />
            </div>
          )}
        </ChartFrame>
      ) : null}
      {!compact && rows.length > 0 ? (
        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-xs text-slate-500">
          <span className="flex items-center gap-2"><span className="h-0.5 w-4 rounded-full" style={{ background: LINE_NOW }} />{span === '1y' ? t('This year') : t('This 90 days')}</span>
          <span className="flex items-center gap-2"><span className="h-2.5 w-4 rounded-sm" style={{ background: BAND_IQR, opacity: 0.85 }} />{t('25th–75th')}</span>
          {hasBefore ? (
            <span className="flex items-center gap-2"><span className="w-4 border-t border-dashed" style={{ borderColor: LINE_BEFORE }} />{compare === 'custom' ? String(year) : compare === 'year' ? t('Last year') : t('Previous')}</span>
          ) : null}
          <span className="ml-auto text-slate-400">{t('Pace · /100 m')}</span>
        </div>
      ) : null}
    </section>
  )
}

function PaceChart({
  rows,
  domain,
  yDomain,
  tip = false,
  className,
}: {
  rows: SwimPaceRow[]
  domain: [number, number]
  yDomain: [number, number]
  tip?: boolean
  className: string
}) {
  const t = useT()
  return (
    <div role="group" aria-label={t('Swim pace cost chart')} className={className}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={rows} margin={{ top: tip ? 16 : 4, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke={GRID} strokeDasharray={GRID_DASH} />
          <XAxis dataKey="pace" type="number" domain={domain} allowDataOverflow tick={TICK} tickLine={false} axisLine={false} minTickGap={28} tickFormatter={(value: number) => paceLabel(value)} />
          <YAxis width={36} domain={yDomain} allowDataOverflow tick={TICK} tickLine={false} axisLine={false} tickFormatter={(value: number) => `${Math.round(value)}`} />
          {tip ? <ChartTooltip content={(props) => <PaceTip {...props} />} cursor={CROSSHAIR} /> : null}
          <Area dataKey="p25" stackId="band" stroke="none" fill="transparent" connectNulls={false} isAnimationActive={false} legendType="none" tooltipType="none" />
          <Area dataKey="iqr" stackId="band" stroke="none" fill={BAND_IQR} fillOpacity={BAND_IQR_OPACITY} connectNulls={false} isAnimationActive={false} legendType="none" tooltipType="none" />
          <Line type="monotone" dataKey="beforeThin" stroke={LINE_BEFORE_THIN} strokeWidth={1} strokeDasharray="3 3" dot={false} activeDot={false} connectNulls={false} isAnimationActive={false} />
          <Line type="monotone" dataKey="before" stroke={LINE_BEFORE} strokeWidth={1.5} strokeDasharray="4 3" dot={false} activeDot={false} connectNulls={false} isAnimationActive={false} />
          <Line type="monotone" dataKey="medianThin" stroke={LINE_NOW_THIN} strokeWidth={1.5} dot={false} activeDot={false} connectNulls={false} isAnimationActive={false} />
          <Line type="monotone" dataKey="median" stroke={LINE_NOW} strokeWidth={2.25} dot={false} activeDot={{ r: 4, fill: LINE_NOW, stroke: '#fff', strokeWidth: 2 }} connectNulls={false} isAnimationActive={false} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  )
}

function SampleBars({ rows, maxN }: { rows: SwimPaceRow[]; maxN: number }) {
  return (
    <div className="mt-1 flex h-4 items-end gap-px" style={{ marginLeft: 36, marginRight: 8 }} aria-hidden>
      {rows.map((row) => (
        <span
          key={row.pace}
          className="min-w-0 flex-1 rounded-t-[3px]"
          style={{
            height: row.n > 0 ? `${Math.max(12, Math.round(Math.sqrt(row.n / maxN) * 100))}%` : 0,
            background: SAMPLE_BAR,
            opacity: row.n >= SWIM_PACE_SOLID_SEC ? 0.85 : 0.28,
          }}
        />
      ))}
    </div>
  )
}

function SwolfCard({
  points,
  pools,
  pool,
  onPool,
  compact = false,
}: {
  points: SwolfPoint[]
  pools: PoolLength[]
  pool: PoolLength | null
  onPool?: (meters: number) => void
  compact?: boolean
}) {
  const t = useT()
  const rows = useMemo(() => points.map((point) => ({ ...point, time: new Date(point.date).getTime() })), [points])
  const yDomain = swolfDomain(points)
  const xDomain = timeDomain(rows)

  return (
    <section className={compact ? '' : 'rounded-[18px] border border-slate-200/80 bg-white shadow-[0_3px_12px_rgba(14,165,233,0.06)] p-4'}>
      <div className="flex items-start justify-between gap-3">
        <h2 className={`${compact ? 'text-xs' : 'text-sm'} font-medium`}>{t('SWOLF over time')}</h2>
        {!compact ? (
          <ChartNote label={t('How SWOLF evolution is built')} align="right">
            <ul className="space-y-1.5">
              <li>{t('Pool swims only, and only in a 25 m or 50 m pool. The chart opens on the length you swim most.')}</li>
              <li>{t('SWOLF is time per length plus strokes per length, weighted by the lengths in the session. Drill laps, rests, laps with no strokes, paces outside 1:10–4:00/100 m, and a SWOLF outside 15–120 are left out.')}</li>
              <li>{t('When a session has no laps, the watch SWOLF is used if it sits between 15 and 120. A session whose laps are all outliers is left off, even if the watch stored a SWOLF.')}</li>
              <li>{t('The line is a 5-session average centered on each swim. A 25 m pool and a 50 m pool are never mixed.')}</li>
            </ul>
          </ChartNote>
        ) : null}
      </div>
      {!compact && pool ? <p className="mt-1 text-xs text-slate-400">{poolLengthLabel(pool)}</p> : null}
      {!compact && onPool && pools.length > 1 ? (
        <div className="mt-3">
          <Segment
            label={t('Pool length')}
            value={String(pool?.meters ?? pools[0].meters)}
            options={pools.map((group) => ({ id: String(group.meters), label: poolLengthLabel(group) }))}
            onChange={(id) => onPool(Number(id))}
          />
        </div>
      ) : null}
      {points.length === 0 ? <p className="mt-6 text-sm text-slate-400">{t('No pool swims at this length.')}</p> : null}
      {points.length > 0 && compact ? (
        <div className="mt-2 h-36">
          <SwolfChart rows={rows} xDomain={xDomain} yDomain={yDomain} />
        </div>
      ) : null}
      {points.length > 0 && !compact ? (
        <ChartFrame label={t('SWOLF over time')}>
          {(full) => (
            <div className={full ? 'h-full' : 'mt-4 h-[260px] sm:h-[360px]'}>
              <SwolfChart rows={rows} xDomain={xDomain} yDomain={yDomain} tip />
            </div>
          )}
        </ChartFrame>
      ) : null}
      {!compact && points.length > 0 ? (
        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-xs text-slate-500">
          <span className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full" style={{ background: DOT_INK }} />{t('SWOLF')}</span>
          <span className="flex items-center gap-2"><span className="h-0.5 w-4 rounded-full" style={{ background: LINE_NOW }} />{t('5-session average')}</span>
        </div>
      ) : null}
    </section>
  )
}

type SwolfRow = SwolfPoint & { time: number }

function SwolfChart({ rows, xDomain, yDomain, tip = false }: { rows: SwolfRow[]; xDomain: [number, number]; yDomain: [number, number]; tip?: boolean }) {
  const t = useT()
  return (
    <div role="group" aria-label={t('SWOLF chart')} className="h-full">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={rows} margin={{ top: tip ? 16 : 4, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke={GRID} strokeDasharray={GRID_DASH} />
          <XAxis dataKey="time" type="number" domain={xDomain} tick={TICK} tickLine={false} axisLine={false} minTickGap={28} tickFormatter={(value: number) => fmtDate(value, { day: 'numeric', month: 'short' })} />
          <YAxis width={36} domain={yDomain} allowDataOverflow tick={TICK} tickLine={false} axisLine={false} tickFormatter={(value: number) => `${Math.round(value)}`} />
          {tip ? <ChartTooltip content={(props) => <SwolfTip {...props} />} cursor={CROSSHAIR} /> : null}
          <Line type="monotone" dataKey="trend" stroke={LINE_NOW} strokeWidth={2.25} dot={false} activeDot={false} isAnimationActive={false} />
          <Line dataKey="swolf" stroke="none" dot={{ r: 3.5, fill: DOT_INK, stroke: DOT_STROKE, strokeWidth: 2 }} activeDot={{ r: 5, fill: DOT_INK, stroke: DOT_STROKE, strokeWidth: 2 }} isAnimationActive={false} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  )
}

function paceDomain(rows: SwimPaceRow[]): [number, number] {
  const lo = rows[0]?.pace ?? 0
  const hi = rows[rows.length - 1]?.pace ?? 1
  return hi > lo ? [lo, hi] : [lo - 5, hi + 5]
}

function hrDomain(rows: SwimPaceRow[]): [number, number] {
  const values = rows.flatMap((row) => [row.p25, row.p25 !== null && row.iqr !== null ? row.p25 + row.iqr : null, row.median, row.medianThin, row.before, row.beforeThin]).filter((value): value is number => value !== null)
  if (values.length === 0) return [40, 200]
  return [Math.max(40, Math.floor((Math.min(...values) - 4) / 4) * 4), Math.ceil((Math.max(...values) + 4) / 4) * 4]
}

function swolfDomain(points: SwolfPoint[]): [number, number] {
  const values = points.flatMap((point) => [point.swolf, point.trend])
  if (values.length === 0) return [20, 60]
  const lo = Math.floor(Math.min(...values) - 2)
  const hi = Math.ceil(Math.max(...values) + 2)
  return hi > lo ? [lo, hi] : [lo - 2, hi + 2]
}

function timeDomain(rows: SwolfRow[]): [number, number] {
  const lo = rows[0]?.time ?? 0
  const hi = rows[rows.length - 1]?.time ?? 1
  if (hi <= lo) {
    const day = 24 * 60 * 60 * 1000
    return [lo - day, hi + day]
  }
  return [lo, hi]
}

function paceLabel(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return ''
  const total = Math.round(seconds)
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

function formatSlope(slope: number): string {
  const perTen = slope * 10
  const shown = num(Math.abs(perTen), Math.abs(perTen) >= 10 ? 0 : 1)
  return t('{slope} bpm per 10 s/100 m', { slope: `${perTen > 0 ? '+' : '−'}${shown}` })
}

function PaceTip({ active, payload }: TooltipContentProps) {
  const t = useT()
  const row = payload?.[0]?.payload as SwimPaceRow | undefined
  if (!active || !row) return null
  const now = row.median ?? row.medianThin
  const before = row.before ?? row.beforeThin
  if (now === null && before === null) return null
  const pace = paceLabel(row.pace)
  let line = ''
  if (now !== null && before !== null) {
    line = t('At {pace}/100 m: today {now} bpm · old {before} bpm.', { pace, now: Math.round(now), before: Math.round(before) })
  } else if (now !== null) line = t('At {pace}/100 m: {bpm} bpm.', { pace, bpm: Math.round(now) })
  else if (before !== null) line = t('At {pace}/100 m: {bpm} bpm before.', { pace, bpm: Math.round(before) })
  return (
    <div className="rounded-lg border border-slate-200 bg-white/95 backdrop-blur-md px-3 py-2 text-xs shadow-lg">
      <p className="font-medium text-slate-900">{line}</p>
      <p className="mt-1 text-slate-400">{t('{now} samples now · {before} before', { now: num(row.samples), before: num(row.beforeSamples) })}</p>
    </div>
  )
}

function SwolfTip({ active, payload }: TooltipContentProps) {
  const t = useT()
  const row = payload?.[0]?.payload as SwolfRow | undefined
  if (!active || !row) return null
  return (
    <div className="rounded-lg border border-slate-200 bg-white/95 backdrop-blur-md px-3 py-2 text-xs shadow-lg">
      <p className="text-slate-400">{formatWhen(row.date)}</p>
      <p className="mt-1 font-medium text-slate-900">{row.name}</p>
      <p className="mt-1 text-slate-600">{t('SWOLF {swolf}', { swolf: num(row.swolf, row.swolf % 1 === 0 ? 0 : 1) })}</p>
      {row.pace100 !== null ? <p className="text-slate-400">{t('{pace}/100 m', { pace: paceLabel(row.pace100) })}</p> : null}
    </div>
  )
}
