import { useEffect, useId, useLayoutEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useT } from '../lib/i18n'

/**
 * Dialog shared by the planner and the profile popup.
 * Centered card on desktop, bottom sheet on a phone. Escape and a tap outside close it.
 * The sheet is pinned to the visual viewport: installed iOS pages treat `fixed` as the
 * whole scrolled document, which drops the sheet under the screen.
 */
export function Modal({ title, onClose, wide = false, icon, children }: { title: string; onClose: () => void; wide?: boolean; icon?: ReactNode; children: ReactNode }) {
  const t = useT()
  const titleId = useId()
  const closeRef = useRef(onClose)
  const overlayRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    closeRef.current = onClose
  }, [onClose])

  useLayoutEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeRef.current()
    }
    document.addEventListener('keydown', onKey)

    const scrollY = window.scrollY
    const { body, documentElement: html } = document
    const previous = {
      overflow: body.style.overflow,
      position: body.style.position,
      top: body.style.top,
      left: body.style.left,
      right: body.style.right,
      width: body.style.width,
      htmlOverflow: html.style.overflow,
    }
    html.style.overflow = 'hidden'
    body.style.position = 'fixed'
    body.style.top = `-${scrollY}px`
    body.style.left = '0'
    body.style.right = '0'
    body.style.width = '100%'
    body.style.overflow = 'hidden'

    const pin = () => {
      const overlay = overlayRef.current
      if (!overlay) return
      const viewport = window.visualViewport
      // Never shorter than the window: a visual viewport reported small would cut the dialog and the backdrop.
      const height = Math.max(viewport?.height ?? 0, window.innerHeight)
      const width = viewport?.width ?? window.innerWidth
      overlay.style.position = 'absolute'
      overlay.style.top = `${scrollY + (viewport?.offsetTop ?? 0)}px`
      overlay.style.left = `${viewport?.offsetLeft ?? 0}px`
      overlay.style.width = `${width}px`
      overlay.style.height = `${height}px`
    }
    pin()
    window.addEventListener('resize', pin)
    window.visualViewport?.addEventListener('resize', pin)
    window.visualViewport?.addEventListener('scroll', pin)

    return () => {
      document.removeEventListener('keydown', onKey)
      window.removeEventListener('resize', pin)
      window.visualViewport?.removeEventListener('resize', pin)
      window.visualViewport?.removeEventListener('scroll', pin)
      body.style.overflow = previous.overflow
      body.style.position = previous.position
      body.style.top = previous.top
      body.style.left = previous.left
      body.style.right = previous.right
      body.style.width = previous.width
      html.style.overflow = previous.htmlOverflow
      window.scrollTo(0, scrollY)
    }
  }, [])

  return createPortal(
    <div
      ref={overlayRef}
      className="z-50 flex items-end justify-center bg-slate-900/40 pb-[env(safe-area-inset-bottom)] backdrop-blur-[5px] sm:items-center sm:p-4"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        style={{ maxHeight: 'min(92%, calc(100% - 1rem))' }}
        className={`arrive flex w-full flex-col rounded-t-[22px] border border-slate-200 bg-white text-slate-900 shadow-sky sm:rounded-[22px] ${wide ? 'sm:max-w-lg' : 'sm:max-w-md'}`}
      >
        <div className="flex items-center justify-between gap-3 px-5 pb-2 pt-5">
          <h2 id={titleId} className="flex items-center gap-2.5 font-display text-lg font-semibold text-slate-900">
            {icon}
            {title}
          </h2>
          <button
            type="button"
            aria-label={t('Close')}
            onClick={onClose}
            className="grid h-10 w-10 place-items-center rounded-lg text-slate-400 transition-colors hover:bg-sky-50 hover:text-slate-700 sm:h-8 sm:w-8"
          >
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
              <path d="m2.5 2.5 9 9m0-9-9 9" />
            </svg>
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">{children}</div>
      </div>
    </div>,
    document.body,
  )
}
