import { zoneFractions } from './load'
import type { HrMethod, ZoneEdges } from './intensity'
import { blockTotals, blockZoneMeters, shiftWeek, weekRuns, type PlannedSession, type SessionTag } from './plan'
import type { Activity } from '../types'

/** Km per intensity. `plain` is distance run without heart rate, so it has no zone. */
export type ZoneKm = { easy: number; medium: number; hard: number; plain: number }

/** One week of running load: what was run, and what is still planned on top of it. */
export type WeekLoad = {
  /** Monday of the week. */
  week: string
  done: ZoneKm
  planned: ZoneKm
  doneSec: number
  plannedSec: number
  /** A planned session has no pace to estimate it, so the totals read short. */
  unknown: boolean
}

export type HrZones = { maxHr: number; restHr: number; method: HrMethod; split: ZoneEdges }

const empty = (): ZoneKm => ({ easy: 0, medium: 0, hard: 0, plain: 0 })

const sum = (km: ZoneKm): number => km.easy + km.medium + km.hard + km.plain

export function loadKm(row: WeekLoad): number {
  return sum(row.done) + sum(row.planned)
}

export function loadSec(row: WeekLoad): number {
  return row.doneSec + row.plannedSec
}

/** The usual limit for a change from one week to the next, the same as on the Load page. */
export const SAFE_CHANGE = 0.2

/** Change of the load from one week to the next. Null when there is nothing to compare, or a session cannot be estimated. */
export function loadChange(now: WeekLoad, before: WeekLoad): number | null {
  const [km, base] = [loadKm(now), loadKm(before)]
  return km > 0 && base > 0 && !now.unknown && !before.unknown ? km / base - 1 : null
}

/** Weeks listed for a plan that has nothing in it yet. */
const RECENT_WEEKS = 8

/**
 * First and last week to list for a plan. `marks` are the weeks that hold a session, a block or the race.
 * This week and the open week are always in, so any week can be reached and tagged.
 */
export function planSpan(marks: readonly string[], currentWeek: string, week: string): { first: string; last: string } {
  const all = [...marks, currentWeek, week, ...(marks.length === 0 ? [shiftWeek(currentWeek, 1 - RECENT_WEEKS)] : [])].sort()
  return { first: all[0], last: all[all.length - 1] }
}

/** Adds a session at its planned figures, as done or as still to run. */
function withPlan(row: WeekLoad, session: { blocks: PlannedSession['blocks']; tag: SessionTag }, kmh: number | null, side: 'done' | 'planned'): WeekLoad {
  const zones = blockZoneMeters(session.blocks, kmh, session.tag)
  const totals = blockTotals(session.blocks, kmh)
  const km = row[side]
  const seconds = totals.seconds ?? 0
  return {
    ...row,
    [side]: { ...km, easy: km.easy + (zones[0] + zones[1]) / 1000, medium: km.medium + zones[2] / 1000, hard: km.hard + (zones[3] + zones[4]) / 1000 },
    doneSec: row.doneSec + (side === 'done' ? seconds : 0),
    plannedSec: row.plannedSec + (side === 'planned' ? seconds : 0),
    unknown: row.unknown || totals.meters === null || totals.seconds === null,
  }
}

/**
 * The `count` weeks that end with `week`. Every run counts as it was run, linked to a session or not.
 * Sessions still to do count at their plan, except in weeks already gone: what was not run then is not load.
 * `skipId` leaves out the session being edited; `addSession` puts its live version back.
 */
export function weekLoads(
  { plan, activities, week, currentWeek, kmh, zones, skipId }: { plan: PlannedSession[]; activities: Activity[]; week: string; currentWeek: string; kmh: number | null; zones: HrZones; skipId?: string },
  count = 6,
): WeekLoad[] {
  const runs = new Set(activities.map((activity) => activity.id))
  return Array.from({ length: count }, (_, index) => {
    const monday = shiftWeek(week, index - count + 1)
    const done = empty()
    let doneSec = 0
    for (const run of weekRuns(activities, monday)) {
      const km = run.distanceM / 1000
      const shares = zoneFractions(run, zones.maxHr, '3', zones.split, zones)
      doneSec += run.movingSec
      if (!shares) {
        done.plain += km
        continue
      }
      done.easy += km * shares[0]
      done.medium += km * shares[1]
      done.hard += km * shares[2]
    }
    let row: WeekLoad = { week: monday, done, planned: empty(), doneSec, plannedSec: 0, unknown: false }
    for (const session of plan) {
      if (session.week === monday && session.id !== skipId) row = addSession(row, session, runs, kmh, currentWeek)
    }
    return row
  })
}

/** The week with one more session. A completed session whose run is known adds nothing: the run is already counted. */
export function addSession(row: WeekLoad, session: PlannedSession, runs: { has: (id: string) => boolean }, kmh: number | null, currentWeek: string): WeekLoad {
  if (session.sport !== 'run' || session.status === 'cancelled') return row
  if (session.status === 'done') return session.activityId && runs.has(session.activityId) ? row : withPlan(row, session, kmh, 'done')
  return row.week < currentWeek ? row : withPlan(row, session, kmh, 'planned')
}
