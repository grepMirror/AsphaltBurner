import { useEffect, useId, useLayoutEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useT } from '../lib/i18n'

/** Ref-count so nested modals (e.g. confirmation inside Profile) do not clobber the scroll lock. */
let openModals = 0
let savedScrollY = 0
let savedBody: { position: string; top: string; left: string; right: string; width: string; htmlOverflow: string } | null = null

function lockScroll() {
  openModals += 1
  if (openModals > 1) return
  savedScrollY = window.scrollY
  const { body, documentElement: html } = document
  savedBody = {
    position: body.style.position,
    top: body.style.top,
    left: body.style.left,
    right: body.style.right,
    width: body.style.width,
    htmlOverflow: html.style.overflow,
  }
  html.style.overflow = 'hidden'
  body.style.position = 'fixed'
  body.style.top = `-${savedScrollY}px`
  body.style.left = '0'
  body.style.right = '0'
  body.style.width = '100%'
}

function unlockScroll() {
  openModals = Math.max(0, openModals - 1)
  if (openModals > 0 || !savedBody) return
  const { body, documentElement: html } = document
  body.style.position = savedBody.position
  body.style.top = savedBody.top
  body.style.left = savedBody.left
  body.style.right = savedBody.right
  body.style.width = savedBody.width
  html.style.overflow = savedBody.htmlOverflow
  savedBody = null
  window.scrollTo(0, savedScrollY)
}

/**
 * Dialog shared by the planner and the profile popup.
 * Centered card on desktop, bottom sheet on a phone. Escape and a tap outside close it.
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
    lockScroll()

    const pin = () => {
      const overlay = overlayRef.current
      if (!overlay) return
      const viewport = window.visualViewport
      const height = viewport?.height || window.innerHeight
      const width = viewport?.width || window.innerWidth
      overlay.style.position = 'fixed'
      overlay.style.top = `${viewport?.offsetTop ?? 0}px`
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
      unlockScroll()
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
