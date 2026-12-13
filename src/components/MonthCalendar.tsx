import { useEffect, useId, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode, type TouchEvent } from 'react'
import { ContextMenu, menuPoint } from './ContextMenu'
import { SportIcon } from './SportIcon'
import type { DayCell, MonthCalendar as MonthModel } from '../lib/calendar'
import { HARD_SHARE, MEDIUM_SHARE } from '../lib/intensity'
import { SPORTS, SPORT_LABEL } from '../lib/format'
import { useT, weekdayName } from '../lib/i18n'
import type { Sport } from '../types'

/** A horizontal swipe changes the month when it is at least this long, and clearly more sideways than vertical. */
const SWIPE_MIN_PX = 56

type MonthCalendarProps = {
  model: MonthModel
  sports: Set<Sport>
  onToggleSport: (sport: Sport) => void
  selectedKey: string | null
  actions?: ReactNode
  /** Detail panel aligned with the calendar board (not the month title). */
  rail?: ReactNode
  onPrev: () => void
  onNext: () => void
  onToday: () => void
  onSelectDay: (day: DayCell) => void
  /** Opens the strength session editor for this calendar day. */
  onAddStrength?: (day: DayCell) => void
}

export function MonthCalendar({ model, sports, onToggleSport, selectedKey, actions, rail, onPrev, onNext, onToday, onSelectDay, onAddStrength }: MonthCalendarProps) {
  const t = useT()
  const [showTotals, setShowTotals] = useState(loadWeekTotals)
  const toggleTotals = () => {
    setShowTotals((current) => {
      const next = !current
      saveWeekTotals(next)
      return next
    })
  }
  // Direction of the last month change, so the weeks slide in from the matching side.
  const [slide, setSlide] = useState<'next' | 'prev' | null>(null)
  const goPrev = () => {
    setSlide('prev')
    onPrev()
  }
  const goNext = () => {
    setSlide('next')
    onNext()
  }
  const goToday = () => {
    setSlide(null)
    onToday()
  }
  const touchStart = useRef<{ x: number; y: number } | null>(null)
  const onTouchStart = (event: TouchEvent) => {
    const touch = event.touches[0]
    touchStart.current = event.touches.length === 1 && touch ? { x: touch.clientX, y: touch.clientY } : null
  }
  const onTouchEnd = (event: TouchEvent) => {
    const start = touchStart.current
    const touch = event.changedTouches[0]
    touchStart.current = null
    if (!start || !touch) return
    const dx = touch.clientX - start.x
    const dy = touch.clientY - start.y
    if (Math.abs(dx) < SWIPE_MIN_PX || Math.abs(dx) < Math.abs(dy) * 1.5) return
    // Swiping left brings the next month, swiping right the previous one.
    if (dx < 0) goNext()
    else goPrev()
  }

  // "November 2026": the year is shown softer than the month.
  const titleParts = /^(.*\S)\s+(\d{4})$/.exec(model.title)
  const monthName = titleParts ? titleParts[1] : model.title
  const year = titleParts ? titleParts[2] : ''
  return (
    <div className="flex flex-col gap-4 sm:gap-7">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 sm:items-end sm:gap-5">
        <h1 className="font-display text-2xl font-semibold leading-none tracking-tight sm:text-[44px]">
          {monthName}
          {year ? <span className="ml-2 font-medium text-slate-400">{year}</span> : null}
        </h1>
        <div className="flex items-center gap-2">
          {actions}
          <div role="group" aria-label={t('Change month')} className="flex items-center rounded-full border border-slate-200 bg-slate-50 p-0.5">
            <button type="button" className="cal-btn grid h-9 w-9 place-items-center rounded-full p-0 text-slate-700 sm:h-11 sm:w-11" onClick={goPrev} aria-label={t('Previous month')}>
              <Chevron direction="left" />
            </button>
            <button type="button" className="cal-btn h-9 rounded-full px-2.5 text-sm font-semibold text-slate-700 sm:h-11 sm:px-5" onClick={goToday}>
              {t('Today')}
            </button>
            <button type="button" className="cal-btn grid h-9 w-9 place-items-center rounded-full p-0 text-slate-700 sm:h-11 sm:w-11" onClick={goNext} aria-label={t('Next month')}>
              <Chevron direction="right" />
            </button>
          </div>
        </div>
      </div>

      <dl className="flex flex-wrap items-baseline justify-center gap-x-6 gap-y-3 text-center sm:justify-start sm:text-left">
        {model.tiles.map((tile) => (
          <div key={tile.label} className="flex flex-col">
            <dt className="text-[10px] uppercase tracking-[0.12em] text-slate-400">{tile.label}</dt>
            <dd className="cal-num text-base font-semibold tabular-nums">
              {tile.value}
              {tile.unit ? ` ${tile.unit}` : ''}
            </dd>
          </div>
        ))}
      </dl>

      <div className={rail ? 'home-layout' : undefined}>
        <div
          onTouchStart={onTouchStart}
          onTouchEnd={onTouchEnd}
          onTouchCancel={() => (touchStart.current = null)}
          className={`cal-board cal-pad touch-pan-y flex flex-col gap-3 rounded-[18px] border border-slate-200/80 bg-white p-[22px] shadow-sky-sm sm:gap-[18px] ${showTotals ? '' : 'is-totals-hidden'}`}
        >
          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              aria-pressed={showTotals}
              onClick={toggleTotals}
              title={t('Weeks run Monday to Sunday. Week totals include days from neighbouring months. Month totals do not.')}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors duration-[180ms] ${
                showTotals
                  ? 'border-sky-200 bg-sky-50 text-sky-700 shadow-sm'
                  : 'border-slate-200 bg-white text-slate-500 hover:border-sky-200 hover:text-sky-600'
              }`}
            >
              {showTotals ? <ChipCheck /> : <ChipDot />}
              {t('Week totals')}
            </button>
            <SportFilter sports={sports} onToggle={onToggleSport} />
          </div>

          <div className="cal-weekhead">
            <div className="cal-days">
              {Array.from({ length: 7 }, (_, index) => weekdayName(index, 'short')).map((day) => (
                <span key={day} className="pl-1 text-[11px] font-medium sm:text-xs uppercase tracking-[0.06em] text-slate-400">
                  {day}
                </span>
              ))}
            </div>
            {showTotals ? <span /> : null}
          </div>

          <div key={model.title} className={`flex flex-col gap-2.5 ${slide ? `cal-slide-${slide}` : ''}`}>
            {model.weeks.map((week) => (
              <div key={week.id} className="cal-week">
                <div className="cal-days">
                  {week.days.map((day) => (
                    <DayCellView
                      key={day.key}
                      day={day}
                      selected={day.key === selectedKey}
                      onSelect={() => onSelectDay(day)}
                      onAddStrength={onAddStrength ? () => onAddStrength(day) : undefined}
                    />
                  ))}
                </div>
                {showTotals ? (
                  <div className="flex flex-col justify-center gap-3 rounded-[14px] border bg-breeze px-4 py-3.5" style={{ borderColor: week.border }}>
                    <div className="grid grid-cols-4 gap-2">
                      {week.metrics.map((metric) => (
                        <div key={metric.label} className="flex min-w-0 flex-col items-center gap-1 text-center">
                          <div className="flex items-baseline justify-center gap-0.5">
                            <span className="cal-num text-lg font-semibold leading-tight tabular-nums">{metric.value}</span>
                            {metric.unit ? <span className="text-[11px] text-slate-400">{metric.unit}</span> : null}
                          </div>
                          <span className="text-[11px] text-slate-400">{metric.label}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>
            ))}
          </div>

          <Legend items={model.legend} />
        </div>
        {rail ? <aside className="right-rail flex flex-col gap-4 lg:sticky lg:top-[4.5rem]">{rail}</aside> : null}
      </div>
    </div>
  )
}

const pct = (share: number) => String(Math.round(share * 100))

/**
 * Easy, Medium, Hard and Rest as one control. Pressing it opens a single card above the legend that says how days are rated.
 * The card closes on a second press, a press elsewhere, or Escape.
 */
function Legend({ items }: { items: MonthModel['legend'] }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const cardId = useId()

  useEffect(() => {
    if (!open) return
    const onPointer = (event: Event) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onPointer)
    document.addEventListener('touchstart', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onPointer)
      document.removeEventListener('touchstart', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div ref={rootRef} className="relative flex w-full justify-center">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={cardId}
        aria-label={t('Legend: how days are rated')}
        onClick={() => setOpen((current) => !current)}
        className={`flex flex-wrap items-center justify-center gap-x-3 gap-y-1 rounded-xl px-2 py-1 text-xs hover:bg-white/5 sm:gap-x-5 sm:text-[13px] ${open ? 'bg-sky-50' : ''}`}
      >
        {items.map((item) => (
          <span key={item.id} className="flex items-center gap-1.5 sm:gap-2">
            <span className="flex h-5 w-[30px] items-end justify-center gap-0.5 rounded-md pb-1" style={{ background: item.bg, color: item.fg }}>
              <span className="h-[5px] w-1 rounded-[1px] bg-current" style={{ opacity: item.bars[0] }} />
              <span className="h-2 w-1 rounded-[1px] bg-current" style={{ opacity: item.bars[1] }} />
              <span className="h-[11px] w-1 rounded-[1px] bg-current" style={{ opacity: item.bars[2] }} />
            </span>
            <span className="font-semibold">{item.name}</span>
          </span>
        ))}
        <span className="flex items-center gap-1.5 sm:gap-2">
          <span className="h-5 w-[30px] rounded-md border border-slate-200 bg-slate-100" />
          <span className="font-semibold">{t('Rest')}</span>
        </span>
      </button>
      {open ? (
        <div id={cardId} role="note" className="absolute bottom-full left-1/2 z-30 mb-2 w-full max-w-xs -translate-x-1/2 rounded-xl border border-slate-200 bg-white p-3 text-xs leading-relaxed text-slate-500 shadow-sky">
          <p className="text-[13px] font-semibold text-slate-900">{t('How days are rated')}</p>
          <p className="mt-1">
            {t('From the time spent in your heart-rate zones. Hard: at least {hard}% in zones 4–5. Medium: at least {medium}% in zone 3 or above. Easy: the rest. With several sessions, the hardest sets the day.', { hard: pct(HARD_SHARE), medium: pct(MEDIUM_SHARE) })}
          </p>
          <p className="mt-2 text-slate-400">{t('The zones are set in the Profile page.')}</p>
        </div>
      ) : null}
    </div>
  )
}

function DayCellView({
  day,
  selected,
  onSelect,
  onAddStrength,
}: {
  day: DayCell
  selected: boolean
  onSelect: () => void
  onAddStrength?: () => void
}) {
  const t = useT()
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  const press = useRef<{ pointerId: number; timer: number; x: number; y: number } | null>(null)
  const suppressClick = useRef(false)
  const hasSession = day.sessions.length > 0
  const depth = hasSession && day.accent ? `2px 3px 0 0 ${day.accent}` : undefined
  const ring = selected ? 'inset 0 0 0 2px #0EA5E9' : day.ring === 'none' ? undefined : day.ring
  const style = {
    background: day.bg,
    color: day.fg,
    boxShadow: [ring, depth].filter(Boolean).join(', ') || undefined,
    borderLeft: hasSession && day.accent ? `2px solid ${day.accent}` : undefined,
  }

  useEffect(
    () => () => {
      if (press.current) window.clearTimeout(press.current.timer)
    },
    [],
  )

  const openMenu = (x: number, y: number, fromHold = false) => {
    if (!onAddStrength) return
    if (fromHold) suppressClick.current = true
    setMenu({ x, y })
  }

  const onPointerDown = (event: ReactPointerEvent) => {
    if (!onAddStrength || event.button !== 0) return
    const pointerId = event.pointerId
    const timer = window.setTimeout(() => {
      const current = press.current
      if (!current || current.pointerId !== pointerId) return
      press.current = null
      openMenu(current.x, current.y, true)
    }, 450)
    press.current = { pointerId, timer, x: event.clientX, y: event.clientY }
  }

  const onPointerMove = (event: ReactPointerEvent) => {
    const current = press.current
    if (!current || current.pointerId !== event.pointerId) return
    if (Math.hypot(event.clientX - current.x, event.clientY - current.y) > 10) {
      window.clearTimeout(current.timer)
      press.current = null
    }
  }

  const onPointerEnd = (event: ReactPointerEvent) => {
    const current = press.current
    if (!current || current.pointerId !== event.pointerId) return
    window.clearTimeout(current.timer)
    press.current = null
  }

  const onCellClick = () => {
    if (suppressClick.current) {
      suppressClick.current = false
      return
    }
    onSelect()
  }

  return (
    <div
      role="button"
      tabIndex={0}
      className={`cal-cell group relative ${hasSession ? 'cal-cell-session' : ''}`}
      title={day.tip}
      aria-pressed={selected}
      aria-label={day.tip}
      style={style}
      onClick={onCellClick}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          onCellClick()
        }
      }}
      onContextMenu={
        onAddStrength
          ? (event) => {
              event.preventDefault()
              openMenu(event.clientX, event.clientY)
            }
          : undefined
      }
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
    >
      {onAddStrength ? (
        <button
          type="button"
          aria-label={t('Add strength session')}
          title={t('Add strength session')}
          onClick={(event) => {
            event.preventDefault()
            event.stopPropagation()
            const point = menuPoint(event, event.currentTarget)
            openMenu(point.x, point.y)
          }}
          className={`absolute bottom-1.5 right-1.5 z-10 grid h-6 w-6 place-items-center rounded-full bg-white/90 text-sm font-bold leading-none text-sky-700 shadow-sm ring-1 ring-slate-200 transition-opacity hover:bg-sky-50 focus-visible:opacity-100 focus-visible:pointer-events-auto group-hover:opacity-100 group-hover:pointer-events-auto ${
            selected ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
          }`}
        >
          +
        </button>
      ) : null}
      <div className="cal-head flex items-start justify-between gap-1">
        <span className="cal-day text-[13px] font-semibold leading-none">{day.day}</span>
        {day.bars ? (
          <span className="cal-glyph flex h-3 items-end gap-0.5" title={t('Intensity')}>
            <span className="h-[5px] w-1 rounded-[1px] bg-current" style={{ opacity: day.bars[0] }} />
            <span className="h-2 w-1 rounded-[1px] bg-current" style={{ opacity: day.bars[1] }} />
            <span className="h-[11px] w-1 rounded-[1px] bg-current" style={{ opacity: day.bars[2] }} />
          </span>
        ) : (
          <span className="cal-glyph" />
        )}
      </div>
      <div className="cal-icons flex flex-1 items-center justify-center gap-1">
        {day.sports.map((sport) => (
          <SportIcon key={sport} sport={sport} className={day.sports.length > 1 ? 'h-6 w-6' : 'cal-sport h-8 w-8'} />
        ))}
      </div>
      <div className="cal-kmrow flex items-end">
        <span className="cal-km">
          {day.km}
          {day.unit ? <small>{day.unit}</small> : null}
        </span>
      </div>
      {menu && onAddStrength ? (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          label={t('Add strength session')}
          onClose={() => setMenu(null)}
          items={[
            {
              label: t('Add strength session'),
              icon: <SportIcon sport="strength" className="h-4 w-4 text-pink-400" />,
              onSelect: onAddStrength,
            },
          ]}
        />
      ) : null}
    </div>
  )
}

function ChipCheck() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2.5 6.2 4.8 8.5 9.5 3.5" />
    </svg>
  )
}

function ChipDot() {
  return <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-current opacity-40" />
}

function SportFilter({ sports, onToggle }: { sports: Set<Sport>; onToggle: (sport: Sport) => void }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onPointer = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const summary = SPORTS.filter((sport) => sports.has(sport))
    .map((sport) => t(SPORT_LABEL[sport]))
    .join(', ')

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        className={`cal-btn flex h-10 items-center sm:h-11 gap-2 rounded-xl border px-3 text-sm font-semibold ${open ? 'border-sky-500 bg-sky-50 text-sky-700' : 'border-slate-200 bg-white text-slate-700'}`}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={t('Filter activities, {summary}', { summary })}
        onClick={() => setOpen((current) => !current)}
      >
        <FilterMark />
        <span className="flex items-center gap-1.5">
          {SPORTS.filter((sport) => sports.has(sport)).map((sport) => (
            <SportIcon key={sport} sport={sport} className="h-4 w-4" />
          ))}
        </span>
      </button>
      {open ? (
        <div role="dialog" aria-label={t('Activities')} className="absolute right-0 z-30 mt-2 w-56 rounded-2xl border border-slate-200 bg-white p-2 shadow-sky">
          {SPORTS.map((sport) => {
            const on = sports.has(sport)
            return (
              <button
                key={sport}
                type="button"
                aria-pressed={on}
                onClick={() => onToggle(sport)}
                className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm ${on ? 'bg-sky-50 text-sky-700' : 'text-slate-400'}`}
              >
                <SportIcon sport={sport} className="h-5 w-5" />
                <span className="flex-1 font-semibold">{sport === 'other' ? t('Others') : t(SPORT_LABEL[sport])}</span>
                <span className={`grid h-5 w-5 place-items-center rounded-md border ${on ? 'border-sky-500 bg-sky-500 text-white' : 'border-slate-300'}`}>
                  {on ? <Check /> : null}
                </span>
              </button>
            )
          })}
        </div>
      ) : null}
    </div>
  )
}

function FilterMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 4.5h12l-4.5 5.2V14l-3 1.2V9.7L3 4.5Z" />
    </svg>
  )
}

function Check() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2.5 6.2 4.8 8.5 9.5 3.5" />
    </svg>
  )
}

const WEEK_TOTALS_KEY = 'asphaltburner.weekTotals'

function loadWeekTotals(): boolean {
  try {
    return localStorage.getItem(WEEK_TOTALS_KEY) === '1'
  } catch {
    return false
  }
}

function saveWeekTotals(open: boolean) {
  try {
    localStorage.setItem(WEEK_TOTALS_KEY, open ? '1' : '0')
  } catch {
    /* the choice still applies for this visit */
  }
}

function Chevron({ direction }: { direction: 'left' | 'right' | 'up' | 'down' }) {
  const d =
    direction === 'left'
      ? 'M12.5 4.5 7 10l5.5 5.5'
      : direction === 'up'
        ? 'M4.5 12.5 10 7l5.5 5.5'
        : direction === 'down'
          ? 'M4.5 7.5 10 13l5.5-5.5'
          : 'M7.5 4.5 13 10l-5.5 5.5'
  const size = direction === 'up' || direction === 'down' ? 16 : 20
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  )
}
