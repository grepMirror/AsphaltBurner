import { Fragment, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { useActivities } from '../lib/activities'
import { loadExerciseDone, saveExerciseDone } from '../lib/exerciseDone'
import { formatWhen } from '../lib/format'
import { fmtDate, num, plural, useT } from '../lib/i18n'
import { parseDay } from '../lib/period'
import { loadPlan, savePlan, type StrengthLoggedSet, type StrengthSessionExercise } from '../lib/plan'
import { loadProfiles } from '../lib/profiles'
import { createExercise, deleteExercise, fetchExercises, updateExercise, type ExerciseDraft } from '../lib/server/api'
import { MUSCLE_GROUPS, MUSCLE_LABEL, exercisesFromActivity, firstSetFromLast, lastDone, setsByWeight, previousStrength, strengthLoad, strengthMuscleGroups, withStrengthExercises, type LibraryExercise, type MuscleGroup } from '../lib/strengthLog'
import type { Activity } from '../types'
import { ContextMenu, menuPoint } from './ContextMenu'
import { CopySession } from './LapsBoard'
import { Field } from './PlanSession'
import { Modal } from './Modal'
import { SportIcon } from './SportIcon'
import { INPUT } from './ui'

const emptyDraft = (): ExerciseDraft => ({
  name: '',
  description: null,
  muscleGroup: 'other',
  mode: 'reps',
  legs: 'bipodal',
})

function blankSet(mode: LibraryExercise['mode']): StrengthLoggedSet {
  return firstSetFromLast(mode, null)
}

function setValue(set: StrengthLoggedSet, iso: boolean): number {
  return iso ? (set.durationSec ?? 0) : (set.reps ?? 0)
}

/** The next set repeats the work of the last one. RIR stays empty: only the athlete knows it. */
function copyNextSet(set: StrengthLoggedSet, iso: boolean): StrengthLoggedSet {
  return iso
    ? { reps: null, durationSec: set.durationSec, weightKg: set.weightKg, rir: null }
    : { reps: set.reps, durationSec: null, weightKg: set.weightKg, rir: null }
}

/** Color on the number only: the closer to failure, the warmer. */
function rirTone(rir: number | null): string {
  if (rir == null) return 'text-slate-500'
  if (rir <= 0) return 'text-rose-700'
  if (rir === 1) return 'text-amber-700'
  return 'text-slate-900'
}

/** 32.5 reads "32,5" in French; whole weights have no decimal. */
function kgText(kg: number): string {
  return num(kg, Number.isInteger(kg) ? 0 : 1)
}

function parseKg(text: string): number | null {
  const parsed = Number(text.replace(/\s/g, '').replace(',', '.'))
  return Number.isFinite(parsed) && parsed >= 0 && parsed <= 500 ? Math.round(parsed * 10) / 10 : null
}

function parseCount(text: string): number | null {
  const parsed = Math.round(Number(text.replace(/\s/g, '')))
  return Number.isFinite(parsed) && parsed >= 1 && parsed <= 500 ? parsed : null
}

const REST_DEFAULT = 60
/** Set number, kg, reps, RIR, remove. The header and every set share it, so the lines of the table meet. */
const SET_GRID = 'grid grid-cols-[1.75rem_minmax(0,1.1fr)_minmax(0,1fr)_3rem_2.25rem] items-stretch min-[480px]:grid-cols-[2.75rem_minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,0.6fr)_2.75rem]'
const CELL = 'h-11 border-l border-slate-200 transition-colors focus-within:bg-sky-50 focus-within:ring-2 focus-within:ring-inset focus-within:ring-sky-500/50'
const CELL_INPUT = 'h-full w-full text-center text-[15px] font-semibold'
/** One press of − or +. */
const KG_STEP = 2.5
const SEC_STEP = 5
/** How long a removed set can be put back. */
const UNDO_MS = 6000

function setLine(set: StrengthLoggedSet, repsLabel: string): string {
  const work = set.reps != null ? `${set.reps} ${repsLabel}` : `${set.durationSec ?? 0}s`
  const parts = [work, `${kgText(set.weightKg)} kg`]
  if (set.rir != null) parts.push(`RIR ${set.rir}`)
  return parts.join(' · ')
}

/** The circle-i used next to the heart-rate method, copied here so RIR can explain itself the same way. */
function InfoMark({ open, label, onToggle }: { open: boolean; label: string; onToggle: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-expanded={open}
      onClick={onToggle}
      className={`flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-full ring-1 ring-inset ${open ? 'text-sky-700 ring-sky-400' : 'text-slate-400 ring-slate-300 hover:text-slate-700'}`}
    >
      <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" aria-hidden="true">
        <circle cx="8" cy="8" r="6.25" fill="none" stroke="currentColor" strokeWidth="1.25" />
        <path d="M8 7.2v4" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" />
        <circle cx="8" cy="4.6" r="0.75" fill="currentColor" />
      </svg>
    </button>
  )
}

function CheckIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m3.5 8.5 3 3 6-7" />
    </svg>
  )
}

function CrossIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
      <path d="m3 3 8 8m0-8-8 8" />
    </svg>
  )
}

function TrashIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3.5 4.5h9M6.2 4.4V3.2h3.6v1.2M4.4 4.5l.5 8.2h6.2l.5-8.2" />
    </svg>
  )
}

function MoreIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <circle cx="8" cy="3" r="1.3" />
      <circle cx="8" cy="8" r="1.3" />
      <circle cx="8" cy="13" r="1.3" />
    </svg>
  )
}

/** Same soft chip as the planner session cards, one color per muscle. */
const MUSCLE_TINT: Record<MuscleGroup, { edge: string; chip: string; ink: string }> = {
  chest: { edge: 'border-l-rose-400', chip: 'bg-rose-100 text-rose-800', ink: 'text-rose-600' },
  back: { edge: 'border-l-sky-500', chip: 'bg-sky-100 text-sky-800', ink: 'text-sky-600' },
  shoulders: { edge: 'border-l-amber-400', chip: 'bg-amber-100 text-amber-800', ink: 'text-amber-600' },
  biceps: { edge: 'border-l-violet-400', chip: 'bg-violet-100 text-violet-800', ink: 'text-violet-600' },
  triceps: { edge: 'border-l-orange-400', chip: 'bg-orange-100 text-orange-800', ink: 'text-orange-600' },
  quads: { edge: 'border-l-teal-400', chip: 'bg-teal-100 text-teal-800', ink: 'text-teal-600' },
  hamstrings: { edge: 'border-l-emerald-400', chip: 'bg-emerald-100 text-emerald-800', ink: 'text-emerald-600' },
  glutes: { edge: 'border-l-pink-400', chip: 'bg-pink-100 text-pink-800', ink: 'text-pink-600' },
  calves: { edge: 'border-l-lime-500', chip: 'bg-lime-100 text-lime-800', ink: 'text-lime-700' },
  core: { edge: 'border-l-indigo-400', chip: 'bg-indigo-100 text-indigo-800', ink: 'text-indigo-600' },
  full_body: { edge: 'border-l-fuchsia-400', chip: 'bg-fuchsia-100 text-fuchsia-800', ink: 'text-fuchsia-600' },
  other: { edge: 'border-l-slate-300', chip: 'bg-slate-100 text-slate-600', ink: 'text-slate-500' },
}

/** The last library loaded, so opening the editor again shows names and muscles at once while it refreshes. */
let libraryCache: LibraryExercise[] = []

export function StrengthEditor({
  exercises,
  activities,
  onChange,
  exceptActivityId = null,
  sessionId = null,
}: {
  exercises: StrengthSessionExercise[]
  activities: Activity[]
  onChange: (next: StrengthSessionExercise[]) => void
  /** When editing a logged session, skip it so "last time" is a prior session. */
  exceptActivityId?: string | null
  /** The planned session being done: its exercises can be ticked off, on this device only. */
  sessionId?: string | null
}) {
  const t = useT()
  const [library, setLibrary] = useState<LibraryExercise[]>(libraryCache)
  useEffect(() => {
    libraryCache = library
  }, [library])
  const [error, setError] = useState<string | null>(null)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [creating, setCreating] = useState(false)
  const [editing, setEditing] = useState<LibraryExercise | null>(null)
  const [pastOpen, setPastOpen] = useState(false)
  const [doneIds, setDoneIds] = useState<string[]>(() => (sessionId ? loadExerciseDone(sessionId) : []))

  useEffect(() => {
    let live = true
    fetchExercises()
      .then((body) => {
        if (live) setLibrary(body.items as LibraryExercise[])
      })
      .catch((cause: unknown) => {
        if (live) setError(cause instanceof Error ? cause.message : t('Could not load exercises'))
      })
    return () => {
      live = false
    }
  }, [t])

  const byId = useMemo(() => new Map(library.map((item) => [item.id, item])), [library])

  // The session stores the library name. Mode and stance are shown as chips, not glued onto the name.
  useEffect(() => {
    if (library.length === 0) return
    let changed = false
    const next = exercises.map((logged) => {
      const known = byId.get(logged.exerciseId)
      if (!known || logged.name === known.name) return logged
      changed = true
      return { ...logged, name: known.name }
    })
    if (changed) onChange(next)
  }, [library, byId, exercises, onChange])

  const restFilled = useRef(false)
  useEffect(() => {
    if (restFilled.current || !exercises.some((item) => item.restSec == null)) {
      restFilled.current = true
      return
    }
    restFilled.current = true
    onChange(exercises.map((item) => (item.restSec == null ? { ...item, restSec: REST_DEFAULT } : item)))
  }, [exercises, onChange])

  const addExercise = (item: LibraryExercise) => {
    const previous = lastDone(activities, item.id, exceptActivityId)
    onChange([...exercises, { exerciseId: item.id, name: item.name, note: null, restSec: REST_DEFAULT, sets: [firstSetFromLast(item.mode, previous?.sets)] }])
    setPickerOpen(false)
  }

  const patch = (exerciseId: string, next: StrengthSessionExercise) => onChange(exercises.map((item) => (item.exerciseId === exerciseId ? next : item)))

  const removeFromLibrary = async (id: string) => {
    try {
      await deleteExercise(id)
      setLibrary((current) => current.filter((item) => item.id !== id))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not delete exercise'))
    }
  }

  const past = previousStrength(activities, exceptActivityId)
  const pastExercises = past ? exercisesFromActivity(past) : []
  const pastWhen = past ? formatWhen(past.date.includes('T') ? past.date : `${past.date}T12:00:00`) : ''

  const load = strengthLoad(exercises)
  const doneCount = exercises.filter((item) => doneIds.includes(item.exerciseId)).length

  return (
    <>
    <div className="mt-5 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm tabular-nums text-slate-600">
      {exercises.length > 0 ? (
        <p className="flex flex-wrap items-baseline gap-x-4">
          <span className="font-display text-lg font-bold text-slate-900">{load.volumeKg > 0 ? t('{volume} kg', { volume: kgText(load.volumeKg) }) : plural(load.sets, '{count} set', '{count} sets')}</span>
          {doneCount > 0 ? (
            <span className="font-semibold text-emerald-700">{t('{done} of {count} exercises done', { done: doneCount, count: exercises.length })}</span>
          ) : (
            <span>{plural(exercises.length, '{count} exercise', '{count} exercises')}</span>
          )}
          {load.volumeKg > 0 ? <span>{plural(load.sets, '{count} set', '{count} sets')}</span> : null}
        </p>
      ) : null}
      {past && pastExercises.length > 0 ? (
        <button type="button" onClick={() => setPastOpen(true)} className="-mx-2 rounded-lg px-2 py-1 text-sm font-semibold text-sky-700 transition-colors hover:bg-sky-50">
          {t('See last session, {date}', { date: shortDay(past.date) })}
        </button>
      ) : null}
    </div>
    <div className="mt-3 flex flex-col gap-4">
      {error ? <p className="text-sm text-rose-600">{error}</p> : null}
      {exercises.map((logged) => (
        <ExerciseCard
          key={logged.exerciseId}
          logged={logged}
          known={byId.get(logged.exerciseId) ?? null}
          previous={lastDone(activities, logged.exerciseId, exceptActivityId)}
          onChange={(next) => patch(logged.exerciseId, next)}
          done={doneIds.includes(logged.exerciseId)}
          onDone={sessionId ? (done) => setDoneIds(saveExerciseDone(sessionId, logged.exerciseId, done)) : undefined}
          onRemove={() => onChange(exercises.filter((item) => item.exerciseId !== logged.exerciseId))}
        />
      ))}

      <button
        type="button"
        onClick={() => setPickerOpen(true)}
        className="flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-sky-200 bg-canvas/80 py-3.5 text-xs font-bold text-sky-700 transition-all hover:border-sky-400 hover:bg-sky-50"
      >
        <span className="text-base leading-none">+</span> {t('Add exercise')}
      </button>

      {pickerOpen ? (
        <ExercisePicker
          library={library}
          taken={new Set(exercises.map((item) => item.exerciseId))}
          onClose={() => setPickerOpen(false)}
          onPick={addExercise}
          onCreate={() => {
            setPickerOpen(false)
            setCreating(true)
          }}
          onDelete={(id) => void removeFromLibrary(id)}
          onEdit={(item) => {
            setPickerOpen(false)
            setEditing(item)
          }}
        />
      ) : null}

      {creating ? (
        <ExerciseForm
          onClose={() => setCreating(false)}
          onSaved={(item) => {
            setLibrary((current) => [...current, item].sort((a, b) => a.name.localeCompare(b.name)))
            addExercise(item)
            setCreating(false)
          }}
        />
      ) : null}

      {editing ? (
        <ExerciseForm
          initial={editing}
          onClose={() => setEditing(null)}
          onSaved={(item) => {
            setLibrary((current) => current.map((row) => (row.id === item.id ? item : row)).sort((a, b) => a.name.localeCompare(b.name)))
            onChange(exercises.map((row) => (row.exerciseId === item.id ? { ...row, name: item.name } : row)))
            setEditing(null)
          }}
        />
      ) : null}

    </div>
    {pastOpen && past ? (
      <Modal wide title={t('Last strength session')} onClose={() => setPastOpen(false)}>
        <p className="mb-3 text-xs font-medium uppercase tracking-[0.14em] text-slate-400">{pastWhen}</p>
        <ol className="flex flex-col gap-3 pb-2">
          {pastExercises.map((logged) => {
            const known = byId.get(logged.exerciseId)
            const tint = MUSCLE_TINT[known?.muscleGroup ?? 'other']
            return (
              <li key={logged.exerciseId} className={`rounded-2xl border border-slate-200 border-l-4 bg-white p-4 ${tint.edge}`}>
                <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-900">
                  <SportIcon sport="strength" className={`h-4 w-4 ${tint.ink}`} />
                  {logged.name}
                  {known ? <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${tint.chip}`}>{t(MUSCLE_LABEL[known.muscleGroup])}</span> : null}
                </p>
                <ul className="mt-2 space-y-1 text-sm tabular-nums text-slate-600">
                  {logged.sets.map((set, index) => (
                    <li key={index}>
                      {index + 1}. {setLine(set, t('reps'))}
                    </li>
                  ))}
                </ul>
                {logged.restSec ? <p className={`mt-2 text-xs font-medium tabular-nums ${tint.ink}`}>{t('Rest between sets')} {logged.restSec}s</p> : null}
                {logged.note ? <p className="mt-2 text-xs text-slate-500">{logged.note}</p> : null}
              </li>
            )
          })}
        </ol>
      </Modal>
    ) : null}
    </>
  )
}

/** "16 déc." for a stored activity date, with or without a time. */
function shortDay(date: string): string {
  return fmtDate(date.includes('T') ? new Date(date) : parseDay(date), { day: 'numeric', month: 'short' })
}

/** A number of the table: type it, or press − and + beside it. */
function StepCell({ label, value, step, min, onStep, children }: { label: string; value: number; step: number; min: number; onStep: (value: number) => void; children: ReactNode }) {
  const t = useT()
  const button = (delta: number) => (
    <button
      type="button"
      aria-label={t(delta < 0 ? 'Decrease, {name}' : 'Increase, {name}', { name: label })}
      disabled={delta < 0 ? value <= min : value >= 500}
      // A phone keeps the field focused when a button is tapped: take what was typed first, then step from it.
      onPointerDown={(event) => {
        const field = event.currentTarget.parentElement?.querySelector('input')
        if (field && field === document.activeElement) field.blur()
      }}
      onClick={() => onStep(Math.min(500, Math.max(min, Math.round((value + delta) * 10) / 10)))}
      className="grid h-full w-[1.875rem] shrink-0 touch-manipulation place-items-center text-sky-700 transition-colors hover:bg-sky-100 focus-visible:bg-sky-100 focus-visible:outline-none active:bg-sky-200 disabled:pointer-events-none disabled:text-slate-300 min-[480px]:w-11"
    >
      <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
        <path d={delta < 0 ? 'M3 7h8' : 'M3 7h8M7 3v8'} />
      </svg>
    </button>
  )
  return (
    <div className={`${CELL} flex items-stretch`}>
      {button(-step)}
      {children}
      {button(step)}
    </div>
  )
}

/** One exercise as a small table whose cells are edited in place, with last time summed up in one line above it. */
function ExerciseCard({
  logged,
  known,
  previous,
  done,
  onChange,
  onDone,
  onRemove,
}: {
  logged: StrengthSessionExercise
  known: LibraryExercise | null
  previous: { date: string; sets: StrengthLoggedSet[] } | null
  done: boolean
  onChange: (next: StrengthSessionExercise) => void
  /** Missing for a session already completed: there is nothing left to tick off. */
  onDone?: (done: boolean) => void
  onRemove: () => void
}) {
  const t = useT()
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  const [help, setHelp] = useState<'description' | 'rir' | null>(null)
  const [noteOpen, setNoteOpen] = useState(false)
  /** The set just removed. Its row stays as an undo line, so nothing moves under the finger. */
  const [removed, setRemoved] = useState<{ index: number; set: StrengthLoggedSet } | null>(null)
  useEffect(() => {
    if (!removed) return
    const timer = window.setTimeout(() => setRemoved(null), UNDO_MS)
    return () => window.clearTimeout(timer)
  }, [removed])
  /** A value just changed, that the sets below do not have yet. */
  const [spread, setSpread] = useState<{ index: number; field: 'weight' | 'work' } | null>(null)

  const name = known?.name ?? logged.name
  const mode = known?.mode ?? (logged.sets.some((set) => set.durationSec != null && set.reps == null) ? 'isometric' : 'reps')
  const iso = mode === 'isometric'
  const tint = MUSCLE_TINT[known?.muscleGroup ?? 'other']
  const { sets } = logged
  const volume = iso ? sets.reduce((sum, set) => sum + (set.durationSec ?? 0), 0) : Math.round(sets.reduce((sum, set) => sum + set.weightKg * (set.reps ?? 0), 0) * 10) / 10

  const withWork = (set: StrengthLoggedSet, value: number): StrengthLoggedSet => (iso ? { ...set, durationSec: value, reps: null } : { ...set, reps: value, durationSec: null })
  const valueOf = (set: StrengthLoggedSet, field: 'weight' | 'work') => (field === 'weight' ? set.weightKg : setValue(set, iso))
  const patchSet = (index: number, next: StrengthLoggedSet) => onChange({ ...logged, sets: sets.map((set, at) => (at === index ? next : set)) })
  const commit = (index: number, field: 'weight' | 'work', value: number | null) => {
    if (value == null || value === valueOf(sets[index], field)) return
    patchSet(index, field === 'weight' ? { ...sets[index], weightKg: value } : withWork(sets[index], value))
    setSpread(sets.slice(index + 1).some((set) => valueOf(set, field) !== value) ? { index, field } : null)
  }

  const source = spread ? sets[spread.index] : undefined
  const spreadText = spread && source && sets.slice(spread.index + 1).some((set) => valueOf(set, spread.field) !== valueOf(source, spread.field)) ? (spread.field === 'weight' ? `${kgText(source.weightKg)} kg` : `${setValue(source, iso)} ${iso ? 's' : t('reps')}`) : null
  const applySpread = () => {
    if (!spread || !source) return
    const value = valueOf(source, spread.field)
    onChange({ ...logged, sets: sets.map((set, at) => (at <= spread.index ? set : spread.field === 'weight' ? { ...set, weightKg: value } : withWork(set, value))) })
    setSpread(null)
  }

  // One piece per weight: "3 × 8 à 30 kg" when the reps were the same, "8, 8, 6 à 45 kg" when they changed.
  const lastPieces = setsByWeight(previous?.sets ?? []).map(({ weightKg, values }) => {
    const same = values.every((value) => value === values[0])
    const amount = same && values.length > 1 ? `${values.length} × ${values[0]}` : values.join(', ')
    const work = iso ? `${amount} s` : same && values.length > 1 ? amount : `${amount} ${t('reps')}`
    if (weightKg > 0) return t('{work} at {weight} kg', { work, weight: kgText(weightKg) })
    return iso ? work : t('{work} at bodyweight', { work })
  })

  const removeSet = (index: number) => {
    setSpread(null)
    setRemoved({ index, set: sets[index] })
    onChange({ ...logged, sets: sets.filter((_, at) => at !== index) })
  }
  const undoRemove = () => {
    if (!removed) return
    onChange({ ...logged, sets: [...sets.slice(0, removed.index), removed.set, ...sets.slice(removed.index)] })
    setRemoved(null)
  }
  const undoRow = removed ? (
    <li key="removed" role="status" className="flex h-11 items-center justify-center gap-3 border-t border-slate-200 bg-slate-50 text-sm text-slate-600">
      {t('Set {n} removed', { n: removed.index + 1 })}
      <button type="button" onClick={undoRemove} className="rounded-lg px-2.5 py-1.5 font-semibold text-sky-700 hover:bg-sky-100">
        {t('Undo')}
      </button>
    </li>
  ) : null

  const volumeText = volume > 0 ? (iso ? `${num(volume)} s` : `${kgText(volume)} kg`) : null

  // Finished: one line, so the next exercise moves up. The whole line opens it again.
  if (done && onDone) {
    return (
      <section aria-label={name}>
        <button
          type="button"
          onClick={() => onDone(false)}
          className="flex w-full items-center gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-3 py-3 text-left transition-colors hover:border-emerald-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-500/50 sm:px-4"
        >
          <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-emerald-600 text-white">
            <CheckIcon />
          </span>
          <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-3">
            <span className="text-base font-semibold leading-tight text-slate-900">{name}</span>
            <span className="text-xs tabular-nums text-slate-600">
              {plural(sets.length, '{count} set', '{count} sets')}
              {volumeText ? `, ${volumeText}` : ''}
            </span>
          </span>
          <span className="shrink-0 text-xs font-semibold text-emerald-800">{t('Reopen')}</span>
        </button>
      </section>
    )
  }

  return (
    <section aria-label={name} className={`relative rounded-2xl border border-l-4 border-slate-200 bg-white p-3 sm:p-4 ${tint.edge}`}>
      <div className="flex items-center gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <h2 className="min-w-0 break-words text-base font-semibold leading-tight text-slate-900">{name}</h2>
          {known?.description ? (
            <InfoMark open={help === 'description'} label={t('About {name}', { name })} onToggle={() => setHelp((current) => (current === 'description' ? null : 'description'))} />
          ) : null}
          {known ? <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${tint.chip}`}>{t(MUSCLE_LABEL[known.muscleGroup])}</span> : null}
          {/* Reps on both legs is the usual case, so only the exceptions are written. */}
          {known?.legs === 'unipodal' ? <span className="shrink-0 text-xs text-slate-500">{t('Unipodal')}</span> : null}
          {iso ? <span className="hidden shrink-0 text-xs text-slate-500 sm:inline">{t('Isometric')}</span> : null}
        </div>
        <span className="ml-auto shrink-0 text-xs font-medium tabular-nums text-slate-500">{volumeText}</span>
        <button
          type="button"
          aria-label={t('Options for {name}', { name })}
          aria-haspopup="menu"
          onClick={(event) => setMenu(menuPoint(event, event.currentTarget))}
          className="-mr-1 grid h-8 w-8 shrink-0 place-items-center rounded-lg text-slate-500 hover:bg-sky-50 hover:text-sky-700"
        >
          <MoreIcon />
        </button>
      </div>

      {help === 'description' && known?.description ? <p className="mt-1 rounded-lg bg-slate-50 p-3 text-xs leading-relaxed text-slate-600">{known.description}</p> : null}

      {previous && lastPieces.length > 0 ? (
        <p className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs tabular-nums text-slate-600">
          <span className="mr-0.5">{t('Last time, {date}', { date: shortDay(previous.date) })}</span>
          {lastPieces.map((piece, index) => (
            <span key={index} className="rounded-md bg-slate-100 px-2 py-1 font-medium text-slate-700">
              {piece}
            </span>
          ))}
        </p>
      ) : null}

      <div className="mt-3 overflow-hidden rounded-xl border border-slate-200">
        <div className={`${SET_GRID} h-9 !items-center bg-slate-50 text-center text-xs text-slate-600`}>
          <span className="max-[479px]:sr-only">{t('Set')}</span>
          <span className="min-[480px]:hidden" />
          <span>kg</span>
          <span>{iso ? t('seconds') : t('reps')}</span>
          <span className="flex items-center justify-center gap-1">
            {t('RIR')}
            <InfoMark open={help === 'rir'} label={t('Reps in reserve')} onToggle={() => setHelp((current) => (current === 'rir' ? null : 'rir'))} />
          </span>
          <span />
        </div>
        {help === 'rir' ? (
          <p className="border-t border-slate-200 px-3 py-2.5 text-xs leading-relaxed text-slate-600">
            {t('RIR is how many more reps you could still have done. 0 means you stopped at the last rep you could do.')}
          </p>
        ) : null}

        <ol>
          {sets.map((set, index) => {
            const label = `${name}, ${t('set {n}', { n: index + 1 })}`
            return (
              <Fragment key={index}>
                {removed?.index === index ? undoRow : null}
                <li className={`${SET_GRID} border-t border-slate-200`}>
                  <span className="grid place-items-center text-sm tabular-nums text-slate-500">{index + 1}</span>
                  <StepCell label={`${label}, ${t('Weight')}`} value={set.weightKg} step={KG_STEP} min={0} onStep={(value) => commit(index, 'weight', value)}>
                    <Field label={`${label}, ${t('Weight')}`} value={set.weightKg} format={kgText} parse={parseKg} onCommit={(value) => commit(index, 'weight', value)} className="min-w-0 flex-1" inputClass={CELL_INPUT} />
                  </StepCell>
                  <StepCell label={`${label}, ${iso ? t('Hold time') : t('Reps')}`} value={setValue(set, iso)} step={iso ? SEC_STEP : 1} min={1} onStep={(value) => commit(index, 'work', value)}>
                    <Field label={`${label}, ${iso ? t('Hold time') : t('Reps')}`} value={setValue(set, iso)} format={String} parse={parseCount} onCommit={(value) => commit(index, 'work', value)} inputMode="numeric" className="min-w-0 flex-1" inputClass={CELL_INPUT} />
                  </StepCell>
                  <select
                    aria-label={`${label}, ${t('Reps in reserve')}`}
                    value={set.rir ?? ''}
                    onChange={(event) => patchSet(index, { ...set, rir: event.target.value === '' ? null : Number(event.target.value) })}
                    className={`${CELL} w-full cursor-pointer hover:bg-sky-50 appearance-none bg-transparent text-center text-[15px] font-semibold tabular-nums outline-none [text-align-last:center] ${rirTone(set.rir)}`}
                  >
                    <option value="">–</option>
                    {[0, 1, 2, 3].map((value) => (
                      <option key={value} value={value}>
                        {value}
                      </option>
                    ))}
                    {/* Anything above 4 was logged elsewhere: keep its value. */}
                    <option value={Math.max(4, set.rir ?? 4)}>4+</option>
                  </select>
                  {/* The last set stays: removing the whole exercise is in the menu above. */}
                  {sets.length > 1 ? (
                    <button
                      type="button"
                      aria-label={`${t('Remove set')}, ${label}`}
                      title={t('Remove set')}
                      onClick={() => removeSet(index)}
                      className="grid place-items-center border-l border-slate-200 text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600 focus-visible:bg-rose-50 focus-visible:text-rose-600 focus-visible:outline-none"
                    >
                      <CrossIcon />
                    </button>
                  ) : (
                    <span className="border-l border-slate-200" />
                  )}
                </li>
              </Fragment>
            )
          })}
          {removed && removed.index >= sets.length ? undoRow : null}
        </ol>
        <button
          type="button"
          onClick={() => {
            const last = sets[sets.length - 1]
            setRemoved(null)
            onChange({ ...logged, sets: [...sets, last ? copyNextSet(last, iso) : blankSet(mode)] })
          }}
          className="h-11 w-full border-t border-slate-200 text-sm font-semibold text-sky-700 transition-colors hover:bg-sky-50 focus-visible:bg-sky-50 focus-visible:outline-none"
        >
          + {t('Add set')}
        </button>
      </div>

      {noteOpen || logged.note ? (
        <textarea
          aria-label={`${name}, ${t('Note')}`}
          placeholder={t('Note')}
          value={logged.note ?? ''}
          rows={2}
          autoFocus={noteOpen}
          onChange={(event) => onChange({ ...logged, note: event.target.value || null })}
          onFocus={() => setNoteOpen(true)}
          onBlur={() => setNoteOpen(false)}
          className={`${INPUT} mt-3`}
        />
      ) : null}

      <div className="mt-2 flex items-center justify-between gap-2 text-xs font-semibold text-sky-700">
        <Field
          label={`${name}, ${t('Rest between sets')}`}
          value={logged.restSec ?? null}
          optional
          format={String}
          parse={(text) => {
            const parsed = Number(text)
            return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : null
          }}
          onCommit={(restSec) => onChange({ ...logged, restSec: restSec ?? undefined })}
          prefix={t('Rest')}
          suffix="s"
          inputMode="numeric"
          inputClass="h-8 w-12 border border-slate-200 text-center text-sm font-semibold focus:border-sky-500"
          className="!items-center font-normal text-slate-500"
        />
        {logged.note || noteOpen ? null : (
          <button type="button" onClick={() => setNoteOpen(true)} className="-mr-1 rounded-lg px-2 py-2 hover:bg-sky-50">
            + {t('Note')}
          </button>
        )}
      </div>

      {onDone ? (
        <button
          type="button"
          onClick={() => {
            setSpread(null)
            onDone(true)
          }}
          className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/60 py-2.5 text-sm font-semibold text-emerald-800 transition-colors hover:border-emerald-300 hover:bg-emerald-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-500/50"
        >
          <CheckIcon />
          {t('Exercise done')}
        </button>
      ) : null}

      {/* Over the card's edge: it must not move the cell or button being pressed. */}
      {spreadText ? (
        <div className="pointer-events-none absolute inset-x-0 -bottom-6 z-10 flex justify-center">
          <button type="button" onClick={applySpread} className="pointer-events-auto rounded-full bg-sky-600 px-4 py-2 text-xs font-semibold text-white shadow-sky-sm hover:bg-sky-700">
            {t('Use {value} for the sets below', { value: spreadText })}
          </button>
        </div>
      ) : null}

      {menu ? (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          label={name}
          onClose={() => setMenu(null)}
          items={[{ label: t('Remove exercise'), danger: true, icon: <TrashIcon />, onSelect: onRemove }]}
        />
      ) : null}
    </section>
  )
}

function ExercisePicker({
  library,
  taken,
  onClose,
  onPick,
  onCreate,
  onDelete,
  onEdit,
}: {
  library: LibraryExercise[]
  taken: Set<string>
  onClose: () => void
  onPick: (item: LibraryExercise) => void
  onCreate: () => void
  onDelete: (id: string) => void
  onEdit: (item: LibraryExercise) => void
}) {
  const t = useT()
  const [query, setQuery] = useState('')
  const [group, setGroup] = useState<MuscleGroup | 'all'>('all')
  const press = useRef<{ id: string; pointerId: number; timer: number; x: number; y: number } | null>(null)
  const suppressClick = useRef(false)
  const chipScroll = useRef<HTMLDivElement>(null)
  const chipDrag = useRef<{ pointerId: number; startX: number; startLeft: number; moved: boolean } | null>(null)
  const skipChipClick = useRef(false)
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null)
  const [chipDragging, setChipDragging] = useState(false)
  const needle = query.trim().toLowerCase()
  const groupsInLibrary = useMemo(
    () => MUSCLE_GROUPS.filter((id) => library.some((item) => item.muscleGroup === id)),
    [library],
  )
  const choices = library.filter(
    (item) => (group === 'all' || item.muscleGroup === group) && (!needle || item.name.toLowerCase().includes(needle)),
  )

  useEffect(
    () => () => {
      if (press.current) window.clearTimeout(press.current.timer)
    },
    [],
  )

  useEffect(() => {
    const el = chipScroll.current
    if (!el) return
    const onWheel = (event: WheelEvent) => {
      if (el.scrollWidth <= el.clientWidth) return
      if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return
      event.preventDefault()
      el.scrollLeft += event.deltaY
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [groupsInLibrary.length])

  const pickGroup = (next: MuscleGroup | 'all') => {
    if (skipChipClick.current) {
      skipChipClick.current = false
      return
    }
    setGroup(next)
  }

  const onChipStripPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== 'mouse' || event.button !== 0) return
    chipDrag.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startLeft: event.currentTarget.scrollLeft,
      moved: false,
    }
  }

  const onChipStripPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = chipDrag.current
    if (!drag || drag.pointerId !== event.pointerId) return
    const dx = event.clientX - drag.startX
    if (!drag.moved) {
      if (Math.abs(dx) < 6) return
      drag.moved = true
      skipChipClick.current = true
      setChipDragging(true)
      event.currentTarget.setPointerCapture(event.pointerId)
    }
    event.currentTarget.scrollLeft = drag.startLeft - dx
  }

  const onChipStripPointerEnd = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = chipDrag.current
    if (!drag || drag.pointerId !== event.pointerId) return
    chipDrag.current = null
    setChipDragging(false)
  }

  const openMenu = (id: string, x: number, y: number) => {
    suppressClick.current = true
    setMenu({ id, x, y })
  }

  const onPointerDown = (event: ReactPointerEvent<HTMLButtonElement>, id: string) => {
    if (event.button !== 0) return
    const pointerId = event.pointerId
    const timer = window.setTimeout(() => {
      const current = press.current
      if (!current || current.pointerId !== pointerId) return
      press.current = null
      openMenu(id, current.x, current.y)
    }, 450)
    press.current = { id, pointerId, timer, x: event.clientX, y: event.clientY }
  }

  const onPointerMove = (event: ReactPointerEvent) => {
    const current = press.current
    if (!current || current.pointerId !== event.pointerId) return
    if (Math.hypot(event.clientX - current.x, event.clientY - current.y) > 10) {
      window.clearTimeout(current.timer)
      press.current = null
    }
  }

  const onPointerEnd = (event: ReactPointerEvent) => {
    const current = press.current
    if (!current || current.pointerId !== event.pointerId) return
    window.clearTimeout(current.timer)
    press.current = null
  }

  return (
    <Modal title={t('Add exercise')} onClose={onClose}>
      <div className="flex flex-col gap-3 px-5 pb-5">
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t('Search exercises')}
          autoFocus
          className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-sky-300"
        />
        {groupsInLibrary.length > 0 ? (
          <div
            ref={chipScroll}
            onPointerDown={onChipStripPointerDown}
            onPointerMove={onChipStripPointerMove}
            onPointerUp={onChipStripPointerEnd}
            onPointerCancel={onChipStripPointerEnd}
            className={`-mx-1 overflow-x-auto px-1 pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${chipDragging ? 'cursor-grabbing' : 'cursor-grab'}`}
          >
            <div className="flex w-max gap-1.5">
              <button
                type="button"
                aria-pressed={group === 'all'}
                onClick={() => pickGroup('all')}
                className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold ${group === 'all' ? 'bg-sky-500 text-white' : 'bg-slate-100 text-slate-600'}`}
              >
                {t('All')}
              </button>
              {groupsInLibrary.map((id) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={group === id}
                  onClick={() => pickGroup(id)}
                  className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold ${group === id ? 'bg-sky-500 text-white' : 'bg-slate-100 text-slate-600'}`}
                >
                  {t(MUSCLE_LABEL[id])}
                </button>
              ))}
            </div>
          </div>
        ) : null}
        {choices.length === 0 ? <p className="text-sm text-slate-400">{library.length === 0 ? t('No exercises yet') : t('No matching exercise')}</p> : null}
        <ul className="max-h-64 overflow-y-auto">
          {choices.map((item) => {
            const already = taken.has(item.id)
            return (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => {
                    if (menu || suppressClick.current) {
                      suppressClick.current = false
                      return
                    }
                    if (already) return
                    onPick(item)
                  }}
                  onContextMenu={(event) => {
                    event.preventDefault()
                    const point = menuPoint(event, event.currentTarget)
                    openMenu(item.id, point.x, point.y)
                  }}
                  onPointerDown={(event) => onPointerDown(event, item.id)}
                  onPointerMove={onPointerMove}
                  onPointerUp={onPointerEnd}
                  onPointerCancel={onPointerEnd}
                  className={`flex w-full items-center justify-between gap-3 rounded-xl px-2 py-2.5 text-left ${already ? 'cursor-default opacity-50' : 'hover:bg-sky-50'}`}
                >
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium text-slate-800">{item.name}</span>
                    {item.mode === 'isometric' || item.legs === 'unipodal' ? (
                      <span className="block text-xs text-slate-500">
                        {[item.mode === 'isometric' ? t('Isometric') : null, item.legs === 'unipodal' ? t('Unipodal') : null].filter(Boolean).join(', ')}
                      </span>
                    ) : null}
                  </span>
                  <span className="shrink-0 text-xs text-slate-400">{t(MUSCLE_LABEL[item.muscleGroup])}</span>
                </button>
              </li>
            )
          })}
        </ul>
        <button type="button" onClick={onCreate} className="rounded-2xl border border-sky-200 bg-sky-50 py-3 text-sm font-semibold text-sky-800">
          {t('Create exercise')}
        </button>
      </div>
      {menu ? (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          label={t('Exercise')}
          onClose={() => setMenu(null)}
          items={[
            {
              label: t('Edit exercise'),
              onSelect: () => {
                const item = library.find((row) => row.id === menu.id)
                if (item) onEdit(item)
              },
            },
            {
              label: t('Delete exercise'),
              danger: true,
              icon: <TrashIcon />,
              onSelect: () => onDelete(menu.id),
            },
          ]}
        />
      ) : null}
    </Modal>
  )
}

function ExerciseForm({
  initial,
  onClose,
  onSaved,
}: {
  initial?: LibraryExercise | null
  onClose: () => void
  onSaved: (item: LibraryExercise) => void
}) {
  const t = useT()
  const [draft, setDraft] = useState<ExerciseDraft>(() =>
    initial
      ? { name: initial.name, description: initial.description, muscleGroup: initial.muscleGroup as MuscleGroup, mode: initial.mode, legs: initial.legs }
      : emptyDraft(),
  )
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [help, setHelp] = useState<'mode' | 'stance' | null>(null)

  const save = async () => {
    setBusy(true)
    setError(null)
    const body = { ...draft, name: draft.name.trim(), description: draft.description?.trim() || null }
    try {
      const saved = initial ? await updateExercise(initial.id, body) : await createExercise(body)
      onSaved(saved as LibraryExercise)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not save exercise'))
      setBusy(false)
    }
  }

  return (
    <Modal title={initial ? t('Edit exercise') : t('Create exercise')} onClose={onClose}>
      <div className="flex flex-col gap-3 px-5 pb-5">
        <label className="flex flex-col gap-1 text-xs text-slate-500">
          {t('Exercise name')}
          <input value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} className="rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 outline-none focus:border-sky-300" />
        </label>
        <label className="flex flex-col gap-1 text-xs text-slate-500">
          {t('Description')}
          <textarea value={draft.description ?? ''} rows={2} onChange={(event) => setDraft({ ...draft, description: event.target.value || null })} className="rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 outline-none focus:border-sky-300" />
        </label>
        <label className="flex flex-col gap-1 text-xs text-slate-500">
          {t('Muscle group')}
          <select
            value={draft.muscleGroup}
            onChange={(event) => setDraft({ ...draft, muscleGroup: event.target.value as MuscleGroup })}
            className="rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 outline-none"
          >
            {MUSCLE_GROUPS.map((group) => (
              <option key={group} value={group}>
                {t(MUSCLE_LABEL[group])}
              </option>
            ))}
          </select>
        </label>
        <ChoiceGroup
          label={t('Exercise mode')}
          helpLabel={t('Exercise mode')}
          helpOpen={help === 'mode'}
          onHelpToggle={() => setHelp((current) => (current === 'mode' ? null : 'mode'))}
          helpText={t('Exercise mode help')}
        >
          <Choice label={t('Reps')} on={draft.mode === 'reps'} onClick={() => setDraft({ ...draft, mode: 'reps' })} />
          <Choice label={t('Isometric')} on={draft.mode === 'isometric'} onClick={() => setDraft({ ...draft, mode: 'isometric' })} />
        </ChoiceGroup>
        <ChoiceGroup
          label={t('Stance')}
          helpLabel={t('Stance')}
          helpOpen={help === 'stance'}
          onHelpToggle={() => setHelp((current) => (current === 'stance' ? null : 'stance'))}
          helpText={t('Stance help')}
        >
          <Choice label={t('Bilateral')} on={draft.legs === 'bipodal'} onClick={() => setDraft({ ...draft, legs: 'bipodal' })} />
          <Choice label={t('Unipodal')} on={draft.legs === 'unipodal'} onClick={() => setDraft({ ...draft, legs: 'unipodal' })} />
        </ChoiceGroup>
        {error ? <p className="text-sm text-rose-600">{error === 'Too many exercises' ? t('Exercise library is full (40).') : error}</p> : null}
        <button type="button" disabled={busy || !draft.name.trim()} onClick={() => void save()} className="rounded-2xl bg-sky-500 py-3 text-sm font-semibold text-white disabled:opacity-50">
          {t('Save exercise')}
        </button>
      </div>
    </Modal>
  )
}

function ChoiceGroup({
  label,
  helpLabel,
  helpOpen,
  onHelpToggle,
  helpText,
  children,
}: {
  label: string
  helpLabel: string
  helpOpen: boolean
  onHelpToggle: () => void
  helpText: string
  children: ReactNode
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-1.5">
        <span className="text-xs font-medium text-slate-500">{label}</span>
        <InfoMark open={helpOpen} label={helpLabel} onToggle={onHelpToggle} />
      </div>
      <div className="flex flex-wrap gap-2">{children}</div>
      {helpOpen ? <p className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs leading-relaxed text-slate-500">{helpText}</p> : null}
    </div>
  )
}

function Choice({ label, on, onClick }: { label: string; on: boolean; onClick: () => void }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} className={`rounded-full px-3 py-1 text-xs font-semibold ${on ? 'bg-sky-500 text-white' : 'bg-slate-100 text-slate-600'}`}>
      {label}
    </button>
  )
}

export function StrengthReadout({ exercises }: { exercises: StrengthSessionExercise[] }) {
  const t = useT()
  if (exercises.length === 0) return <p className="text-sm text-slate-400">{t('No exercises yet')}</p>
  return (
    <ol className="flex flex-col gap-3">
      {exercises.map((exercise) => (
        <li key={exercise.exerciseId} className="rounded-2xl border border-slate-200 bg-white p-4 text-sm">
          <p className="font-semibold text-slate-900">{exercise.name}</p>
          <ul className="mt-2 space-y-1 text-slate-600">
            {exercise.sets.map((set, index) => (
              <li key={index} className="tabular-nums">
                {setLine(set, t('reps'))}
              </li>
            ))}
          </ul>
          {exercise.restSec ? <p className="mt-2 text-xs tabular-nums text-slate-500">{t('Rest between sets')} {exercise.restSec}s</p> : null}
          {exercise.note ? <p className="mt-2 text-xs text-slate-500">{exercise.note}</p> : null}
        </li>
      ))}
    </ol>
  )
}

/** Calendar / activity list detail for a strength log: editable even when the session is already done. */
export function StrengthActivityView({
  activity,
  onBack,
  backLabel,
  onDeleted,
}: {
  activity: Activity
  onBack: () => void
  backLabel: string
  onDeleted?: () => void
}) {
  const t = useT()
  const { activities, recordActivity, removeActivity } = useActivities()
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [exercises, setExercises] = useState(() => exercisesFromActivity(activity))
  const [library, setLibrary] = useState<LibraryExercise[]>([])
  const saveTimer = useRef<number | null>(null)
  const pendingSave = useRef<(() => void) | null>(null)
  const current = useMemo(() => withStrengthExercises(activity, exercises), [activity, exercises])
  /** "Last time" means before this session, not the newest one overall. */
  const earlier = useMemo(() => activities.filter((item) => item.date < activity.date), [activities, activity.date])
  const groups = strengthMuscleGroups(current, library)
  const title = groups.length > 0 ? groups.map((group) => t(MUSCLE_LABEL[group])).join(', ') : current.name

  useEffect(() => {
    setExercises(exercisesFromActivity(activity))
  }, [activity.id])

  useEffect(() => {
    let live = true
    fetchExercises()
      .then((body) => {
        if (live) setLibrary(body.items as LibraryExercise[])
      })
      .catch(() => {
        if (live) setLibrary([])
      })
    return () => {
      live = false
    }
  }, [])

  useEffect(
    () => () => {
      if (saveTimer.current) window.clearTimeout(saveTimer.current)
      // Leaving right after a change: save it now.
      pendingSave.current?.()
    },
    [],
  )

  const onChange = (next: StrengthSessionExercise[]) => {
    setExercises(next)
    // Debounce: note fields fire on every key; sets commit once.
    if (saveTimer.current) window.clearTimeout(saveTimer.current)
    pendingSave.current = () => {
      pendingSave.current = null
      const updated = withStrengthExercises(activity, next)
      const profileId = loadProfiles().activeId
      const sessions = loadPlan(profileId)
      const synced = sessions.map((session) => (session.activityId === activity.id ? { ...session, strength: next } : session))
      if (synced.some((session, index) => session !== sessions[index])) savePlan(profileId, synced)
      void recordActivity(updated)
    }
    saveTimer.current = window.setTimeout(() => pendingSave.current?.(), 250)
  }

  const remove = async () => {
    setBusy(true)
    // A waiting save would bring the deleted session back.
    if (saveTimer.current) window.clearTimeout(saveTimer.current)
    pendingSave.current = null
    try {
      await removeActivity(activity.id)
      const profileId = loadProfiles().activeId
      const sessions = loadPlan(profileId)
      const linked = sessions.map((session) =>
        session.activityId === activity.id ? { ...session, status: 'planned' as const, activityId: null } : session,
      )
      if (linked.some((session, index) => session !== sessions[index])) savePlan(profileId, linked)
      setConfirm(false)
      onDeleted?.()
      onBack()
    } catch {
      setBusy(false)
    }
  }

  return (
    <div className="mx-auto w-full max-w-2xl">
      <button type="button" onClick={onBack} className="text-sm font-semibold text-sky-700 hover:text-sky-900">
        {backLabel}
      </button>
      <div className="mt-6 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <SportIcon sport="strength" className="h-4 w-4 text-pink-400" />
            {t('Strength')}
          </div>
          <p className="mt-1 text-lg font-semibold text-slate-900">{title}</p>
          <p className="mt-1 text-xs text-slate-400">
            {formatWhen(activity.date)}
          </p>
        </div>
        <CopySession activity={current} />
      </div>
      <StrengthEditor exercises={exercises} activities={earlier} onChange={onChange} exceptActivityId={activity.id} />
      <button type="button" onClick={() => setConfirm(true)} className="mt-8 w-full py-2 text-sm text-slate-400 hover:text-rose-500">
        {t('Delete session')}
      </button>
      {confirm ? (
        <Modal title={t('Delete session')} onClose={() => { if (!busy) setConfirm(false) }}>
          <p className="px-5 text-sm text-slate-900">
            {t('Delete this strength session?')} {t('This cannot be undone.')}
          </p>
          <div className="mt-5 flex justify-end gap-2 px-5 pb-5">
            <button type="button" disabled={busy} autoFocus onClick={() => setConfirm(false)} className="rounded-full px-4 py-2.5 text-sm font-semibold text-slate-600 hover:bg-sky-50 disabled:opacity-50">
              {t('Keep it')}
            </button>
            <button type="button" disabled={busy} onClick={() => void remove()} className="rounded-full bg-rose-500 px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
              {t('Delete session')}
            </button>
          </div>
        </Modal>
      ) : null}
    </div>
  )
}
