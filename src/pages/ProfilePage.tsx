import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Area, CartesianGrid, ComposedChart, Line, ReferenceArea, ResponsiveContainer, XAxis, YAxis } from 'recharts'
import type { TooltipContentProps } from 'recharts'
import {
  BAND_IQR,
  BAND_IQR_OPACITY,
  CROSSHAIR,
  GRID,
  GRID_DASH,
  LINE_BEFORE,
  LINE_BEFORE_THIN,
  LINE_NOW,
  LINE_NOW_THIN,
  SAMPLE_BAR,
  TICK,
  ZOOM_WASH,
} from '../components/chartChrome'
import { PAGE_BOX, PAGE_TOOLS } from '../components/layout'
import { SkyPillSubtabs } from '../components/SkyPillSubtabs'
import { ChartFrame, ChartTooltip, svgLocalPoint } from '../components/ChartFrame'
import { ChartNote } from '../components/ChartNote'
import { Segment } from '../components/Segment'
import { SpeedProfile } from './SpeedProfile'
import { SwimProfile } from './SwimProfile'
import { formatDuration } from '../lib/format'
import { getLang, num, t, useT, type Key } from '../lib/i18n'
import { ZONE_BANDS, type ZoneStyle } from '../lib/load'
import { useActivities } from '../lib/activities'
import type { HrMethod, ZoneEdges } from '../lib/intensity'
import type { Activity } from '../types'
import { PACE_SOLID_SEC, buildHrBins, buildPaceCost, paceRows, paceWindows, zoneSlices, type HrBin, type PaceCompare, type PaceCost, type PaceRow, type PaceSpan, type ZoneSlice } from '../lib/physiology'

type ProfileTab = 'physiology' | 'speed' | 'swim'
type ChartId = 'pace' | 'hr'

const TABS: { id: ProfileTab; label: Key }[] = [
  { id: 'physiology', label: 'Physiology' },
  { id: 'speed', label: 'Speed' },
  { id: 'swim', label: 'Swim' },
]

export function ProfilePage({ maxHr, restHr, method, zones }: { maxHr: number; restHr: number; method: HrMethod; zones: ZoneEdges }) {
  const { ready, activities } = useActivities()
  const t = useT()
  const [tab, setTab] = useState<ProfileTab>('physiology')

  return (
    <div className={`${PAGE_BOX} flex flex-col pb-16 pt-5 sm:pt-6`}>
      <div className={PAGE_TOOLS}>
        <SkyPillSubtabs
          label={t('Profile')}
          value={tab}
          onChange={setTab}
          options={TABS.map((item) => ({ id: item.id, label: t(item.label) }))}
        />
      </div>
      {tab === 'physiology' ? <Physiology ready={ready} activities={activities} maxHr={maxHr} restHr={restHr} method={method} zones={zones} /> : null}
      {tab === 'speed' ? <SpeedProfile ready={ready} activities={activities} /> : null}
      {tab === 'swim' ? <SwimProfile ready={ready} activities={activities} /> : null}
    </div>
  )
}

function Physiology({
  ready,
  activities,
  maxHr,
  restHr,
  method,
  zones,
}: {
  ready: boolean
  activities: ReturnType<typeof useActivities>['activities']
  maxHr: number
  restHr: number
  method: HrMethod
  zones: ZoneEdges
}) {
  const t = useT()
  const lang = getLang()
  const [front, setFront] = useState<ChartId>('pace')
  const [style, setStyle] = useState<ZoneStyle>('5')
  const [span, setSpan] = useState<PaceSpan>('1y')
  const [compare, setCompare] = useState<PaceCompare>('year')
  const [year, setYear] = useState(() => new Date().getFullYear() - 1)
  const [allSpeeds, setAllSpeeds] = useState(false)
  const years = useMemo(() => {
    const today = new Date().getFullYear()
    let earliest = today
    for (const activity of activities) {
      const value = new Date(activity.date).getFullYear()
      if (value < earliest) earliest = value
    }
    const list: number[] = []
    for (let value = today - 1; value >= Math.min(earliest, today - 1); value -= 1) list.push(value)
    return list
  }, [activities])
  const windows = useMemo(() => paceWindows(span, compare, Date.now(), year), [span, compare, year])
  const pace = useMemo(() => (ready ? buildPaceCost(activitiesIn(activities, windows.start, windows.end)) : null), [ready, activities, windows])
  const prior = useMemo(() => (ready ? buildPaceCost(activitiesIn(activities, windows.compareStart, windows.compareEnd)) : null), [ready, activities, windows])
  const bins = useMemo(() => (ready ? buildHrBins(activities) : []), [ready, activities])
  // The zone names are translated when the slices are built, so they follow the language.
  const slices = useMemo(() => zoneSlices(bins, style, maxHr, restHr, zones, method), [bins, style, maxHr, restHr, zones, method, lang])
  const swap = () => setFront((current) => (current === 'pace' ? 'hr' : 'pace'))

  if (!ready || !pace || !prior) return <p className="py-10 text-sm text-slate-500">{t('Loading saved sessions…')}</p>

  const paceCard = (compact = false) => (
    <PaceCard
      model={pace}
      prior={prior}
      span={span}
      compare={compare}
      year={year}
      years={years}
      allSpeeds={allSpeeds}
      onSpan={compact ? undefined : setSpan}
      onCompare={compact ? undefined : setCompare}
      onYear={compact ? undefined : setYear}
      onAllSpeeds={compact ? undefined : setAllSpeeds}
      compact={compact}
    />
  )

  return (
    <div className="grid items-start gap-4 pt-4 lg:grid-cols-[minmax(0,1fr)_17rem]">
      <div className="min-w-0">
        {front === 'pace' ? paceCard() : <HrCard bins={bins} slices={slices} style={style} method={method} onStyle={setStyle} />}
      </div>
      <div className="relative min-w-0 rounded-[18px] border border-slate-200/80 bg-white shadow-[0_3px_12px_rgba(14,165,233,0.06)] p-3 hover:border-sky-300">
        <button
          type="button"
          onClick={swap}
          aria-label={front === 'pace' ? t('Show heart-rate time as the main chart') : t('Show pace cost as the main chart')}
          className="absolute inset-0 z-0 rounded-xl"
        />
        <div className="pointer-events-none relative z-10">
          {front === 'pace' ? <HrCard bins={bins} slices={slices} style={style} method={method} compact /> : paceCard(true)}
        </div>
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

function PaceCard({
  model,
  prior,
  span,
  compare,
  year,
  years,
  allSpeeds,
  onSpan,
  onCompare,
  onYear,
  onAllSpeeds,
  compact = false,
}: {
  model: PaceCost
  prior: PaceCost
  span: PaceSpan
  compare: PaceCompare
  year: number
  years: number[]
  allSpeeds: boolean
  onSpan?: (span: PaceSpan) => void
  onCompare?: (compare: PaceCompare) => void
  onYear?: (year: number) => void
  onAllSpeeds?: (all: boolean) => void
  compact?: boolean
}) {
  const t = useT()
  const rows = useMemo(() => paceRows(model.points, prior.points, allSpeeds), [model, prior, allSpeeds])
  const [zoom, setZoom] = useState<[number, number] | null>(null)
  const [band, setBand] = useState<[number, number] | null>(null)
  const [coarse, setCoarse] = useState(false)
  const anchor = useRef<number | null>(null)
  const edge = useRef<number | null>(null)
  useEffect(() => setCoarse(window.matchMedia('(pointer: coarse)').matches), [])
  const scope = `${span}:${compare}:${year}:${allSpeeds}`
  const scopeSeen = useRef(scope)
  if (scopeSeen.current !== scope) {
    scopeSeen.current = scope
    if (zoom) setZoom(null)
  }
  const view = zoom ? rows.filter((point) => point.speed >= zoom[0] && point.speed <= zoom[1]) : rows
  const hrSource = view.length ? view : rows
  const shownLo = hrSource[0]?.speed ?? 0
  const shownHi = hrSource[hrSource.length - 1]?.speed ?? 1
  const domain: [number, number] = shownHi > shownLo ? [shownLo, shownHi] : [shownLo - 0.5, shownHi + 0.5]
  const hrSpan = hrSource.flatMap((point) => [point.p25, point.p25 !== null && point.iqr !== null ? point.p25 + point.iqr : null, point.median, point.medianThin, point.before, point.beforeThin]).filter((value): value is number => value !== null)
  const step = zoom ? 2 : 4
  const yDomain: [number, number] = hrSpan.length
    ? [Math.max(40, Math.floor((Math.min(...hrSpan) - step) / step) * step), Math.ceil((Math.max(...hrSpan) + step) / step) * step]
    : [40, 200]
  const speedAt = (index: number | string | null | undefined): number | null => {
    const at = typeof index === 'number' ? index : Number(index)
    if (!Number.isInteger(at) || at < 0 || at >= hrSource.length) return null
    return hrSource[at].speed
  }
  const begin = (state: { activeTooltipIndex?: number | string | null }) => {
    if (compact) return
    const speed = speedAt(state.activeTooltipIndex)
    if (speed === null) return
    anchor.current = speed
    edge.current = speed
    setBand([speed, speed])
  }
  const move = (state: { activeTooltipIndex?: number | string | null }) => {
    if (anchor.current === null) return
    const speed = speedAt(state.activeTooltipIndex)
    if (speed === null) return
    edge.current = speed
    setBand([anchor.current, speed])
  }
  const end = () => {
    const start = anchor.current
    const finish = edge.current
    anchor.current = null
    edge.current = null
    if (start === null) return
    setBand(null)
    if (finish === null || Math.abs(finish - start) < 0.5) return
    setZoom([Math.min(start, finish), Math.max(start, finish)])
  }
  const count = formatDuration(model.used)
  const compareLabel = compare === 'year' ? t('same days last year') : compare === 'custom' ? t('same days in {year}', { year }) : span === '1y' ? t('previous year') : t('previous 90 days')
  const summaryParams = { compare: compareLabel, count, bands: model.bands }
  const maxN = Math.max(1, ...hrSource.map((row) => row.n))
  const hasBefore = rows.some((row) => row.before !== null || row.beforeThin !== null)

  return (
    <section className={compact ? '' : 'rounded-[18px] border border-slate-200/80 bg-white shadow-[0_3px_12px_rgba(14,165,233,0.06)] p-4'}>
      <div className="flex items-start justify-between gap-3">
        <h2 className={`${compact ? 'text-xs' : 'text-sm'} font-medium`}>{t('What does your pace cost, in beats?')}</h2>
        <ChartNote label={t('How pace cost is built')} align="right">
            <ul className="space-y-1.5">
              <li>{t('Runs only. Each session is stored as at most 360 evenly spaced points. A point stands for the seconds until the next one, so a long run outweighs a short one. A gap over 3 minutes is dropped.')}</li>
              <li>{t('Heart rate outside 40–230 bpm is dropped. A pace slower than 15:00/km or faster than 2:20/km is dropped.')}</li>
              <li>{t('Points fall into 0.25 km/h bins. The line is the time-weighted median. The band is the 25th to 75th percentile of those same weights.')}</li>
              <li>{t('One run is scaled until it is at most a quarter of the time in that bin. The sample count stays the raw number of points.')}</li>
              <li>{t('A pace is drawn only when this period has at least 20 samples and both periods have at least 3 different runs. Under 60 seconds the line fades and the band stays off.')}</li>
              <li>{t('Slower than 8:00/km, and the thin fast tail, stay off unless All speeds is on.')}</li>
              <li>{t('The beats-per-km/h figure fits bins with at least 60 seconds, weighted by raw time, so a long run can still pull it after the quarter cap.')}</li>
              <li>{t('Zoom: drag a pace range. On touch, pinch to zoom and double-tap to reset.')}</li>
              <li>{t('No correction for hills, heat, or fatigue. A session with no FIT file is missing.')}</li>
            </ul>
          </ChartNote>
      </div>
      {!compact ? (
        <p className="mt-1 text-xs text-slate-400">
          {span === '1y' ? t('Last year · {compare} · {count} · {bands} bands', summaryParams) : t('Last 90 days · {compare} · {count} · {bands} bands', summaryParams)}
          {model.slope === null ? '' : ` · ${formatSlope(model.slope)}`}
        </p>
      ) : null}
      {!compact && onSpan && onCompare && onYear && onAllSpeeds ? (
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
            aria-pressed={allSpeeds}
            onClick={() => onAllSpeeds(!allSpeeds)}
            className={`rounded px-2.5 py-1.5 text-xs ${allSpeeds ? 'bg-sky-100 text-slate-900' : 'text-slate-500'}`}
          >
            {t('All speeds')}
          </button>
          {zoom ? (
            <button type="button" onClick={() => setZoom(null)} className="rounded px-2.5 py-1.5 text-xs text-slate-700">
              {t('Reset zoom')}
            </button>
          ) : null}
        </div>
      ) : null}
      {model.points.length === 0 ? <p className="mt-6 text-sm text-slate-400">{t('No speed and heart-rate samples in this period.')}</p> : null}
      {model.points.length > 0 && rows.length === 0 ? <p className="mt-6 text-sm text-slate-400">{t('No pace has 20 samples and 3 runs on both sides.')}</p> : null}
      {rows.length > 0 && compact ? (
        <PaceChart compact hrSource={hrSource} domain={domain} yDomain={yDomain} band={band} className="mt-2 h-36 overflow-hidden" />
      ) : null}
      {rows.length > 0 && !compact ? (
        <ChartFrame label={t('What does your pace cost, in beats?')}>
          {(full) => (
            <PaceZoom
              full={full}
              coarse={coarse}
              domain={domain}
              rows={rows}
              zoom={zoom}
              setZoom={setZoom}
              setBand={setBand}
            >
              <PaceChart
                hrSource={hrSource}
                domain={domain}
                yDomain={yDomain}
                band={band}
                coarse={coarse}
                begin={begin}
                move={move}
                end={end}
                onReset={() => setZoom(null)}
                className={full ? 'min-h-0 flex-1 overflow-hidden' : 'mt-4 h-[260px] cursor-crosshair select-none overflow-hidden sm:h-[360px]'}
              />
              <SampleBars rows={hrSource} maxN={maxN} />
            </PaceZoom>
          )}
        </ChartFrame>
      ) : null}
      {!compact && rows.length > 0 ? (
        <>
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-xs text-slate-500">
            <span className="flex items-center gap-2"><span className="h-0.5 w-4 rounded-full" style={{ background: LINE_NOW }} />{span === '1y' ? t('This year') : t('This 90 days')}</span>
            <span className="flex items-center gap-2"><span className="h-2.5 w-4 rounded-sm" style={{ background: BAND_IQR, opacity: 0.85 }} />{t('25th–75th')}</span>
            {hasBefore ? (
              <span className="flex items-center gap-2"><span className="w-4 border-t border-dashed" style={{ borderColor: LINE_BEFORE }} />{compare === 'custom' ? String(year) : compare === 'year' ? t('Last year') : t('Previous')}</span>
            ) : null}
            <span className="ml-auto text-slate-400">{t('Pace on top · km/h below')}</span>
          </div>
        </>
      ) : null}
    </section>
  )
}

function PaceZoom({
  full,
  coarse,
  domain,
  rows,
  setZoom,
  setBand,
  children,
}: {
  full: boolean
  coarse: boolean
  domain: [number, number]
  rows: PaceRow[]
  zoom: [number, number] | null
  setZoom: (zoom: [number, number] | null) => void
  setBand: (band: [number, number] | null) => void
  children: ReactNode
}) {
  const boxRef = useRef<HTMLDivElement>(null)
  const domainRef = useRef(domain)
  const rowsRef = useRef(rows)
  domainRef.current = domain
  rowsRef.current = rows

  useEffect(() => {
    const el = boxRef.current
    if (!el || !coarse) return
    let pinch: { dist: number; lo: number; hi: number; anchor: number } | null = null
    let lastTap = 0

    const speedAt = (clientX: number, clientY: number) => {
      const local = svgLocalPoint(el, clientX, clientY)
      const grid = el.querySelector('.recharts-cartesian-grid')
      if (!local || !grid || !('getBBox' in grid)) return null
      const box = (grid as SVGGraphicsElement).getBBox()
      if (box.width <= 0) return null
      const t = (local.x - box.x) / box.width
      if (t < -0.08 || t > 1.08) return null
      const [lo, hi] = domainRef.current
      return lo + Math.min(1, Math.max(0, t)) * (hi - lo)
    }

    const start = (event: TouchEvent) => {
      if (event.touches.length < 2) return
      const a = speedAt(event.touches[0].clientX, event.touches[0].clientY)
      const b = speedAt(event.touches[1].clientX, event.touches[1].clientY)
      if (a === null || b === null) return
      const [lo, hi] = domainRef.current
      pinch = {
        dist: Math.hypot(event.touches[0].clientX - event.touches[1].clientX, event.touches[0].clientY - event.touches[1].clientY),
        lo,
        hi,
        anchor: (a + b) / 2,
      }
    }

    const move = (event: TouchEvent) => {
      if (event.touches.length < 2 || !pinch) return
      event.preventDefault()
      const dist = Math.hypot(event.touches[0].clientX - event.touches[1].clientX, event.touches[0].clientY - event.touches[1].clientY)
      if (dist < 12) return
      const all = rowsRef.current
      const fullLo = all[0]?.speed ?? pinch.lo
      const fullHi = all[all.length - 1]?.speed ?? pinch.hi
      const span = Math.max(1, (pinch.hi - pinch.lo) * (pinch.dist / dist))
      if (span >= (fullHi - fullLo) * 0.98) {
        setZoom(null)
        return
      }
      let lo = pinch.anchor - span / 2
      let hi = lo + span
      if (lo < fullLo) {
        lo = fullLo
        hi = fullLo + span
      }
      if (hi > fullHi) {
        hi = fullHi
        lo = fullHi - span
      }
      setZoom([lo, hi])
    }

    const end = (event: TouchEvent) => {
      if (event.touches.length >= 2) return
      if (pinch) {
        pinch = null
        setBand(null)
        return
      }
      if (event.changedTouches.length !== 1) return
      const now = Date.now()
      if (now - lastTap < 300) setZoom(null)
      lastTap = now
    }

    el.addEventListener('touchstart', start, { capture: true, passive: true })
    el.addEventListener('touchmove', move, { capture: true, passive: false })
    el.addEventListener('touchend', end, { capture: true })
    el.addEventListener('touchcancel', end, { capture: true })
    return () => {
      el.removeEventListener('touchstart', start, true)
      el.removeEventListener('touchmove', move, true)
      el.removeEventListener('touchend', end, true)
      el.removeEventListener('touchcancel', end, true)
    }
  }, [coarse, setBand, setZoom])

  return (
    <div ref={boxRef} className={full ? 'flex h-full touch-pan-y flex-col' : 'touch-pan-y'}>
      {children}
    </div>
  )
}

function PaceChart({
  compact = false,
  coarse = false,
  hrSource,
  domain,
  yDomain,
  band,
  begin,
  move,
  end,
  onReset,
  className,
}: {
  compact?: boolean
  coarse?: boolean
  hrSource: PaceRow[]
  domain: [number, number]
  yDomain: [number, number]
  band: [number, number] | null
  begin?: (state: { activeTooltipIndex?: number | string | null }) => void
  move?: (state: { activeTooltipIndex?: number | string | null }) => void
  end?: () => void
  onReset?: () => void
  className: string
}) {
  const t = useT()
  return (
    <div role="group" aria-label={t('Pace cost chart')} className={className}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart
          data={hrSource}
          margin={{ top: compact ? 4 : 16, right: 8, left: 0, bottom: 0 }}
          {...(coarse
            ? {}
            : {
                onMouseDown: begin,
                onMouseMove: move,
                onMouseUp: end,
                onMouseLeave: end,
                onDoubleClick: onReset,
              })}
        >
          <CartesianGrid vertical={false} stroke={GRID} strokeDasharray={GRID_DASH} />
          {compact ? null : (
            <XAxis xAxisId="pace" dataKey="speed" type="number" domain={domain} allowDataOverflow orientation="top" tick={TICK} tickLine={false} axisLine={false} minTickGap={28} tickFormatter={(value: number) => paceLabel(value)} />
          )}
          <XAxis xAxisId="speed" dataKey="speed" type="number" domain={domain} allowDataOverflow tick={TICK} tickLine={false} axisLine={false} minTickGap={28} tickFormatter={(value: number) => num(value, 1)} />
          <YAxis width={36} domain={yDomain} allowDataOverflow tick={TICK} tickLine={false} axisLine={false} tickFormatter={(value: number) => `${Math.round(value)}`} />
          {compact ? null : <ChartTooltip axisId="speed" content={(props) => <PaceTip {...props} />} cursor={CROSSHAIR} />}
          {band && band[0] !== band[1] ? (
            <ReferenceArea xAxisId="speed" x1={Math.min(band[0], band[1])} x2={Math.max(band[0], band[1])} fill={ZOOM_WASH} stroke="none" />
          ) : null}
          <Area xAxisId="speed" dataKey="p25" stackId="band" stroke="none" fill="transparent" connectNulls={false} isAnimationActive={false} legendType="none" tooltipType="none" />
          <Area xAxisId="speed" dataKey="iqr" stackId="band" stroke="none" fill={BAND_IQR} fillOpacity={BAND_IQR_OPACITY} connectNulls={false} isAnimationActive={false} legendType="none" tooltipType="none" />
          <Line xAxisId="speed" type="monotone" dataKey="beforeThin" stroke={LINE_BEFORE_THIN} strokeWidth={1} strokeDasharray="3 3" dot={false} activeDot={false} connectNulls={false} isAnimationActive={false} />
          <Line xAxisId="speed" type="monotone" dataKey="before" stroke={LINE_BEFORE} strokeWidth={1.5} strokeDasharray="4 3" dot={false} activeDot={false} connectNulls={false} isAnimationActive={false} />
          <Line xAxisId="speed" type="monotone" dataKey="medianThin" stroke={LINE_NOW_THIN} strokeWidth={1.5} dot={false} activeDot={false} connectNulls={false} isAnimationActive={false} />
          <Line xAxisId="speed" type="monotone" dataKey="median" stroke={LINE_NOW} strokeWidth={2.25} dot={false} activeDot={{ r: 4, fill: LINE_NOW, stroke: '#fff', strokeWidth: 2 }} connectNulls={false} isAnimationActive={false} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  )
}

function SampleBars({ rows, maxN }: { rows: PaceRow[]; maxN: number }) {
  return (
    <div className="mt-1 flex h-4 items-end gap-px" style={{ marginLeft: 36, marginRight: 8 }} aria-hidden>
      {rows.map((row) => (
        <span
          key={row.speed}
          className="min-w-0 flex-1 rounded-t-[3px]"
          style={{
            height: row.n > 0 ? `${Math.max(12, Math.round(Math.sqrt(row.n / maxN) * 100))}%` : 0,
            background: SAMPLE_BAR,
            opacity: row.n >= PACE_SOLID_SEC ? 0.85 : 0.28,
          }}
        />
      ))}
    </div>
  )
}

function HrCard({
  bins,
  slices,
  style,
  method,
  onStyle,
  compact = false,
}: {
  bins: HrBin[]
  slices: ZoneSlice[]
  style: ZoneStyle
  method: HrMethod
  onStyle?: (style: ZoneStyle) => void
  compact?: boolean
}) {
  const t = useT()
  const total = slices.reduce((sum, slice) => sum + slice.seconds, 0)
  const rows = useMemo(() => hrRows(bins, slices), [bins, slices])
  const lo = bins[0]?.hr ?? 0
  const hi = bins.length ? bins[bins.length - 1].hr + 2 : 1

  return (
    <section className={compact ? '' : 'rounded-[18px] border border-slate-200/80 bg-white shadow-[0_3px_12px_rgba(14,165,233,0.06)] p-4'}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <h2 className={`${compact ? 'text-xs' : 'text-sm'} font-medium`}>{t('Time at each heart rate')}</h2>
            <ChartNote label={t('How heart-rate time is built')}>
                <ul className="space-y-1.5">
                  <li>{t('All runs, not the period on the pace chart. Same 360-point streams. Time is the gap to the next sample. A gap over 3 minutes is dropped.')}</li>
                  <li>{t('Both ends of a gap must be 40–230 bpm. Each bin is 2 bpm wide.')}</li>
                  <li>
                    {method === 'karvonen'
                      ? t('Zones use heart-rate reserve: rest plus your percents of (max − rest). Rest stays at least 30 bpm under max. Three zones fold five: 1–2 easy, 3 medium, 4–5 hard.')
                      : t('Zones are a percent of max heart rate. Three zones fold five: 1–2 easy, 3 medium, 4–5 hard.')}
                  </li>
                  <li>{t('There is no per-run cap and no minimum sample count. A session with no FIT file is missing. The CSV average heart rate is not used.')}</li>
                </ul>
              </ChartNote>
          </div>
          {!compact ? <p className="mt-1 text-xs text-slate-400">{t('All running history · 2 bpm bins · {basis}', { basis: method === 'karvonen' ? 'FCR' : '% max' })}</p> : null}
        </div>
        {!compact && onStyle ? (
          <Segment
            label={t('Zone grouping')}
            value={style}
            options={[
              { id: '5', label: t('5 zones') },
              { id: '3', label: t('3 zones') },
            ]}
            onChange={onStyle}
          />
        ) : null}
      </div>
      {total <= 0 ? <p className="mt-6 text-sm text-slate-400">{t('No heart-rate samples in running sessions.')}</p> : null}
      {total > 0 && compact ? (
        <div className="mt-2 h-36">
          <HrChart rows={rows} slices={slices} style={style} lo={lo} hi={hi} />
        </div>
      ) : null}
      {total > 0 && !compact ? (
        <ChartFrame label={t('Time at each heart rate')}>
          {(full) => (
            <div className={full ? 'h-full' : 'mt-4 h-[260px] sm:h-[360px]'}>
              <HrChart rows={rows} slices={slices} style={style} lo={lo} hi={hi} tip />
            </div>
          )}
        </ChartFrame>
      ) : null}
      {!compact && total > 0 ? (
        <ul className="mt-3 space-y-1">
          {slices.map((slice) => {
            const percent = Math.round((slice.seconds / total) * 100)
            return (
              <li key={slice.key} className="flex items-center gap-2 text-xs text-slate-600">
                <span className="h-2.5 w-2.5 rounded-sm" style={{ background: slice.color }} />
                <span className="w-16 font-semibold">{slice.label}</span>
                <span className="w-28 text-slate-400">{rangeLabel(slice)}</span>
                <span className="tabular-nums text-slate-900">{formatDuration(slice.seconds)}</span>
                <span className="text-slate-400">{t('{percent}%', { percent })}</span>
              </li>
            )
          })}
        </ul>
      ) : null}
    </section>
  )
}

function HrChart({ rows, slices, style, lo, hi, tip = false }: { rows: Record<string, number | null>[]; slices: ZoneSlice[]; style: ZoneStyle; lo: number; hi: number; tip?: boolean }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <ComposedChart data={rows} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke={GRID} strokeDasharray={GRID_DASH} />
        <XAxis dataKey="hr" type="number" domain={[lo, hi]} tick={TICK} tickLine={false} axisLine={false} minTickGap={24} />
        <YAxis width={40} domain={[0, 'auto']} tick={TICK} tickLine={false} axisLine={false} tickFormatter={(value: number) => formatTimeTick(value)} />
        {tip ? <ChartTooltip content={(props) => <HrTip {...props} />} cursor={CROSSHAIR} /> : null}
        {slices.map((slice) => {
          const from = Math.max(slice.from ?? lo, lo)
          const to = Math.min(slice.to ?? hi, hi)
          if (to <= from) return null
          return <ReferenceArea key={slice.key} x1={from} x2={to} fill={slice.color} fillOpacity={0.08} stroke="none" />
        })}
        {ZONE_BANDS[style].map((band) => (
          <Area key={band.key} dataKey={band.key} type="monotone" stroke={band.color} fill={band.color} fillOpacity={0.22} strokeWidth={2} connectNulls={false} isAnimationActive={false} dot={false} activeDot={{ r: 3.5, stroke: '#fff', strokeWidth: 2 }} />
        ))}
      </ComposedChart>
    </ResponsiveContainer>
  )
}

function hrRows(bins: HrBin[], slices: ZoneSlice[]) {
  return bins.map((bin, index) => {
    const row: Record<string, number | null> = { hr: bin.hr, seconds: bin.seconds }
    for (const slice of slices) row[slice.key] = null
    const key = sliceKeyAt(bin.hr + 1, slices)
    if (key) row[key] = bin.seconds
    if (index > 0) {
      const previous = sliceKeyAt(bins[index - 1].hr + 1, slices)
      if (previous && previous !== key) row[previous] = row.seconds
    }
    return row
  })
}

function sliceKeyAt(hr: number, slices: ZoneSlice[]): string {
  for (const slice of slices) {
    if ((slice.from === null || hr >= slice.from) && (slice.to === null || hr < slice.to)) return slice.key
  }
  return slices[slices.length - 1]?.key ?? ''
}

function rangeLabel(slice: ZoneSlice): string {
  const from = slice.from === null ? null : Math.round(slice.from)
  const to = slice.to === null ? null : Math.round(slice.to)
  if (from === null && to !== null) return t('under {bpm} bpm', { bpm: to })
  if (from !== null && to === null) return `${from}+\u00a0bpm`
  if (from !== null && to !== null) return `${from}–${to}\u00a0bpm`
  return ''
}

function paceLabel(kmh: number): string {
  if (!Number.isFinite(kmh) || kmh <= 0) return ''
  const sec = Math.round(3600 / kmh)
  const minutes = Math.floor(sec / 60)
  return `${minutes}:${String(sec % 60).padStart(2, '0')}`
}

function formatSlope(slope: number): string {
  const shown = num(Math.abs(slope), Math.abs(slope) >= 10 ? 0 : 1)
  return t('{slope} bpm per km/h', { slope: `${slope > 0 ? '+' : '−'}${shown}` })
}

function formatTimeTick(seconds: number): string {
  if (seconds >= 3600) return t('{n}h', { n: Math.round(seconds / 3600) })
  if (seconds >= 60) return t('{n}m', { n: Math.round(seconds / 60) })
  return t('{n}s', { n: Math.round(seconds) })
}

function PaceTip({ active, payload }: TooltipContentProps) {
  const t = useT()
  const row = payload?.[0]?.payload as PaceRow | undefined
  if (!active || !row) return null
  const now = row.median ?? row.medianThin
  const before = row.before ?? row.beforeThin
  if (now === null && before === null) return null
  const pace = paceLabel(row.speed)
  let line = ''
  if (now !== null && before !== null) {
    line = t('At {pace}/km: today {now} bpm · old {before} bpm.', {
      pace,
      now: Math.round(now),
      before: Math.round(before),
    })
  } else if (now !== null) line = t('At {pace}/km: {bpm} bpm.', { pace, bpm: Math.round(now) })
  else if (before !== null) line = t('At {pace}/km: {bpm} bpm before.', { pace, bpm: Math.round(before) })
  return (
    <div className="rounded-lg border border-slate-200 bg-white/95 backdrop-blur-md px-3 py-2 text-xs shadow-lg">
      <p className="font-medium text-slate-900">{line}</p>
      <p className="mt-1 text-slate-400">{t('{now} samples now · {before} before', { now: num(row.samples), before: num(row.beforeSamples) })}</p>
    </div>
  )
}

function HrTip({ active, payload }: TooltipContentProps) {
  const row = payload?.[0]?.payload as { hr?: number; seconds?: number } | undefined
  if (!active || !row || row.hr === undefined || !row.seconds) return null
  return (
    <div className="rounded-lg border border-slate-200 bg-white/95 backdrop-blur-md px-3 py-2 text-xs shadow-lg">
      <p className="text-slate-400">{row.hr}–{row.hr + 2}{'\u00a0'}bpm</p>
      <p className="mt-1 font-medium text-slate-900">{formatDuration(row.seconds)}</p>
    </div>
  )
}
