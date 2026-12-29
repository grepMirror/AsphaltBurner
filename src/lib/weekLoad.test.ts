import { describe, expect, it } from 'vitest'
import type { Activity } from '../types'
import { DEFAULT_ZONES } from './intensity'
import { lastWeekMean, newSession, simpleBlocks, type PlannedSession } from './plan'
import { addSession, loadChange, loadKm, loadSec, planSpan, weekLoads } from './weekLoad'

const WEEK = '2026-11-16'
const LAST = '2026-11-09'
const zones = { maxHr: 200, restHr: 60, method: 'max', split: DEFAULT_ZONES } as unknown as Parameters<typeof weekLoads>[0]['zones']

const run = (id: string, date: string, km: number, avgHr: number | null = 120): Activity =>
  ({ id, name: id, type: 'Run', sport: 'run', date, movingSec: km * 300, elapsedSec: km * 300, distanceM: km * 1000, elevationM: 0, avgHr, track: [], stream: [] }) as Activity
const session = (week: string, minutes: number, patch: Partial<PlannedSession> = {}): PlannedSession => ({ ...newSession(week, 'ef'), blocks: simpleBlocks(minutes * 60), ...patch })
const load = (plan: PlannedSession[], activities: Activity[], skipId?: string) => weekLoads({ plan, activities, week: WEEK, currentWeek: WEEK, kmh: 12, zones, skipId }, 2)

describe('planSpan', () => {
  it('goes from the first week of the plan to the race', () => {
    expect(planSpan(['2026-12-28', '2027-03-15', '2026-11-02'], WEEK, WEEK)).toEqual({ first: '2026-11-02', last: '2027-03-15' })
  })

  it('keeps this week and the open week in a plan that starts later or is over', () => {
    expect(planSpan(['2026-12-28'], WEEK, '2027-01-04')).toEqual({ first: WEEK, last: '2027-01-04' })
    expect(planSpan(['2026-10-05'], WEEK, WEEK)).toEqual({ first: '2026-10-05', last: WEEK })
  })

  it('lists the last eight weeks for an empty plan', () => {
    expect(planSpan([], WEEK, WEEK)).toEqual({ first: '2026-09-28', last: WEEK })
  })
})

describe('weekLoads', () => {
  it('adds what is planned this week to what was run', () => {
    const [last, now] = load([session(WEEK, 60)], [run('a', `${LAST}T08:00:00`, 10), run('b', `${WEEK}T08:00:00`, 5)])
    expect(last.week).toBe(LAST)
    expect(loadKm(last)).toBeCloseTo(10)
    expect(now.done.easy).toBeCloseTo(5)
    expect(now.planned.easy).toBeCloseTo(12)
    expect(loadSec(now)).toBeCloseTo(1500 + 3600)
  })

  it('leaves out a session that was not run in a week already gone', () => {
    expect(loadKm(load([session(LAST, 60)], [])[0])).toBe(0)
  })

  it('counts a linked run once, and a completed session without a run at its plan', () => {
    const linked = session(WEEK, 60, { status: 'done', activityId: 'b' })
    expect(loadKm(load([linked], [run('b', `${WEEK}T08:00:00`, 9)])[1])).toBeCloseTo(9)
    expect(load([linked], [])[1].done.easy).toBeCloseTo(12)
  })

  it('keeps a run without heart rate out of the zones', () => {
    const now = load([], [run('b', `${WEEK}T08:00:00`, 5, null)])[1]
    expect(now.done).toEqual({ easy: 0, medium: 0, hard: 0, plain: 5 })
  })

  it('compares a week with the one before, only when both are known', () => {
    const [last, now] = load([session(WEEK, 60)], [run('a', `${LAST}T08:00:00`, 10)])
    expect(loadChange(now, last)).toBeCloseTo(0.2)
    expect(loadChange(now, load([], [])[0])).toBeNull()
    expect(loadChange(load([], [])[1], last)).toBeNull()
    expect(loadChange({ ...now, unknown: true }, last)).toBeNull()
  })

  it('ignores strength and cancelled sessions', () => {
    const plan = [session(WEEK, 60, { sport: 'strength', blocks: [] }), session(WEEK, 60, { status: 'cancelled' })]
    expect(loadKm(load(plan, [])[1])).toBe(0)
  })

  it('swaps the saved session for the one being edited', () => {
    const saved = session(WEEK, 60)
    const base = load([saved], [], saved.id)[1]
    expect(loadKm(base)).toBe(0)
    expect(loadKm(addSession(base, { ...saved, blocks: simpleBlocks(1800) }, new Set(), 12, WEEK))).toBeCloseTo(6)
  })

  it('counts the edited session in a week already gone', () => {
    const past = load([], [])[0]
    expect(loadKm(addSession(past, session(LAST, 60), new Set(), 12, LAST))).toBeCloseTo(12)
  })

  it('does not take a strength session for an EF in the average of last week', () => {
    const strength = session(LAST, 0, { sport: 'strength', blocks: [] })
    expect(lastWeekMean([strength], WEEK, 'ef', 12)).toBeNull()
    expect(lastWeekMean([strength, session(LAST, 40)], WEEK, 'ef', 12)?.count).toBe(1)
  })

  it('says when a session cannot be estimated', () => {
    const saved = session(WEEK, 60)
    expect(addSession(load([], [])[1], saved, new Set(), null, WEEK).unknown).toBe(true)
  })
})
