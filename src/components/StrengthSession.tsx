import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { useActivities } from '../lib/activities'
import { formatWhen } from '../lib/format'
import { useT } from '../lib/i18n'
import { loadPlan, savePlan, type StrengthLoggedSet, type StrengthSessionExercise } from '../lib/plan'
import { loadProfiles } from '../lib/profiles'
import { createExercise, deleteExercise, fetchExercises, updateExercise, type ExerciseDraft } from '../lib/server/api'
import { MUSCLE_GROUPS, MUSCLE_LABEL, exerciseTitle, exercisesFromActivity, lastDone, previousStrength, strengthLoad, withStrengthExercises, type LibraryExercise, type MuscleGroup } from '../lib/strengthLog'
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
  return mode === 'isometric' ? { reps: null, durationSec: 30, weightKg: 0, rir: null } : { reps: 8, durationSec: null, weightKg: 0, rir: null }
}

const REST_DEFAULT = 60
/** White box so reps, weight and RIR read as separate fields on the gray row. */
const SET_FIELD = 'shrink-0 rounded-md border border-slate-200 bg-white px-1 py-0.5 focus-within:border-sky-400 sm:px-1.5'

function setLine(set: StrengthLoggedSet, repsLabel: string): string {
  const work = set.reps != null ? `${set.reps} ${repsLabel}` : `${set.durationSec ?? 0}s`
  const parts = [work, `${set.weightKg} kg`]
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

function TrashIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3.5 4.5h9M6.2 4.4V3.2h3.6v1.2M4.4 4.5l.5 8.2h6.2l.5-8.2" />
    </svg>
  )
}

function ClockIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
      <circle cx="8" cy="8" r="5.5" />
      <path d="M8 5.2V8l2 1.4" />
    </svg>
  )
}

function NoteIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 3.5h6.2L13 6.2V12.5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1z" />
      <path d="M10 3.6V6.2H12.8M5.2 9h5.6M5.2 11.2h3.4" />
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

export function StrengthEditor({
  exercises,
  activities,
  onChange,
  exceptActivityId = null,
}: {
  exercises: StrengthSessionExercise[]
  activities: Activity[]
  onChange: (next: StrengthSessionExercise[]) => void
  /** When editing a logged session, skip it so "last time" is a prior session. */
  exceptActivityId?: string | null
}) {
  const t = useT()
  const [library, setLibrary] = useState<LibraryExercise[]>([])
  const [error, setError] = useState<string | null>(null)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [creating, setCreating] = useState(false)
  const [editing, setEditing] = useState<LibraryExercise | null>(null)
  const [rirHelpFor, setRirHelpFor] = useState<string | null>(null)
  const [descFor, setDescFor] = useState<string | null>(null)
  const [noteFor, setNoteFor] = useState<string | null>(null)
  const [pastOpen, setPastOpen] = useState(false)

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
    onChange([...exercises, { exerciseId: item.id, name: item.name, note: null, restSec: REST_DEFAULT, sets: [blankSet(item.mode)] }])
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

  return (
    <>
    {past && pastExercises.length > 0 ? (
      <button
        type="button"
        onClick={() => setPastOpen(true)}
        className="mt-6 flex w-full items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-left transition-colors hover:border-sky-300 hover:bg-sky-50"
      >
        <span className="inline-flex items-center gap-2 text-[11px] font-medium uppercase tracking-[0.16em] text-slate-400">
          <SportIcon sport="strength" className="h-3.5 w-3.5 text-pink-500" />
          {t('Last strength session')}
        </span>
        <span className="shrink-0 text-xs font-semibold text-slate-600">{pastWhen}</span>
      </button>
    ) : null}
    <div className={`${past && pastExercises.length > 0 ? 'mt-4' : 'mt-6'} flex flex-col gap-4 border-t border-slate-200 pt-5`}>
      {error ? <p className="text-sm text-rose-600">{error}</p> : null}
      {exercises.map((logged) => {
        const known = byId.get(logged.exerciseId)
        const mode = known?.mode ?? (logged.sets.some((set) => set.durationSec != null && set.reps == null) ? 'isometric' : 'reps')
        const previous = lastDone(activities, logged.exerciseId, exceptActivityId)
        const showRir = logged.trackRir === true || logged.sets.some((set) => set.rir != null)
        const noteOpen = Boolean(logged.note) || noteFor === logged.exerciseId
        const tint = MUSCLE_TINT[known?.muscleGroup ?? 'other']
        const closeNote = () => {
          setNoteFor((current) => (current === logged.exerciseId ? null : current))
          if (logged.note) patch(logged.exerciseId, { ...logged, note: null })
        }
        return (
          <section key={logged.exerciseId} className={`rounded-2xl border border-slate-200 border-l-4 bg-white p-4 ${tint.edge}`}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-lg ${tint.chip}`}>
                    <SportIcon sport="strength" className="h-4 w-4" />
                  </span>
                  <span className="truncate">{known?.name ?? logged.name}</span>
                  {known?.description ? (
                    <InfoMark
                      open={descFor === logged.exerciseId}
                      label={t('Description')}
                      onToggle={() => setDescFor((current) => (current === logged.exerciseId ? null : logged.exerciseId))}
                    />
                  ) : null}
                </p>
                <p className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  {known ? <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${tint.chip}`}>{t(MUSCLE_LABEL[known.muscleGroup])}</span> : null}
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-500">{t(mode === 'isometric' ? 'Isometric' : 'Reps')}</span>
                  {known ? <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-500">{t(known.legs === 'unipodal' ? 'Unipodal' : 'Bilateral')}</span> : null}
                </p>
              </div>
              <button
                type="button"
                aria-label={t('Remove exercise')}
                title={t('Remove exercise')}
                onClick={() => onChange(exercises.filter((item) => item.exerciseId !== logged.exerciseId))}
                className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-slate-400 hover:bg-rose-50 hover:text-rose-500"
              >
                <TrashIcon />
              </button>
            </div>

            {descFor === logged.exerciseId && known?.description ? (
              <p className="mt-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs leading-relaxed text-slate-500">{known.description}</p>
            ) : null}

            {previous ? (
              <div className="mt-3 rounded-xl border border-slate-100 bg-slate-50 px-3 py-2">
                <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">
                  {t('Last done {date}', { date: formatWhen(previous.date.includes('T') ? previous.date : `${previous.date}T12:00:00`) })}
                </p>
                <ul className="mt-1 space-y-0.5 text-xs tabular-nums text-slate-500">
                  {previous.sets.map((set, index) => (
                    <li key={index}>
                      {index + 1}. {setLine(set, t('reps'))}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            <ol className="mt-3 flex flex-col gap-2">
              {logged.sets.map((set, index) => (
                <li key={index} className="flex flex-nowrap items-center gap-1 rounded-lg bg-slate-50 px-1.5 py-1.5 text-sm sm:gap-3 sm:px-2">
                  <span className={`grid h-5 w-5 shrink-0 place-items-center rounded-full text-[11px] font-semibold tabular-nums ${tint.chip}`}>{index + 1}</span>
                  {mode === 'isometric' ? (
                    <Field
                      label={t('Duration, seconds')}
                      value={set.durationSec}
                      format={(value) => String(value)}
                      parse={(text) => {
                        const parsed = Number(text)
                        return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : null
                      }}
                      onCommit={(durationSec) => {
                        const sets = logged.sets.slice()
                        sets[index] = { ...set, durationSec, reps: null }
                        patch(logged.exerciseId, { ...logged, sets })
                      }}
                      suffix="s"
                      inputClass="w-10 text-center sm:w-14"
                      className={SET_FIELD}
                    />
                  ) : (
                    <Field
                      label={t('Reps')}
                      value={set.reps}
                      format={(value) => String(value)}
                      parse={(text) => {
                        const parsed = Number(text)
                        return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : null
                      }}
                      onCommit={(reps) => {
                        const sets = logged.sets.slice()
                        sets[index] = { ...set, reps, durationSec: null }
                        patch(logged.exerciseId, { ...logged, sets })
                      }}
                      suffix={t('reps')}
                      inputClass="w-9 text-center sm:w-12"
                      className={SET_FIELD}
                    />
                  )}
                  <Field
                    label={t('Weight')}
                    value={set.weightKg}
                    format={(value) => String(value)}
                    parse={(text) => {
                      const parsed = Number(text.replace(',', '.'))
                      return Number.isFinite(parsed) && parsed >= 0 ? Math.round(parsed * 10) / 10 : null
                    }}
                    onCommit={(weightKg) => {
                      if (weightKg == null) return
                      const sets = logged.sets.slice()
                      sets[index] = { ...set, weightKg }
                      patch(logged.exerciseId, { ...logged, sets })
                    }}
                    suffix="kg"
                    inputClass="w-10 text-center sm:w-14"
                    className={SET_FIELD}
                  />
                  {showRir ? (
                    <span className="inline-flex items-center gap-1">
                      <Field
                        label={t('RIR')}
                        value={set.rir}
                        optional
                        format={(value) => String(value)}
                        parse={(text) => {
                          const parsed = Number(text)
                          return Number.isFinite(parsed) && parsed >= 0 ? Math.round(parsed) : null
                        }}
                        onCommit={(rir) => {
                          const sets = logged.sets.slice()
                          sets[index] = { ...set, rir }
                          patch(logged.exerciseId, { ...logged, sets })
                        }}
                        suffix={t('RIR')}
                        inputClass="w-7 text-center sm:w-10"
                        className={SET_FIELD}
                      />
                      {index === 0 ? (
                        <InfoMark
                          open={rirHelpFor === logged.exerciseId}
                          label={t('Reps in reserve')}
                          onToggle={() => setRirHelpFor((current) => (current === logged.exerciseId ? null : logged.exerciseId))}
                        />
                      ) : null}
                    </span>
                  ) : null}
                  <button
                    type="button"
                    aria-label={t('Remove set')}
                    onClick={() => patch(logged.exerciseId, { ...logged, sets: logged.sets.filter((_, at) => at !== index) })}
                    className="ml-auto shrink-0 text-xs text-slate-400 hover:text-rose-500"
                  >
                    ×
                  </button>
                </li>
              ))}
            </ol>
            <div className="mt-3 flex items-center justify-between gap-3 rounded-lg bg-slate-50 px-2 py-1.5">
              <span className={`inline-flex items-center gap-1.5 text-xs font-medium ${tint.ink}`}>
                <ClockIcon />
                {t('Rest between sets')}
              </span>
              <Field
                label={t('Rest between sets')}
                value={logged.restSec ?? null}
                optional
                format={(value) => String(value)}
                parse={(text) => {
                  const parsed = Number(text)
                  return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : null
                }}
                onCommit={(restSec) => patch(logged.exerciseId, { ...logged, ...(restSec ? { restSec } : { restSec: undefined }) })}
                suffix="s"
                inputClass="w-14 text-center"
                className={SET_FIELD}
              />
            </div>
            {rirHelpFor === logged.exerciseId ? (
              <p className="mt-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs leading-relaxed text-slate-500">
                {t('RIR is how many more reps you could still have done. 0 means you stopped at the last rep you could do.')}
              </p>
            ) : null}
            {noteOpen ? (
              <div className="mt-3">
                <div className="mb-1 flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500">
                    <NoteIcon />
                    {t('Note')}
                  </span>
                  <button type="button" aria-label={t('Remove note')} title={t('Remove note')} onClick={closeNote} className="grid h-7 w-7 place-items-center rounded-full text-slate-400 hover:bg-rose-50 hover:text-rose-500">
                    <TrashIcon />
                  </button>
                </div>
                <textarea
                  aria-label={t('Note')}
                  value={logged.note ?? ''}
                  rows={2}
                  autoFocus={noteFor === logged.exerciseId}
                  onChange={(event) => patch(logged.exerciseId, { ...logged, note: event.target.value || null })}
                  className={INPUT}
                />
              </div>
            ) : null}
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">
              <button
                type="button"
                onClick={() => {
                  const last = logged.sets[logged.sets.length - 1]
                  const next = last
                    ? { reps: last.reps, durationSec: last.durationSec, weightKg: last.weightKg, rir: last.rir }
                    : blankSet(mode)
                  patch(logged.exerciseId, { ...logged, sets: [...logged.sets, next] })
                }}
                className="text-xs font-semibold text-sky-700"
              >
                {t('Add set')}
              </button>
              {noteOpen ? null : (
                <button type="button" onClick={() => setNoteFor(logged.exerciseId)} className="inline-flex items-center gap-1 text-xs font-semibold text-sky-700">
                  <NoteIcon />
                  {t('Add a note')}
                </button>
              )}
              {!showRir ? (
                <span className="inline-flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => patch(logged.exerciseId, { ...logged, trackRir: true })}
                    className="text-xs font-semibold text-sky-700"
                  >
                    {t('Add RIR')}
                  </button>
                  <InfoMark
                    open={rirHelpFor === logged.exerciseId}
                    label={t('Reps in reserve')}
                    onToggle={() => setRirHelpFor((current) => (current === logged.exerciseId ? null : logged.exerciseId))}
                  />
                </span>
              ) : null}
            </div>
          </section>
        )
      })}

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
                  <span className="truncate text-sm font-medium text-slate-800">{exerciseTitle(item.name, item.mode, item.legs, t)}</span>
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
  const saveTimer = useRef<number | null>(null)
  const current = useMemo(() => withStrengthExercises(activity, exercises), [activity, exercises])
  const load = strengthLoad(exercises)

  useEffect(() => {
    setExercises(exercisesFromActivity(activity))
  }, [activity.id])

  useEffect(
    () => () => {
      if (saveTimer.current) window.clearTimeout(saveTimer.current)
    },
    [],
  )

  const onChange = (next: StrengthSessionExercise[]) => {
    setExercises(next)
    // Debounce: note fields fire on every key; sets commit once.
    if (saveTimer.current) window.clearTimeout(saveTimer.current)
    saveTimer.current = window.setTimeout(() => {
      const updated = withStrengthExercises(activity, next)
      const profileId = loadProfiles().activeId
      const sessions = loadPlan(profileId)
      const synced = sessions.map((session) => (session.activityId === activity.id ? { ...session, strength: next } : session))
      if (synced.some((session, index) => session !== sessions[index])) savePlan(profileId, synced)
      void recordActivity(updated)
    }, 250)
  }

  const remove = async () => {
    setBusy(true)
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
          <p className="mt-1 text-lg font-semibold text-slate-900">{current.name}</p>
          <p className="mt-1 text-xs text-slate-400">
            {formatWhen(activity.date)}
            {load.sets > 0 ? ` · ${t('{sets} sets', { sets: load.sets })}` : ''}
            {load.volumeKg > 0 ? ` · ${t('{volume} kg', { volume: load.volumeKg })}` : ''}
          </p>
        </div>
        <CopySession activity={current} />
      </div>
      <StrengthEditor exercises={exercises} activities={activities} onChange={onChange} exceptActivityId={activity.id} />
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
