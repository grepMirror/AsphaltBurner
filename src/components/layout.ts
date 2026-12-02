/**
 * One width for every page on a desktop, so the header, the planner, the calendar, the load and the profile line up.
 * PAGE_BOX is the page with its side padding, PAGE_INNER the content inside a page that has its own padding.
 */
export const PAGE_BOX = 'mx-auto w-full max-w-[1264px] px-4 sm:px-8'
export const PAGE_INNER = 'mx-auto w-full max-w-[1200px]'
/** Desktop sidebar width — keep in sync with `.app-sidebar` in index.css. */
export const SIDEBAR_W = 'md:ml-[226px]'
/** One type style for page titles and sub-tab titles (Load, Activities, Profile tabs, Planner tabs). */
export const TITLE = 'font-display text-2xl font-semibold tracking-tight text-slate-900'
/** Sub-tab labels (Profile, Planner). One step under the page titles so the tabs never read bigger than the title. */
export const SUBTAB = 'font-display text-xl font-semibold tracking-tight'
/**
 * Page view switch (Plan / Stats, Profile sections).
 * Stays on the page as a title switch — not sidebar items (sidebar = destinations).
 * Phone: chip track. Desktop: title-weight tabs + underline.
 */
export function subtabClass(on: boolean): string {
  return [
    SUBTAB,
    'flex shrink-0 items-center gap-2.5 rounded-full px-3.5 py-2 transition-colors duration-[180ms] sm:rounded-none sm:px-0 sm:py-1',
    on ? 'bg-white text-slate-900 shadow-sm sm:bg-transparent sm:shadow-none sm:text-slate-900' : 'text-slate-400 hover:text-sky-600',
  ].join(' ')
}
/** Sub-tab row. Phone = chip track; desktop = plain spaced title tabs. */
export const SUBTAB_ROW =
  'flex gap-1 overflow-x-auto self-start rounded-full border border-slate-200 bg-slate-50 p-1 sm:gap-8 sm:rounded-none sm:border-0 sm:bg-transparent sm:p-0'
/** Icon box of a sub-tab: 24px on a phone, 20px from `sm` up. */
export const SUBTAB_ICON =
  'inline-flex h-6 w-6 shrink-0 items-center justify-center [&>svg]:h-6 [&>svg]:w-6 sm:h-5 sm:w-5 sm:[&>svg]:h-5 sm:[&>svg]:w-5'
/** Lit accent for a title icon — StrideSky open sky. */
export const LED_SKY = 'text-sky-500'
export const LED_GREEN = 'text-emerald-500'
