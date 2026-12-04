/**
 * One width for every page on a desktop, so the header, the planner, the calendar, the load and the profile line up.
 * PAGE_BOX is the page with its side padding, PAGE_INNER the content inside a page that has its own padding.
 */
export const PAGE_BOX = 'mx-auto w-full max-w-[1264px] px-4 sm:px-8'
export const PAGE_INNER = 'mx-auto w-full max-w-[1200px]'
/** Desktop sidebar width — keep in sync with `.app-sidebar` in index.css. */
export const SIDEBAR_W = 'md:ml-[226px]'
/** One type style for page titles (Load, Activities). Profile/Planner rely on the header crumb. */
export const TITLE = 'font-display text-2xl font-semibold tracking-tight text-slate-900'
/** Shared toolbar row for Frosted Sky Glass subtabs (+ optional right actions). */
export const PAGE_TOOLS = 'mb-4 flex flex-col gap-3 sm:mb-6 sm:flex-row sm:items-center sm:justify-between'
/** Lit accent for a title icon — StrideSky open sky. */
export const LED_SKY = 'text-sky-500'
export const LED_GREEN = 'text-emerald-500'
/** Page view switches use SkyPillSubtabs (Frosted Sky Glass Rail), not sidebar items. */

