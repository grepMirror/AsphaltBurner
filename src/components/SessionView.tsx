import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Area, Bar, BarChart, CartesianGrid, Cell, ComposedChart, Line, ReferenceArea, ResponsiveContainer, XAxis, YAxis } from 'recharts'
import type { TooltipContentProps } from 'recharts'
import { useActivities } from '../lib/activities'
import { formatDistance, formatDuration, formatPaceOrSpeed } from '../lib/format'
import { fmtDate, num, t as tr, useT } from '../lib/i18n'
import { DEFAULT_HR_METHOD, DEFAULT_REST_HR, DEFAULT_ZONES, INTENSITY_COLOR, heartRateZone, intensityFromHeartRate, zoneCutBpm, type HrMethod, type ZoneEdges } from '../lib/intensity'
import { STROKE_LABEL, isSwim, lapAt, pacePer100, poolLabel, swimBands, swimTotals, swolf, type SwimBand } from '../lib/laps'
import { ZONE_BANDS } from '../lib/load'
import { deriveSamples, distanceSplits, formatPace, median, smooth, type DistanceSplit } from '../lib/series'
import { clock } from '../lib/sessionText'
import type { Activity, Lap } from '../types'
import { BAND_ACTIVE, BAND_REST, CROSSHAIR, GRID, SERIES, TICK } from './chartChrome'
import { ChartFrame, ChartTooltip, svgLocalPoint, useChartTipDismissed } from './ChartFrame'
import { RefreshIcon } from './icons'
import { LapsBoard } from './LapsBoard'
import { Modal } from './Modal'
import { BTN_PRIMARY, BTN_SECONDARY, ROUND_ICON } from './ui'

type Axis = 'time' | 'distance'


type StreamRow = {
  /** Time or distance, as the chart's axis shows it. */
  x: number
  t: number
  d: number
  alt: number | null
  pace: number | null
  gap: number | null
  hr: number | null
  cad: number | null
  /** Heart-rate zone 1–5 of this sample, when the profile has a max heart rate. */
  zone: number | null
  zonePrev: number | null
  /** Pre-split heart rate per zone so Recharts receives stable string dataKeys (keeps syncId reliable). */
  z1: number | null
  z2: number | null
  z3: number | null
  z4: number | null
  z5: number | null
}

export function SessionView({
  activity,
  onBack,
  backLabel,
  maxHr = null,
  split = DEFAULT_ZONES,
  restHr = DEFAULT_REST_HR,
  method = DEFAULT_HR_METHOD,
}: {
  activity: Activity
  onBack: () => void
  backLabel?: string
  maxHr?: number | null
  split?: ZoneEdges
  restHr?: number
  method?: HrMethod
}) {
  const t = useT()
  const stream = activity.stream ?? []
  const samples = useMemo(() => deriveSamples(stream), [stream])
  const pace = useMemo(() => smooth(samples, (sample) => sample.pace), [samples])
  const gap = useMemo(() => smooth(samples, (sample) => sample.gap), [samples])
  const [axis, setAxis] = useState<Axis>('time')
  const [splitM, setSplitM] = useState(1000)
  /** Shared hovered sample index and active layer across stacked stream charts; overlays update without re-rendering Recharts plots. */
  const [hover, setHover] = useState<{ index: number; layer: string } | null>(null)
  const hoverIndex = hover?.index ?? null
  const setHoverLayer = useCallback((layer: string, index: number | null) => {
    setHover((prev) => {
      if (index === null) return prev?.layer === layer ? null : prev
      return prev?.layer === layer && prev.index === index ? prev : { index, layer }
    })
  }, [])
  const heart = samples.map((sample) => sample.hr).filter((value): value is number => value !== null)
  const splits = useMemo(() => distanceSplits(samples, splitM), [samples, splitM])
  const swim = isSwim(activity)
  const laps = activity.laps ?? []
  const rows = useMemo<StreamRow[]>(() => {
    // Zone of each sample and of the one before it: a line drawn per zone then meets its neighbour at the boundary.
    const zoneOf = (hr: number | null) => (hr !== null && hr > 0 && maxHr ? heartRateZone(hr, maxHr, split, { restHr, method }) : null)
    return samples.map((sample, index) => {
      const zone = zoneOf(sample.hr)
      const zonePrev = index > 0 ? zoneOf(samples[index - 1].hr) : null
      const at = (n: number) => (zone === n || zonePrev === n ? sample.hr : null)
      return {
        x: axis === 'time' ? sample.t : sample.d,
        t: sample.t,
        d: sample.d,
        alt: sample.alt,
        pace: swim ? swimPaceAt(laps, sample.t) : (pace[index] ?? null),
        gap: swim ? null : (gap[index] ?? null),
        hr: sample.hr,
        cad: sample.cad,
        zone,
        zonePrev,
        z1: at(1),
        z2: at(2),
        z3: at(3),
        z4: at(4),
        z5: at(5),
      }
    })
  }, [samples, pace, gap, axis, swim, activity.laps, maxHr, split, restHr, method])
  const bands = useMemo(() => swimBands(laps, samples.length ? samples[samples.length - 1].t : 0), [activity.laps, samples])
  const when = new Date(activity.date)
  const renderSwimTip = useCallback(
    (row: StreamRow) => <SwimTip row={row} laps={activity.laps ?? []} maxHr={maxHr} split={split} restHr={restHr} method={method} />,
    [activity.laps, maxHr, split, restHr, method],
  )
  const renderRunTip = useCallback((row: StreamRow) => <RunTip row={row} />, [])
  const pool = poolLabel(activity, '\u00a0')
  const { garmin, coros, garminBusy, corosBusy, refreshFromWatch } = useActivities()
  const canRefresh =
    ((activity.source === 'garmin' || activity.source === 'garmin-export' || activity.id.startsWith('garmin:')) && Boolean(garmin)) ||
    ((activity.source === 'coros' || activity.id.startsWith('coros:')) && Boolean(coros))
  const [confirmRefresh, setConfirmRefresh] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [refreshError, setRefreshError] = useState<string | null>(null)

  useEffect(() => {
    window.scrollTo(0, 0)
    setHover(null)
    setConfirmRefresh(false)
    setRefreshError(null)
  }, [activity.id])

  const runRefresh = async () => {
    setRefreshing(true)
    setRefreshError(null)
    try {
      if (!(await refreshFromWatch(activity.id))) {
        setRefreshError(t('This activity could not be refreshed from the watch.'))
        return
      }
      setConfirmRefresh(false)
    } catch (cause) {
      setRefreshError(cause instanceof Error ? cause.message : t('This activity could not be refreshed from the watch.'))
    } finally {
      setRefreshing(false)
    }
  }

  return (
    <div className="space-y-4">
      <button type="button" onClick={onBack} className="-my-2 py-2 text-sm text-slate-900/60 hover:text-slate-900">
        {backLabel ?? t('← Back to activities')}
      </button>
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-semibold">{activity.name}</h1>
          <p className="mt-1 text-sm text-slate-400">
            {activity.type} · {pool ? `${t('{length} pool', { length: pool })} · ` : ''}
            {swim ? `${num(Math.round(activity.distanceM))}\u00a0m` : formatDistance(activity.distanceM)} · {formatDuration(activity.movingSec)} ·{' '}
            {Number.isNaN(when.getTime())
              ? activity.date
              : fmtDate(when, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}
          </p>
        </div>
        {canRefresh ? (
          <button
            type="button"
            aria-label={t('Re-sync from watch')}
            title={t('Re-sync from watch')}
            disabled={refreshing || garminBusy || corosBusy}
            onClick={() => {
              setRefreshError(null)
              setConfirmRefresh(true)
            }}
            className={`${ROUND_ICON} -mr-1.5 shrink-0 text-slate-400 disabled:opacity-50`}
          >
            <RefreshIcon size={16} className={refreshing ? 'animate-spin' : undefined} />
          </button>
        ) : null}
      </header>
      {confirmRefresh ? (
        <Modal title={t('Re-sync from watch')} onClose={() => { if (!refreshing) setConfirmRefresh(false) }}>
          <p className="text-sm leading-relaxed text-slate-600">
            {t('This activity will be synced and replaced from Garmin or COROS. Are you sure?')}
          </p>
          {refreshError ? <p className="mt-3 text-xs text-rose-600">{refreshError}</p> : null}
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <button type="button" disabled={refreshing} onClick={() => setConfirmRefresh(false)} className={`${BTN_SECONDARY} disabled:opacity-50`}>
              {t('Cancel')}
            </button>
            <button type="button" disabled={refreshing || garminBusy || corosBusy} onClick={() => void runRefresh()} className={`${BTN_PRIMARY} disabled:opacity-50`}>
              {refreshing ? t('Reading…') : t('Re-sync')}
            </button>
          </div>
        </Modal>
      ) : null}

      {swim ? (
        <>
          <SwimSummary activity={activity} />
          {heart.length > 1 ? (
            <section className="space-y-1 rounded-xl border border-slate-200 bg-white p-4">
              {bands.length ? <BandLegend /> : null}
              {bands.length ? (
                <StreamLayer
                  layerId="swim-pace"
                  rows={rows}
                  axis="time"
                  title={t('Pace')}
                  detail="/100 m"
                  color={SERIES.pace}
                  dataKey="pace"
                  height={140}
                  reversed
                  formatTick={formatPace}
                  showAxis={false}
                  bands={bands}
                  renderTip={renderSwimTip}
                  hoverIndex={hoverIndex}
                  activeTip={hover?.layer === 'swim-pace'}
                  onHoverIndex={setHoverLayer}
                />
              ) : null}
              {maxHr ? <ZoneLegend maxHr={maxHr} split={split} restHr={restHr} method={method} /> : null}
              <StreamLayer
                layerId="swim-hr"
                rows={rows}
                axis="time"
                title={t('Heart rate')}
                detail="bpm"
                color={SERIES.hr}
                dataKey="hr"
                height={140}
                fill
                showAxis
                bands={bands}
                zoned={!!maxHr}
                renderTip={renderSwimTip}
                hoverIndex={hoverIndex}
                activeTip={hover?.layer === 'swim-hr'}
                onHoverIndex={setHoverLayer}
              />
            </section>
          ) : null}
          <LapsBoard activity={activity} />
        </>
      ) : samples.length < 2 ? (
        <>
          <p className="rounded-xl border border-slate-200 bg-white px-4 py-6 text-sm text-slate-900/60">
            {t('This session has no pace or heart-rate stream yet. Drop the Strava zip again so the FIT file can be read.')}
          </p>
          <LapsBoard activity={activity} />
        </>
      ) : (
        <>
          <section className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
              <h2 className="font-display text-sm font-semibold">{t('The session')}</h2>
              <div className="inline-flex rounded-full border border-sky-200 bg-white p-0.5" role="group" aria-label={t('Chart axis')}>
                {(['time', 'distance'] as Axis[]).map((item) => (
                  <button
                    key={item}
                    type="button"
                    aria-pressed={axis === item}
                    onClick={() => setAxis(item)}
                    className={`rounded-full px-3.5 py-1 text-xs font-semibold ${axis === item ? 'bg-sky-500 text-white' : 'text-slate-500 hover:text-slate-900'}`}
                  >
                    {t(item)}
                  </button>
                ))}
              </div>
            </div>

            <dl className="mb-4 grid grid-cols-3 gap-x-4 gap-y-3 border-y border-slate-200 py-3">
              <Stat swatch={SERIES.pace} label={t('Avg pace')} value={formatPaceOrSpeed(activity)} />
              <Stat swatch={SERIES.hr} label={t('Median HR')} value={heart.length ? `${Math.round(median(heart) ?? 0)} bpm` : '—'} />
              <Stat swatch={SERIES.profile} label={t('Elevation gain')} value={`${Math.round(activity.elevationM)} m`} />
            </dl>

            <div className="space-y-1">
              <StreamLayer layerId="profile" rows={rows} axis={axis} title={t('Profile')} detail={t('altitude, m')} color={SERIES.profile} dataKey="alt" height={96} fill showAxis={false} renderTip={renderRunTip} hoverIndex={hoverIndex} activeTip={hover?.layer === 'profile'} onHoverIndex={setHoverLayer} />
              <StreamLayer
                layerId="pace"
                rows={rows}
                axis={axis}
                title={t('Pace')}
                detail={t('min/km, 30 s smoothed')}
                color={SERIES.pace}
                dataKey="pace"
                extra={{ key: 'gap', color: SERIES.gap, title: t('Grade-adjusted pace'), detail: t('min/km, 30 s smoothed') }}
                height={148}
                reversed
                formatTick={formatPace}
                showAxis={false}
                renderTip={renderRunTip}
                hoverIndex={hoverIndex}
                activeTip={hover?.layer === 'pace'}
                onHoverIndex={setHoverLayer}
              />
              {maxHr ? <ZoneLegend maxHr={maxHr} split={split} restHr={restHr} method={method} /> : null}
              <StreamLayer layerId="hr" rows={rows} axis={axis} title={t('Heart rate')} detail="bpm" color={SERIES.hr} dataKey="hr" height={112} fill showAxis zoned={!!maxHr} renderTip={renderRunTip} hoverIndex={hoverIndex} activeTip={hover?.layer === 'hr'} onHoverIndex={setHoverLayer} />
            </div>
          </section>

          <PaceBySplit splitM={splitM} onSplit={setSplitM} splits={splits} distanceM={activity.distanceM} maxHr={maxHr} split={split} restHr={restHr} method={method} />
          <LapsBoard activity={activity} />
        </>
      )}
    </div>
  )
}

/** The figures a swimmer reads first. Pace, SWOLF and strokes come from the swimming intervals only. */
function SwimSummary({ activity }: { activity: Activity }) {
  const t = useT()
  const totals = swimTotals(activity)
  const pace = totals?.pace100 ?? pacePer100(activity.distanceM, activity.movingSec)
  const heart = (activity.stream ?? []).map((point) => point.hr).filter((value): value is number => value !== null && value > 0)
  const maxHr = activity.maxHr ?? (heart.length ? Math.max(...heart) : null)
  const avgHr = activity.avgHr ?? (heart.length ? heart.reduce((sum, value) => sum + value, 0) / heart.length : null)
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4">
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
        <Stat label={t('Pool')} value={poolLabel(activity, '\u00a0') ?? '—'} />
        <Stat label={t('Distance')} value={`${num(Math.round(activity.distanceM || totals?.distanceM || 0))}\u00a0m`} />
        <Stat label={t('Active time')} value={clock(totals?.activeSec ?? activity.movingSec)} />
        <Stat label={t('Elapsed')} value={clock(activity.elapsedSec || activity.movingSec)} />
        <Stat swatch={SERIES.pace} label={t('Pace /100 m')} value={pace === null ? '—' : clock(pace)} />
        <Stat swatch={SERIES.hr} label={t('Avg / max HR')} value={avgHr ? `${Math.round(avgHr)}${maxHr ? ` / ${Math.round(maxHr)}` : ''} bpm` : '—'} />
        <Stat label={t('Avg SWOLF')} value={totals?.swolf == null ? '—' : String(totals.swolf)} />
        <Stat label={t('Strokes/length')} value={totals?.strokesPerLength == null ? '—' : num(totals.strokesPerLength, 1)} />
      </dl>
    </section>
  )
}

function Stat({ swatch, label, value }: { swatch?: string; label: string; value: string }) {
  return (
    <div>
      <dt className="flex items-center gap-2 text-[11px] text-slate-400">
        {swatch ? <span className="h-0.5 w-3.5 rounded-full" style={{ background: swatch }} /> : null}
        {label}
      </dt>
      <dd className="mt-1 text-lg font-semibold tabular-nums">{value}</dd>
    </div>
  )
}

function SeriesLabel({ color, title, detail }: { color: string; title: string; detail: string }) {
  return (
    <p className="flex items-center gap-2 text-[11px] text-slate-900/75">
      <span className="h-0.5 w-4 rounded-full" style={{ background: color }} />
      <span>{title}</span>
      <span className="text-slate-900/35">{detail}</span>
    </p>
  )
}

// Recharts re-registers its axes and series when a prop changes identity, so these stay constant.
const X_DOMAIN: [string, string] = ['dataMin', 'dataMax']
const Y_DOMAIN: [string, string] = ['auto', 'auto']
const Y_AXIS_WIDTH = 46
const MARGIN_RIGHT = 8
const MARGIN_AXIS = { top: 8, right: MARGIN_RIGHT, left: 0, bottom: 4 }
const MARGIN_PLAIN = { top: 8, right: MARGIN_RIGHT, left: 0, bottom: 0 }

/** Binary search for the sample whose x is closest to targetX (rows are sorted by x). */
function nearestRowIndex(rows: StreamRow[], targetX: number): number {
  let lo = 0
  let hi = rows.length - 1
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (rows[mid].x < targetX) lo = mid + 1
    else hi = mid
  }
  if (lo > 0 && Math.abs(rows[lo - 1].x - targetX) <= Math.abs(rows[lo].x - targetX)) return lo - 1
  return lo
}

/** Tooltip card of the swim heart-rate chart: time, heart rate and the interval (or rest) under the pointer. */
function SwimTip({ row, laps, maxHr, split, restHr, method }: { row: StreamRow; laps: Lap[]; maxHr: number | null; split: ZoneEdges; restHr: number; method: HrMethod }) {
  const t = useT()
  const found = lapAt(laps, row.x)
  const lap = found?.lap
  const rest = lap?.kind === 'rest'
  const pace = lap && !rest ? pacePer100(lap.distanceM, lap.timerSec) : null
  const score = lap && !rest ? swolf(lap) : null
  const zone = row.hr !== null && row.hr > 0 && maxHr ? heartRateZone(row.hr, maxHr, split, { restHr, method }) : null
  const detail = [
    lap && !rest && lap.stroke ? t(STROKE_LABEL[lap.stroke]) : null,
    pace === null ? null : `${clock(pace)} /100 m`,
    score === null ? null : `SWOLF ${score}`,
  ].filter((part): part is string => part !== null)
  return (
    <div className="rounded-lg border border-slate-200 bg-white/95 px-3 py-2 text-xs shadow-lg backdrop-blur-md">
      <p className="text-slate-400">
        {clock(row.x)}
        {found ? ` · ${rest ? `${t('Rest')} ${found.number}` : t('Interval {n}', { n: found.number })}` : ''}
      </p>
      <p className="mt-1 font-medium text-slate-900">{row.hr === null ? '—' : `${Math.round(row.hr)} bpm`}
        {zone === null ? null : <span className="ml-2 font-normal text-slate-500">Z{zone}</span>}
      </p>
      {detail.length ? <p className="mt-0.5 text-slate-500">{detail.join(' · ')}</p> : null}
    </div>
  )
}

/** Pace per 100 m of the interval a second falls in. Rests and gaps have none, so the line breaks there. */
function swimPaceAt(laps: Lap[], seconds: number): number | null {
  const found = lapAt(laps, seconds)
  if (!found || found.lap.kind === 'rest') return null
  return pacePer100(found.lap.distanceM, found.lap.timerSec)
}

/** Key to the tint behind the swim charts. */
function BandLegend() {
  const t = useT()
  const item = (color: string, label: string) => (
    <span className="flex items-center gap-1.5">
      <span className="h-3 w-4 rounded-sm border border-slate-200" style={{ background: color }} />
      {label}
    </span>
  )
  return (
    <p className="mb-1 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-900/75">
      {item(BAND_ACTIVE, t('Interval'))}
      {item(BAND_REST, t('Rest'))}
    </p>
  )
}

/** Key to the heart-rate zone tint: each zone with the bpm it covers. */
function ZoneLegend({ maxHr, split, restHr, method }: { maxHr: number; split: ZoneEdges; restHr: number; method: HrMethod }) {
  const cuts = zoneCutBpm(maxHr, split, { restHr, method }).map((value) => Math.round(value))
  const range = (index: number) => (index === 0 ? `< ${cuts[0]}` : index === 4 ? `≥ ${cuts[3]}` : `${cuts[index - 1]}–${cuts[index] - 1}`)
  return (
    <p className="mb-1 mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-900/75">
      {ZONE_BANDS['5'].map((band, index) => (
        <span key={band.key} className="flex items-center gap-1.5">
          <span className="h-3 w-4 rounded-sm" style={{ background: band.color }} />
          {band.label} <span className="text-slate-400">{range(index)}</span>
        </span>
      ))}
    </p>
  )
}

/** Tooltip card of the running charts: time and distance, pace and grade-adjusted pace, then heart rate, altitude and cadence. */
function RunTip({ row }: { row: StreamRow }) {
  const t = useT()
  const hr = row.hr === null ? null : `${Math.round(row.hr)} bpm`
  const altitude = row.alt === null ? null : `${Math.round(row.alt)} m`
  const cadence = row.cad === null ? null : `${Math.round(row.cad)} spm`
  return (
    <div className="rounded-lg border border-slate-200 bg-white/95 px-3 py-2 text-xs shadow-lg backdrop-blur-md">
      <p className="text-slate-400">
        {formatDuration(row.t)} · {formatDistance(row.d)}
      </p>
      <p className="mt-1 font-medium text-slate-900">
        {t('Pace')} {formatPace(row.pace)} · GAP {formatPace(row.gap)}
      </p>
      <p className="mt-0.5 text-slate-500">{[hr, altitude, cadence].filter((part): part is string => part !== null).join(' · ') || '—'}</p>
    </div>
  )
}

type StreamPlotProps = {
  rows: StreamRow[]
  axis: Axis
  color: string
  dataKey: keyof StreamRow
  extra?: { key: keyof StreamRow; color: string; title: string; detail: string }
  fill?: boolean
  reversed?: boolean
  formatTick?: (value: number) => string
  showAxis: boolean
  bands?: SwimBand[]
  zoned?: boolean
}

/**
 * Pure Recharts plot with NO hover state: renders once per activity/axis and never re-renders while moving the pointer.
 * The crosshair and tooltip live in a lightweight sibling overlay so hovering stays 60 fps across all 3 stacked charts.
 */
const StreamPlot = memo(function StreamPlot({
  rows,
  axis,
  color,
  dataKey,
  extra,
  fill,
  reversed,
  formatTick,
  showAxis,
  bands,
  zoned,
}: StreamPlotProps) {
  const formatX = useCallback((value: number) => (axis === 'time' ? formatClock(value) : formatAxisKm(value)), [axis])
  const formatY = useCallback((value: number) => (formatTick ? formatTick(value) : `${Math.round(value)}`), [formatTick])
  return (
    <ResponsiveContainer width="100%" height="100%">
      <ComposedChart data={rows} margin={showAxis ? MARGIN_AXIS : MARGIN_PLAIN}>
        <CartesianGrid vertical={false} stroke={GRID} />
        {bands?.map((band) => (
          <ReferenceArea key={band.key} x1={band.from} x2={band.to} fill={band.kind === 'rest' ? BAND_REST : BAND_ACTIVE} fillOpacity={1} stroke="none" />
        ))}
        <XAxis
          dataKey="x"
          type="number"
          domain={X_DOMAIN}
          hide={!showAxis}
          tick={TICK}
          tickLine={false}
          axisLine={false}
          tickFormatter={formatX}
          minTickGap={28}
        />
        <YAxis
          width={Y_AXIS_WIDTH}
          reversed={reversed}
          domain={Y_DOMAIN}
          tick={TICK}
          tickLine={false}
          axisLine={false}
          tickFormatter={formatY}
          allowDecimals={false}
        />
        {zoned
          ? ZONE_BANDS['5'].map((band, index) => (
              <Area
                key={band.key}
                type="monotone"
                dataKey={`z${index + 1}` as keyof StreamRow}
                stroke={band.color}
                fill={band.color}
                fillOpacity={0.22}
                strokeWidth={1.6}
                connectNulls={false}
                isAnimationActive={false}
                dot={false}
                activeDot={false}
              />
            ))
          : null}
        {!zoned && fill ? (
          <Area
            type="monotone"
            dataKey={dataKey}
            stroke="none"
            fill={color}
            fillOpacity={0.16}
            connectNulls={false}
            isAnimationActive={false}
            activeDot={false}
          />
        ) : null}
        {!zoned ? (
          <Line
            type="monotone"
            dataKey={dataKey}
            stroke={color}
            strokeWidth={1.6}
            dot={false}
            activeDot={false}
            connectNulls={false}
            isAnimationActive={false}
          />
        ) : null}
        {extra ? (
          <Line
            type="monotone"
            dataKey={extra.key}
            stroke={extra.color}
            strokeWidth={1.6}
            dot={false}
            activeDot={false}
            connectNulls={false}
            isAnimationActive={false}
          />
        ) : null}
      </ComposedChart>
    </ResponsiveContainer>
  )
})

function StreamLayerCanvas({
  layerId,
  rows,
  showAxis,
  height,
  full,
  renderTip,
  hoverIndex,
  activeTip,
  onHoverIndex,
  plot,
}: {
  layerId: string
  rows: StreamRow[]
  showAxis: boolean
  height: number
  full: boolean
  renderTip?: (row: StreamRow) => ReactNode
  hoverIndex: number | null
  activeTip: boolean
  onHoverIndex: (layer: string, index: number | null) => void
  plot: ReactNode
}) {
  const hostRef = useRef<HTMLDivElement>(null)
  const [box, setBox] = useState<{ left: number; width: number }>({ left: Y_AXIS_WIDTH, width: 0 })
  const tipDismissed = useChartTipDismissed()

  const measurePlot = useCallback(() => {
    const host = hostRef.current
    if (!host) return { left: Y_AXIS_WIDTH, width: 0 }
    const gridLine = host.querySelector('.recharts-cartesian-grid line')
    const x1 = Number(gridLine?.getAttribute('x1'))
    const x2 = Number(gridLine?.getAttribute('x2'))
    if (Number.isFinite(x1) && Number.isFinite(x2) && x2 > x1) {
      return { left: x1, width: x2 - x1 }
    }
    const width = Math.max(0, host.offsetWidth - Y_AXIS_WIDTH - MARGIN_RIGHT)
    return { left: Y_AXIS_WIDTH, width }
  }, [])

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    const sync = () => {
      const next = measurePlot()
      setBox((prev) => (Math.abs(prev.left - next.left) < 0.5 && Math.abs(prev.width - next.width) < 0.5 ? prev : next))
    }
    sync()
    const raf = window.requestAnimationFrame(sync)
    const observer = new ResizeObserver(sync)
    observer.observe(host)
    return () => {
      window.cancelAnimationFrame(raf)
      observer.disconnect()
    }
  }, [measurePlot, rows.length])

  const minX = rows.length ? rows[0].x : 0
  const maxX = rows.length ? rows[rows.length - 1].x : 0
  const span = maxX - minX

  const trackClientPoint = useCallback(
    (clientX: number, clientY: number) => {
      const host = hostRef.current
      if (!host || rows.length === 0) return
      const metrics = measurePlot()
      if (metrics.width <= 0) return
      if (Math.abs(metrics.left - box.left) >= 0.5 || Math.abs(metrics.width - box.width) >= 0.5) {
        setBox(metrics)
      }
      const local = svgLocalPoint(host, clientX, clientY)
      const x = local ? local.x : clientX - host.getBoundingClientRect().left
      const ratio = Math.max(0, Math.min(1, (x - metrics.left) / metrics.width))
      const targetX = span > 0 ? minX + ratio * span : minX
      onHoverIndex(layerId, nearestRowIndex(rows, targetX))
    },
    [rows, measurePlot, box.left, box.width, span, minX, onHoverIndex, layerId],
  )

  useEffect(() => {
    if (tipDismissed) onHoverIndex(layerId, null)
  }, [tipDismissed, layerId, onHoverIndex])

  const hoveredRow = hoverIndex !== null ? rows[hoverIndex] ?? null : null
  const ratio = hoveredRow && span > 0 ? Math.max(0, Math.min(1, (hoveredRow.x - minX) / span)) : 0
  const lineX = box.width > 0 ? box.left + ratio * box.width : null
  const flipTip = ratio > 0.62

  return (
    <div
      ref={hostRef}
      className="relative select-none rounded-xl bg-breeze/70"
      style={{ height: full ? '100%' : height }}
      onMouseMove={(event) => trackClientPoint(event.clientX, event.clientY)}
      onMouseLeave={() => onHoverIndex(layerId, null)}
      onTouchStart={(event) => {
        const touch = event.touches[0]
        if (touch) trackClientPoint(touch.clientX, touch.clientY)
      }}
      onTouchMove={(event) => {
        const touch = event.touches[0]
        if (touch) trackClientPoint(touch.clientX, touch.clientY)
      }}
      onTouchEnd={() => onHoverIndex(layerId, null)}
    >
      {plot}
      {hoveredRow && lineX !== null ? (
        <div
          aria-hidden="true"
          data-crosshair={layerId}
          className="pointer-events-none absolute top-2 z-10 w-px"
          style={{
            left: `${lineX}px`,
            bottom: showAxis ? 30 : 0,
            backgroundColor: CROSSHAIR.stroke,
          }}
        />
      ) : null}
      {activeTip && hoveredRow && lineX !== null && renderTip ? (
        <div
          className="pointer-events-none absolute top-1.5 z-20"
          style={
            flipTip
              ? { right: `${Math.max(8, (hostRef.current?.offsetWidth ?? box.left + box.width + MARGIN_RIGHT) - lineX + 10)}px` }
              : { left: `${lineX + 10}px` }
          }
        >
          {renderTip(hoveredRow)}
        </div>
      ) : null}
    </div>
  )
}

function StreamLayerChart({
  layerId,
  rows,
  axis,
  title,
  detail,
  color,
  dataKey,
  extra,
  height,
  fill,
  reversed,
  formatTick,
  showAxis,
  bands,
  zoned,
  renderTip,
  hoverIndex,
  activeTip,
  onHoverIndex,
}: {
  layerId: string
  rows: StreamRow[]
  axis: Axis
  title: string
  detail: string
  color: string
  dataKey: keyof StreamRow
  extra?: { key: keyof StreamRow; color: string; title: string; detail: string }
  height: number
  fill?: boolean
  reversed?: boolean
  formatTick?: (value: number) => string
  showAxis: boolean
  /** Swim intervals and rests, tinted behind the lines. */
  bands?: SwimBand[]
  /** Colour the heart-rate line by zone, the way the time-in-zone chart does. Rows need their zone. */
  zoned?: boolean
  /** Tooltip card drawn over the chart. Without it the chart shows only its crosshair. */
  renderTip?: (row: StreamRow) => ReactNode
  /** Synchronized sample index from whichever stacked chart is hovered. */
  hoverIndex: number | null
  activeTip: boolean
  onHoverIndex: (layer: string, index: number | null) => void
}) {
  const plot = useMemo(
    () => (
      <StreamPlot
        rows={rows}
        axis={axis}
        color={color}
        dataKey={dataKey}
        extra={extra}
        fill={fill}
        reversed={reversed}
        formatTick={formatTick}
        showAxis={showAxis}
        bands={bands}
        zoned={zoned}
      />
    ),
    [rows, axis, color, dataKey, extra, fill, reversed, formatTick, showAxis, bands, zoned],
  )
  return (
    <div>
      <div className="mb-1 flex flex-wrap gap-x-4 gap-y-1">
        <SeriesLabel color={color} title={title} detail={detail} />
        {extra ? <SeriesLabel color={extra.color} title={extra.title} detail={extra.detail} /> : null}
      </div>
      <ChartFrame label={title}>
        {(full) => (
          <StreamLayerCanvas
            layerId={layerId}
            rows={rows}
            showAxis={showAxis}
            height={height}
            full={full}
            renderTip={renderTip}
            hoverIndex={hoverIndex}
            activeTip={activeTip}
            onHoverIndex={onHoverIndex}
            plot={plot}
          />
        )}
      </ChartFrame>
    </div>
  )
}

const StreamLayer = memo(StreamLayerChart)

function formatClock(seconds: number): string {
  const total = Math.max(0, Math.round(seconds))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  return `${hours}:${String(minutes).padStart(2, '0')}`
}

function formatAxisKm(meters: number): string {
  const km = meters / 1000
  if (km < 10) return num(km, 1)
  return `${Math.round(km)}`
}

const SPLITS = [1000, 5000] as const

function PaceBySplit({
  splits,
  splitM,
  onSplit,
  distanceM,
  maxHr,
  split,
  restHr,
  method,
}: {
  splits: DistanceSplit[]
  splitM: number
  onSplit: (meters: number) => void
  distanceM: number
  maxHr: number | null
  split: ZoneEdges
  restHr: number
  method: HrMethod
}) {
  const t = useT()
  const choices = SPLITS.filter((meters) => meters === 1000 || distanceM >= meters * 2)
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-sm font-semibold">{t('Pace by split')}</h2>
          <p className="mt-1 text-xs text-slate-400">
            {splitM === 1000 ? t('Clock pace for each kilometre, colored by heart-rate zone.') : t('Clock pace for each 5 km, colored by heart-rate zone.')}
          </p>
        </div>
        {choices.length > 1 ? (
          <div className="inline-flex rounded-full border border-sky-200 bg-white p-0.5" role="group" aria-label={t('Split length')}>
            {choices.map((meters) => (
              <button
                key={meters}
                type="button"
                aria-pressed={splitM === meters}
                onClick={() => onSplit(meters)}
                className={`rounded-full px-3.5 py-1 text-xs font-semibold ${splitM === meters ? 'bg-sky-500 text-white' : 'text-slate-500 hover:text-slate-900'}`}
              >
                {meters === 1000 ? '1 km' : '5 km'}
              </button>
            ))}
          </div>
        ) : null}
      </div>
      {splits.length === 0 ? (
        <p className="mt-4 text-sm text-slate-400">{t('Not enough distance to build a split.')}</p>
      ) : (
        <SplitBars splits={splits} maxHr={maxHr} split={split} restHr={restHr} method={method} />
      )}
    </section>
  )
}

function splitColor(hr: number | null, maxHr: number | null, split: ZoneEdges, restHr: number, method: HrMethod): string {
  if (hr === null) return '#64748b'
  const level = intensityFromHeartRate(hr, maxHr, split, { restHr, method })
  return level ? INTENSITY_COLOR[level] : '#64748b'
}

function SplitBars({ splits, maxHr, split, restHr, method }: { splits: DistanceSplit[]; maxHr: number | null; split: ZoneEdges; restHr: number; method: HrMethod }) {
  const t = useT()
  const paces = splits.map((split) => split.pace)
  const min = Math.min(...paces)
  const max = Math.max(...paces)
  const pad = Math.max(6, (max - min) * 0.6)
  return (
    <ChartFrame label={t('Pace by split')}>
      {(full) => (
    <div className={full ? 'h-full rounded-xl bg-breeze/70' : 'mt-3 rounded-xl bg-breeze/70'} style={full ? undefined : { height: Math.max(168, splits.length * 32) }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={splits} layout="vertical" margin={{ top: 8, right: 16, left: 0, bottom: 0 }} barCategoryGap="28%">
          <CartesianGrid horizontal={false} stroke={GRID} />
          <XAxis
            type="number"
            domain={[Math.max(120, min - pad), max + pad]}
            tick={TICK}
            tickLine={false}
            axisLine={false}
            tickFormatter={(value: number) => formatPace(value)}
          />
          <YAxis type="category" dataKey="label" width={36} tick={TICK} tickLine={false} axisLine={false} />
          <ChartTooltip content={SplitTip} cursor={{ fill: 'rgba(255,255,255,0.04)' }} />
          <Bar dataKey="pace" radius={[0, 3, 3, 0]} isAnimationActive={false} maxBarSize={18}>
            {splits.map((item) => (
              <Cell key={item.label} fill={splitColor(item.hr, maxHr, split, restHr, method)} fillOpacity={item.partial ? 0.45 : 1} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
      )}
    </ChartFrame>
  )
}

function SplitTip({ active, payload }: TooltipContentProps) {
  const split = payload?.[0]?.payload as DistanceSplit | undefined
  if (!active || !split) return null
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs shadow-lg">
      <p className="text-slate-400">
        {split.label} km{split.partial ? ` · ${tr('partial')}` : ''}
      </p>
      <p className="mt-1 font-medium text-slate-900">
        {formatPace(split.pace)} /km{split.hr === null ? '' : ` · ${Math.round(split.hr)} bpm`}
      </p>
    </div>
  )
}
