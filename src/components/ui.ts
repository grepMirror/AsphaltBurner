/**
 * Shared StrideSky UI recipes. Prefer these over page-local color classes
 * so Calendar, Planner and modals stay aligned.
 */

export const BTN_PRIMARY =
  'inline-flex items-center justify-center gap-2 rounded-xl bg-sky-500 px-4 py-2.5 text-sm font-semibold text-white shadow-[0_8px_24px_-4px_rgba(14,165,233,0.16)] transition-[background,transform,color] duration-[180ms] hover:-translate-y-px hover:bg-sky-600 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500/40'

export const BTN_SECONDARY =
  'inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition-[background,border-color,color,transform] duration-[180ms] hover:border-sky-300 hover:bg-sky-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500/40'

export const BTN_GHOST =
  'inline-flex items-center justify-center gap-2 rounded-xl px-3 py-2 text-sm font-medium text-slate-500 transition-colors duration-[180ms] hover:bg-sky-50 hover:text-sky-700'

export const BTN_DANGER =
  'inline-flex items-center justify-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm font-semibold text-rose-600 transition-colors duration-[180ms] hover:bg-rose-100'

export const BOARD =
  'rounded-[18px] border border-slate-200/80 bg-white shadow-[0_3px_12px_rgba(14,165,233,0.06)]'

export const BOARD_PAD = `${BOARD} p-4 sm:p-5`

export const INPUT =
  'w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none transition-colors duration-[180ms] placeholder:text-slate-400 focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20'

export const LABEL = 'mb-1.5 block text-[11px] font-medium uppercase tracking-[0.14em] text-slate-400'

export const SECTION_TITLE = 'mb-3 text-[11px] font-medium uppercase tracking-[0.14em] text-slate-400'

export const MUTED = 'text-slate-500'
export const INK = 'text-slate-900'
export const SOFT = 'text-slate-400'

export const PILL_TRACK = 'flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5'
export const PILL_ACTIVE = 'rounded-md bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 shadow-sm'
export const PILL_IDLE = 'rounded-md px-2.5 py-1.5 text-xs font-medium text-slate-400 transition-colors hover:text-sky-600'

export const ROUND_ICON =
  'grid h-9 w-9 place-items-center rounded-lg text-slate-500 transition-colors duration-[180ms] hover:bg-sky-50 hover:text-sky-600 sm:h-10 sm:w-10'

export const ARRIVE = 'animate-[arrive_0.2s_ease-out]'
