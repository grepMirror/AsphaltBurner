/**
 * Exercises ticked off while doing a planned strength session.
 * Kept on this device only: it is a marker for the gym, not part of the plan, so it is never sent to the account.
 */
const KEY = 'asphaltburner.exerciseDone.v1'
const KEEP_MS = 7 * 24 * 60 * 60 * 1000

export type DoneStore = Record<string, { at: number; ids: string[] }>

/** Adds or removes one mark, and drops sessions not touched for a week. */
export function markExercise(store: DoneStore, sessionId: string, exerciseId: string, done: boolean, now: number): DoneStore {
  const next: DoneStore = {}
  for (const [id, entry] of Object.entries(store)) if (id !== sessionId && now - entry.at < KEEP_MS) next[id] = entry
  const ids = (store[sessionId]?.ids ?? []).filter((id) => id !== exerciseId)
  if (done) ids.push(exerciseId)
  if (ids.length > 0) next[sessionId] = { at: now, ids }
  return next
}

function load(): DoneStore {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}')
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    return Object.fromEntries(Object.entries(parsed as DoneStore).filter(([, entry]) => Array.isArray(entry?.ids) && typeof entry.at === 'number'))
  } catch {
    return {}
  }
}

export function loadExerciseDone(sessionId: string): string[] {
  return load()[sessionId]?.ids ?? []
}

export function saveExerciseDone(sessionId: string, exerciseId: string, done: boolean): string[] {
  const next = markExercise(load(), sessionId, exerciseId, done, Date.now())
  try {
    localStorage.setItem(KEY, JSON.stringify(next))
  } catch {
    /* storage full or blocked: the mark lasts until the page closes */
  }
  return next[sessionId]?.ids ?? []
}
