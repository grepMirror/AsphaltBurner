/**
 * StrideSky chart chrome — light canvas tokens.
 * Stacked-bar look ported from TanStack/shadcn bar-stacked (style only; Recharts stays).
 */

export const TICK = { fill: 'rgba(71, 85, 105, 0.9)', fontSize: 11 }

/** Soft sky grid line (horizontal only). */
export const GRID = 'rgba(14, 165, 233, 0.12)'

export const GRID_DASH = '4 4'

/** Bar chart hover wash. */
export const CURSOR = { fill: 'rgba(14, 165, 233, 0.06)' }

/** Line chart crosshair (was near-white — invisible on Cloud Canvas). */
export const CROSSHAIR = { stroke: 'rgba(14, 165, 233, 0.45)', strokeWidth: 1 }

/** Fake stackGap: stroke between stacked segments (page canvas). */
export const STACK_GAP_STROKE = '#F8FCFF'
export const STACK_GAP_WIDTH = 2

/** Rounded outer cap on the top segment of a vertical stack. */
export const BAR_TOP_RADIUS: [number, number, number, number] = [6, 6, 0, 0]

/** Hover dims non-focused bars (TanStack fadedOpacity). */
export const BAR_FADE = 0.3

/** Profile / physiology series — soft enough for white cards. */
export const LINE_NOW = '#0EA5E9'
export const LINE_NOW_THIN = 'rgba(14, 165, 233, 0.4)'
export const LINE_BEFORE = '#94A3B8'
export const LINE_BEFORE_THIN = 'rgba(148, 163, 184, 0.55)'
export const BAND_IQR = '#7DD3FC'
export const BAND_IQR_OPACITY = 0.28
export const ZOOM_WASH = 'rgba(14, 165, 233, 0.1)'
export const SAMPLE_BAR = '#38BDF8'
export const CRITICAL_LINE = 'rgba(100, 116, 139, 0.65)'
export const CRITICAL_LABEL = 'rgba(71, 85, 105, 0.85)'
export const DOT_STROKE = '#FFFFFF'
export const DOT_INK = '#0F172A'

/** Swim session charts: the tint behind an interval and behind a rest, so the two read apart. */
export const BAND_ACTIVE = 'rgba(14, 165, 233, 0.09)'
export const BAND_REST = 'rgba(100, 116, 139, 0.22)'

export const SERIES = {
  profile: '#64748b',
  pace: '#334155',
  gap: '#0ea5e9',
  hr: '#38bdf8',
  peak: '#fb7185',
  cadence: '#f59e0b',
} as const
