import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react'
import { Tooltip } from 'recharts'
import { useT } from '../lib/i18n'

const ChartTipDismissed = createContext(false)

/** True after a finger lifts, so a chart tooltip does not stay on screen. */
export function useChartTipDismissed() {
  return useContext(ChartTipDismissed)
}

/** Same Recharts tooltip, hidden as soon as the finger leaves the chart. */
export function ChartTooltip(props: ComponentProps<typeof Tooltip>) {
  const dismissed = useChartTipDismissed()
  return <Tooltip {...props} active={dismissed ? false : props.active} />
}

function useTouchTip() {
  const [dismissed, setDismissed] = useState(false)
  const touchUntil = useRef(0)
  const hold = () => setDismissed(false)
  const release = () => {
    touchUntil.current = Date.now() + 500
    setDismissed(true)
  }
  return {
    dismissed,
    handlers: {
      onTouchStart: hold,
      onTouchEnd: release,
      onTouchCancel: release,
      onPointerDown: (event: { pointerType: string }) => {
        if (event.pointerType !== 'mouse') hold()
      },
      onPointerUp: (event: { pointerType: string }) => {
        if (event.pointerType !== 'mouse') release()
      },
      onPointerCancel: (event: { pointerType: string }) => {
        if (event.pointerType !== 'mouse') release()
      },
      onPointerMove: (event: { pointerType: string }) => {
        if (event.pointerType === 'mouse' && Date.now() > touchUntil.current) setDismissed(false)
      },
    },
  }
}

/** Pointer position in the chart SVG's own pixels, including a CSS rotation on an ancestor. */
export function svgLocalPoint(el: HTMLElement, clientX: number, clientY: number): { x: number; y: number } | null {
  const svg = el.querySelector('svg')
  const ctm = svg?.getScreenCTM()
  if (!svg || !ctm) return null
  const point = svg.createSVGPoint()
  point.x = clientX
  point.y = clientY
  const local = point.matrixTransform(ctm.inverse())
  return { x: local.x, y: local.y }
}

/**
 * On phones, a button opens the chart fullscreen, rotated to landscape while the phone stays portrait.
 * A sideways finger on the chart reads it; only an up-down swipe scrolls the page.
 */
export function ChartFrame({ label, fullscreen = true, children }: { label: string; fullscreen?: boolean; children: (full: boolean) => ReactNode }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const tip = useTouchTip()
  return (
    <ChartTipDismissed.Provider value={tip.dismissed}>
      <div className="relative" {...tip.handlers}>
        <div className={open ? 'invisible touch-pan-y' : 'touch-pan-y'}>{children(false)}</div>
        {fullscreen ? (
          <button
            type="button"
            onClick={() => setOpen(true)}
            aria-label={t('Show {label} fullscreen', { label })}
            className="absolute bottom-1 right-1 z-10 grid h-9 w-9 place-items-center rounded-lg border border-slate-200 bg-white text-slate-600 shadow-sky-sm lg:hidden"
          >
            <Expand />
          </button>
        ) : null}
      </div>
      {open ? (
        <ChartStage label={label} onClose={() => setOpen(false)}>
          {() => <div className="h-full" {...tip.handlers}>{children(true)}</div>}
        </ChartStage>
      ) : null}
    </ChartTipDismissed.Provider>
  )
}

function ChartStage({ label, onClose, children }: { label: string; onClose: () => void; children: () => ReactNode }) {
  const t = useT()
  const frameRef = useRef<HTMLDivElement>(null)
  const [portrait, setPortrait] = useState(true)
  const [box, setBox] = useState({ w: 0, h: 0 })
  useEffect(() => {
    const el = frameRef.current
    if (!el) return
    const measure = () => setBox({ w: el.clientWidth, h: el.clientHeight })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    const query = window.matchMedia('(orientation: portrait)')
    const sync = () => setPortrait(query.matches)
    sync()
    query.addEventListener('change', sync)
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    const { body, documentElement: html } = document
    const prevBodyOverflow = body.style.overflow
    const prevHtmlOverflow = html.style.overflow
    const prevBodyOverscroll = body.style.overscrollBehavior
    const prevHtmlOverscroll = html.style.overscrollBehavior
    body.style.overflow = 'hidden'
    html.style.overflow = 'hidden'
    body.style.overscrollBehavior = 'none'
    html.style.overscrollBehavior = 'none'
    const el = frameRef.current
    const blockScroll = (event: TouchEvent) => {
      if ((event.target as Element | null)?.closest?.('button')) return
      event.preventDefault()
    }
    el?.addEventListener('touchmove', blockScroll, { passive: false })
    return () => {
      query.removeEventListener('change', sync)
      window.removeEventListener('keydown', onKey)
      el?.removeEventListener('touchmove', blockScroll)
      body.style.overflow = prevBodyOverflow
      html.style.overflow = prevHtmlOverflow
      body.style.overscrollBehavior = prevBodyOverscroll
      html.style.overscrollBehavior = prevHtmlOverscroll
    }
  }, [onClose])

  const body = (
    <div className="flex h-full min-h-0 touch-none flex-col">
      <p className="shrink-0 truncate pr-14 text-xs text-slate-400">{label}</p>
      <div className="min-h-0 flex-1 touch-none">{children()}</div>
    </div>
  )

  return (
    <div ref={frameRef} role="dialog" aria-modal="true" aria-label={label} className="fixed inset-0 z-50 touch-none select-none overflow-hidden overscroll-none bg-canvas">
      <button
        type="button"
        onClick={onClose}
        className="absolute right-3 top-[max(0.75rem,env(safe-area-inset-top))] z-10 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 shadow-sky-sm"
      >
        {t('Close')}
      </button>
      {portrait && box.w > 0 ? (
        <RotatedChart width={box.h} height={box.w}>
          {body}
        </RotatedChart>
      ) : null}
      {!portrait ? <div className="h-full px-3 pb-3 pt-14">{body}</div> : null}
    </div>
  )
}

/**
 * Recharts maps a finger with getBoundingClientRect, which ignores rotate(90deg).
 * While a touch is on the chart, report a rect that puts that finger on the chart's own x axis.
 * ponytail: one rect, first finger only. Pinch uses real screen points.
 */
function RotatedChart({ width, height, children }: { width: number; height: number; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const root = ref.current
    if (!root) return
    let mapping: { wrap: HTMLElement; left: number; top: number; width: number; height: number } | null = null
    const original = HTMLElement.prototype.getBoundingClientRect
    HTMLElement.prototype.getBoundingClientRect = function () {
      if (mapping && this === mapping.wrap) return new DOMRect(mapping.left, mapping.top, mapping.width, mapping.height)
      const rect = original.call(this)
      if (!root.contains(this)) return rect
      const layoutWidth = this.offsetWidth
      const layoutHeight = this.offsetHeight
      if (layoutWidth <= 0 || layoutHeight <= 0) return rect
      if (Math.abs(rect.width - layoutWidth) < 1 && Math.abs(rect.height - layoutHeight) < 1) return rect
      return new DOMRect(rect.left, rect.top, layoutWidth, layoutHeight)
    }
    const arm = (event: Event) => {
      mapping = null
      const point = event instanceof TouchEvent ? event.touches[0] : event instanceof MouseEvent ? event : null
      if (!point) return
      const hit = event.target
      if (!(hit instanceof Element)) return
      const wrap = hit.closest('.recharts-wrapper')
      if (!(wrap instanceof HTMLElement)) return
      const svg = wrap.querySelector('svg')
      const ctm = svg?.getScreenCTM()
      if (!svg || !ctm) return
      const local = svg.createSVGPoint()
      local.x = point.clientX
      local.y = point.clientY
      const mapped = local.matrixTransform(ctm.inverse())
      mapping = {
        wrap,
        left: point.clientX - mapped.x,
        top: point.clientY - mapped.y,
        width: wrap.offsetWidth,
        height: wrap.offsetHeight,
      }
    }
    const disarm = () => {
      mapping = null
    }
    const types = ['touchstart', 'touchmove', 'touchend', 'mousedown', 'mousemove', 'mouseup'] as const
    for (const type of types) {
      root.addEventListener(type, arm, true)
      window.addEventListener(type, disarm, { passive: true })
    }
    return () => {
      HTMLElement.prototype.getBoundingClientRect = original
      for (const type of types) {
        root.removeEventListener(type, arm, true)
        window.removeEventListener(type, disarm)
      }
    }
  }, [width, height])
  return (
    <div ref={ref} className="absolute left-1/2 top-1/2 touch-none p-2" style={{ width, height, transform: 'translate(-50%, -50%) rotate(90deg)' }}>
      {children}
    </div>
  )
}

function Expand() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
      <path d="M6 2.5H2.5V6M10 2.5h3.5V6M6 13.5H2.5V10M10 13.5h3.5V10" />
    </svg>
  )
}
