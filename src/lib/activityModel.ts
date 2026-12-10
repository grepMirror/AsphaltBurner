import type { Activity, ActivityMetrics } from '../types'

/** Flat swim keys saved before `metrics.swim` existed. */
type LegacySwimKeys = { sessionPace100?: number | null; sessionSwolf?: number | null; sessionStrokesPerLength?: number | null }

const LEGACY_KEYS = ['sessionPace100', 'sessionSwolf', 'sessionStrokesPerLength'] as const

/** Keeps only the figures that are set. A key that is null or missing does not replace one already in `metrics`. */
function definedOnly<T extends object>(values: T): Partial<T> {
  return Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined && value !== null)) as Partial<T>
}

/**
 * Brings an activity from any saved shape (IndexedDB cache, archive, server row) to the current one.
 * Flat swim figures move into `metrics.swim`. The original object is not changed.
 */
export function normalizeActivity(raw: Activity): Activity {
  const legacy = raw as Activity & LegacySwimKeys
  const hasLegacy = LEGACY_KEYS.some((key) => legacy[key] !== undefined)
  if (!hasLegacy) return raw

  const flat = { pace100: legacy.sessionPace100, swolf: legacy.sessionSwolf, strokesPerLength: legacy.sessionStrokesPerLength }
  const metrics: ActivityMetrics = {
    ...raw.metrics,
    swim: { ...definedOnly(flat), ...raw.metrics?.swim },
  }
  const next: Activity & LegacySwimKeys = { ...raw, metrics }
  for (const key of LEGACY_KEYS) delete next[key]
  return next
}

const SPORT_KEYS = ['run', 'ride', 'swim', 'strength'] as const

/**
 * Sport figures of two sources for one activity. Figures of `own` win where they are set, the rest comes from
 * `fit`. Returns undefined when neither source has a figure.
 */
export function mergeMetrics(fit: ActivityMetrics | undefined, own: ActivityMetrics | undefined): ActivityMetrics | undefined {
  const out: Record<string, unknown> = {}
  for (const key of SPORT_KEYS) {
    const merged = { ...(fit?.[key] as object | undefined), ...definedOnly((own?.[key] ?? {}) as object) }
    if (Object.keys(merged).length > 0) out[key] = merged
  }
  return Object.keys(out).length > 0 ? (out as ActivityMetrics) : undefined
}

/** Normalizes a list of activities. Returns the same array when nothing changed. */
export function normalizeActivities(rows: Activity[]): Activity[] {
  return rows.some(hasLegacyKeys) ? rows.map(normalizeActivity) : rows
}

function hasLegacyKeys(row: Activity): boolean {
  return LEGACY_KEYS.some((key) => (row as Activity & LegacySwimKeys)[key] !== undefined)
}
