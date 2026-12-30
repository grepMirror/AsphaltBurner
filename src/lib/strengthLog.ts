import { localDayKey } from './calendar'
import { formatDayInput } from './period'
import { weekDays, type StrengthLoggedSet, type StrengthSessionExercise, type PlannedSession } from './plan'
import type { Activity, StrengthSet } from '../types'

export const MUSCLE_GROUPS = ['chest', 'back', 'shoulders', 'biceps', 'triceps', 'quads', 'hamstrings', 'glutes', 'calves', 'core', 'full_body', 'other'] as const
export type MuscleGroup = (typeof MUSCLE_GROUPS)[number]

export const MUSCLE_LABEL: Record<MuscleGroup, 'Chest' | 'Back' | 'Shoulders' | 'Biceps' | 'Triceps' | 'Quads' | 'Hamstrings' | 'Glutes' | 'Calves' | 'Core' | 'Full body' | 'Other'> = {
  chest: 'Chest',
  back: 'Back',
  shoulders: 'Shoulders',
  biceps: 'Biceps',
  triceps: 'Triceps',
  quads: 'Quads',
  hamstrings: 'Hamstrings',
  glutes: 'Glutes',
  calves: 'Calves',
  core: 'Core',
  full_body: 'Full body',
  other: 'Other',
}

export type LibraryExercise = {
  id: string
  name: string
  description: string | null
  muscleGroup: MuscleGroup
  mode: 'reps' | 'isometric'
  legs: 'bipodal' | 'unipodal'
}

/** Session / UI title: `name type legs` (e.g. Squat Reps Bilateral). */
export function exerciseTitle(
  name: string,
  mode: LibraryExercise['mode'],
  legs: LibraryExercise['legs'],
  label: (key: 'Reps' | 'Isometric' | 'Bilateral' | 'Unipodal') => string = (key) => key,
): string {
  return `${name} ${label(mode === 'isometric' ? 'Isometric' : 'Reps')} ${label(legs === 'unipodal' ? 'Unipodal' : 'Bilateral')}`
}

/** Epley estimate: weight × (1 + reps / 30). Null when the set has no load or no reps. */
export function epley1rm(weightKg: number, reps: number | null): number | null {
  if (!reps || reps <= 0 || weightKg <= 0) return null
  return Math.round(weightKg * (1 + reps / 30) * 10) / 10
}

/** Sets, reps and kilogram volume of the exercises logged on a strength session. */
export function strengthLoad(exercises: StrengthSessionExercise[]): { sets: number; reps: number; volumeKg: number } {
  let sets = 0
  let reps = 0
  let volumeKg = 0
  for (const exercise of exercises) {
    for (const set of exercise.sets) {
      sets += 1
      const count = set.reps ?? (set.durationSec ? 1 : 0)
      reps += set.reps ?? 0
      volumeKg += count * set.weightKg
    }
  }
  return { sets, reps, volumeKg: Math.round(volumeKg * 10) / 10 }
}

/** Today when it falls in the week, otherwise the Monday. The date is asked only when the session is marked done. */
export function defaultDoneDay(week: string, now = new Date()): string {
  const today = formatDayInput(now)
  const days = weekDays(week)
  return today >= days[0] && today <= days[6] ? today : days[0]
}

function dayStamp(day: string): string {
  const [year, month, date] = day.split('-').map(Number)
  return new Date(year, (month || 1) - 1, date || 1, 12, 0, 0, 0).toISOString()
}

/** One logged set as the activity stores it. */
function setRow(exercise: StrengthSessionExercise, set: StrengthLoggedSet, index: number): StrengthSet {
  return {
    index,
    exercise: exercise.name,
    category: null,
    kind: 'active',
    reps: set.reps,
    weightKg: set.weightKg,
    durationSec: set.durationSec ?? 0,
    startSec: 0,
    rir: set.rir,
    exerciseId: exercise.exerciseId,
    ...(set.note ? { note: set.note } : {}),
  }
}

function strengthPayload(exercises: StrengthSessionExercise[]) {
  const sets = exercises.flatMap((exercise) => exercise.sets.map((set, index) => setRow(exercise, set, index)))
  const load = strengthLoad(exercises)
  const movingSec = sets.reduce((sum, set) => sum + (set.durationSec || 0), 0)
  const notes = exercises
    .filter((exercise) => exercise.note || exercise.restSec)
    .map((exercise) => ({
      exerciseId: exercise.exerciseId,
      name: exercise.name,
      ...(exercise.note ? { note: exercise.note } : {}),
      ...(exercise.restSec ? { restSec: exercise.restSec } : {}),
    }))
  const names = exercises.map((exercise) => exercise.name).filter(Boolean)
  return {
    name: names.length ? names.slice(0, 3).join(', ') : 'Strength',
    movingSec,
    metrics: {
      strength: {
        totalSets: load.sets,
        totalReps: load.reps,
        totalVolumeKg: load.volumeKg,
        sets,
        ...(notes.length ? { exerciseNotes: notes } : {}),
      },
    },
  }
}

/**
 * The calendar activity for a completed strength session. Same id for the same session, so marking it done again
 * replaces the previous log. It is never a watch file.
 */
export function strengthActivity(session: PlannedSession, day: string): Activity {
  const payload = strengthPayload(session.strength ?? [])
  return {
    id: `manual:${session.id}`,
    name: payload.name,
    type: 'Strength',
    sport: 'strength',
    date: dayStamp(day),
    movingSec: payload.movingSec,
    elapsedSec: payload.movingSec,
    distanceM: 0,
    elevationM: 0,
    avgHr: null,
    track: [],
    stream: [],
    source: 'manual',
    updatedAt: new Date().toISOString(),
    metrics: payload.metrics,
  }
}

/** Rebuilds a logged strength activity after editing its exercises (calendar detail, still done). */
export function withStrengthExercises(activity: Activity, exercises: StrengthSessionExercise[]): Activity {
  const payload = strengthPayload(exercises)
  return {
    ...activity,
    name: payload.name,
    movingSec: payload.movingSec,
    elapsedSec: payload.movingSec,
    updatedAt: new Date().toISOString(),
    metrics: { ...activity.metrics, ...payload.metrics },
  }
}

function loggedFrom(set: StrengthSet): StrengthLoggedSet {
  return {
    reps: set.reps,
    durationSec: set.durationSec > 0 ? set.durationSec : null,
    weightKg: set.weightKg ?? 0,
    rir: set.rir ?? null,
    ...(set.note ? { note: set.note } : {}),
  }
}

/**
 * Groups the sets of a manual strength activity into the same shape the planner session viewer uses.
 * Strength has no watch file to open; the calendar detail is this logged session.
 */
export function exercisesFromActivity(activity: Activity): StrengthSessionExercise[] {
  const sets = (activity.metrics?.strength?.sets ?? []).filter((set) => set.kind === 'active')
  const notes = new Map((activity.metrics?.strength?.exerciseNotes ?? []).map((note) => [note.exerciseId ?? note.name, note]))
  const order: string[] = []
  const byKey = new Map<string, StrengthSessionExercise>()
  for (const set of sets) {
    const key = set.exerciseId || set.exercise
    let exercise = byKey.get(key)
    if (!exercise) {
      const extra = notes.get(set.exerciseId || '') ?? notes.get(set.exercise)
      exercise = {
        exerciseId: set.exerciseId || key,
        name: set.exercise,
        note: extra?.note ?? null,
        ...(extra?.restSec ? { restSec: extra.restSec } : {}),
        sets: [],
      }
      byKey.set(key, exercise)
      order.push(key)
    }
    exercise.sets.push(loggedFrom(set))
  }
  return order.map((key) => byKey.get(key)!)
}

/**
 * The latest manual (or imported) performance of one library exercise, so the next session can start from it.
 * `exceptId` skips the session being edited (calendar detail), so "last time" is not the current log.
 */
/** Muscle groups of a logged strength session, in the order the exercises were done, each group once. */
export function strengthMuscleGroups(activity: Activity, library: { id: string; muscleGroup: MuscleGroup }[]): MuscleGroup[] {
  const byId = new Map(library.map((item) => [item.id, item.muscleGroup]))
  const seen = new Set<MuscleGroup>()
  const order: MuscleGroup[] = []
  for (const exercise of exercisesFromActivity(activity)) {
    const group = byId.get(exercise.exerciseId)
    if (!group || seen.has(group)) continue
    seen.add(group)
    order.push(group)
  }
  return order
}

/** The newest strength activity, skipping the one being edited. */
export function previousStrength(activities: Activity[], exceptId?: string | null): Activity | null {
  let best: Activity | null = null
  for (const activity of activities) {
    if (exceptId && activity.id === exceptId) continue
    if (activity.sport !== 'strength') continue
    if (!best || activity.date > best.date) best = activity
  }
  return best
}

export function lastDone(
  activities: Activity[],
  exerciseId: string,
  exceptId?: string | null,
): { date: string; sets: StrengthLoggedSet[] } | null {
  let best: Activity | null = null
  for (const activity of activities) {
    if (exceptId && activity.id === exceptId) continue
    if (activity.sport !== 'strength') continue
    const sets = activity.metrics?.strength?.sets ?? []
    if (!sets.some((set) => set.kind === 'active' && set.exerciseId === exerciseId)) continue
    if (!best || activity.date > best.date) best = activity
  }
  if (!best) return null
  const sets = (best.metrics?.strength?.sets ?? []).filter((set) => set.kind === 'active' && set.exerciseId === exerciseId).map(loggedFrom)
  const day = localDayKey(best.date)
  return sets.length ? { date: day ?? best.date, sets } : null
}

/** First set when an exercise is added: last set of the previous session, or the blank default. RIR stays empty until the athlete gives it. */
export function firstSetFromLast(
  mode: 'reps' | 'isometric',
  previous: StrengthLoggedSet[] | null | undefined,
): StrengthLoggedSet {
  const last = previous?.[previous.length - 1]
  if (!last) return mode === 'isometric' ? { reps: null, durationSec: 30, weightKg: 0, rir: null } : { reps: 8, durationSec: null, weightKg: 0, rir: null }
  return mode === 'isometric'
    ? { reps: null, durationSec: last.durationSec && last.durationSec > 0 ? last.durationSec : 30, weightKg: last.weightKg, rir: null }
    : { reps: last.reps && last.reps > 0 ? last.reps : 8, durationSec: null, weightKg: last.weightKg, rir: null }
}

/** Sets in the order done, joined while the weight stays the same: reps (or seconds) of each. */
export function setsByWeight(sets: StrengthLoggedSet[]): { weightKg: number; values: number[] }[] {
  const groups: { weightKg: number; values: number[] }[] = []
  for (const set of sets) {
    const value = set.reps ?? set.durationSec ?? 0
    const last = groups[groups.length - 1]
    if (last && last.weightKg === set.weightKg) last.values.push(value)
    else groups.push({ weightKg: set.weightKg, values: [value] })
  }
  return groups
}
