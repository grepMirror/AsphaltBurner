import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { GOAL_MAX, NAME_MAX, OBJECTIVE_MAX, activePlan, raceDaysLabel, raceText, type PlanBook, type PlanDraft, type PlanInfo } from '../lib/plans'
import { fmtDate, plural, t, useT } from '../lib/i18n'
import { parseDay } from '../lib/period'
import { useSync } from '../lib/server/SyncProvider'
import { Modal } from './Modal'

type Props = {
  book: PlanBook
  /** Sessions a plan holds, shown before it is deleted. */
  sessionCount: (planId: string) => number
  onSelect: (id: string) => void
  onCreate: (draft: PlanDraft) => void
  onUpdate: (id: string, draft: PlanDraft) => void
  onDelete: (id: string) => void
}

/** `null` is a new plan; an id edits that plan. Undefined keeps the form closed. */
type FormTarget = string | null | undefined

/** Dropdown to choose the plan, with an edit icon on each row. */
export function PlanPicker({ book, sessionCount, onSelect, onCreate, onUpdate, onDelete }: Props) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState<FormTarget>(undefined)
  const [removing, setRemoving] = useState<string | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const current = activePlan(book)
  const race = raceText(current.raceDate)
  const days = raceDaysLabel(current.raceDate)

  useEffect(() => {
    if (!open) return
    const onPointer = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const target = form === undefined ? undefined : form === null ? null : book.plans.find((plan) => plan.id === form)

  return (
    <div ref={rootRef} className="relative flex min-w-0 items-center gap-1.5">
      <button
        type="button"
        aria-haspopup="true"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className={`inline-flex min-w-0 items-center gap-2.5 rounded-2xl border bg-white px-3.5 py-2.5 text-xs font-bold text-slate-800 shadow-sky-sm transition-all hover:bg-sky-50 ${open ? 'border-sky-300' : 'border-slate-200/90'}`}
      >
        <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-emerald-400" aria-hidden />
        <span className="sr-only">{t('Plan:')}</span>
        <span className="min-w-0 max-w-[9rem] truncate sm:max-w-[14rem]">{current.name}</span>
        {days ? <span className="hidden shrink-0 whitespace-nowrap font-medium text-slate-400 md:inline">· {days}</span> : race ? <span className="hidden shrink-0 whitespace-nowrap font-medium text-slate-400 md:inline">· {race}</span> : null}
        <ChevronDown />
      </button>
      {open ? (
        <div className="absolute left-0 top-full z-30 mt-2 w-[min(20rem,calc(100vw-2rem))] rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xl sm:left-auto sm:right-0">
          <p className="px-2.5 pb-1 pt-1.5 text-[11px] font-medium uppercase tracking-[0.16em] text-slate-400">{t('Plans')}</p>
          <ul>
            {book.plans.map((plan) => {
              const on = plan.id === book.activeId
              return (
                <li key={plan.id} className="flex items-center gap-1">
                  <button
                    type="button"
                    aria-current={on ? 'true' : undefined}
                    onClick={() => {
                      onSelect(plan.id)
                      setOpen(false)
                    }}
                    className={`flex min-w-0 flex-1 items-center gap-2.5 rounded-xl px-2.5 py-2 text-left hover:bg-sky-50 ${on ? 'bg-white/[0.04]' : ''}`}
                  >
                    <span className="grid h-4 w-4 shrink-0 place-items-center text-emerald-600">{on ? <CheckIcon /> : null}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-slate-900">{plan.name}</span>
                      <span className="block truncate text-xs text-slate-400">{subtitle(plan)}</span>
                    </span>
                  </button>
                  <IconButton
                    label={t('Edit {name}', { name: plan.name })}
                    onClick={() => {
                      setOpen(false)
                      setForm(plan.id)
                    }}
                  >
                    <PencilIcon />
                  </IconButton>
                  {book.plans.length > 1 ? (
                    <IconButton
                      label={t('Delete {name}', { name: plan.name })}
                      danger
                      onClick={() => {
                        setOpen(false)
                        setRemoving(plan.id)
                      }}
                    >
                      <BinIcon />
                    </IconButton>
                  ) : null}
                </li>
              )
            })}
          </ul>
          <button
            type="button"
            onClick={() => {
              setOpen(false)
              setForm(null)
            }}
            className="mt-1 flex w-full items-center gap-2.5 rounded-xl border-t border-slate-200 px-2.5 py-2.5 text-left text-sm font-semibold text-slate-900 hover:bg-sky-50"
          >
            <span className="grid h-4 w-4 place-items-center text-lg leading-none">+</span>
            {t('New plan')}
          </button>
        </div>
      ) : null}

      {removing !== null && book.plans.some((plan) => plan.id === removing) ? (
        <DeleteConfirm
          plan={book.plans.find((plan) => plan.id === removing) as PlanInfo}
          sessions={sessionCount(removing)}
          onClose={() => setRemoving(null)}
          onDelete={() => {
            onDelete(removing)
            setRemoving(null)
          }}
        />
      ) : null}

      {target !== undefined ? (
        <PlanForm
          key={target?.id ?? 'new'}
          plan={target}
          canDelete={target !== null && book.plans.length > 1}
          sessions={target ? sessionCount(target.id) : 0}
          onClose={() => setForm(undefined)}
          onSave={(draft) => {
            if (target) onUpdate(target.id, draft)
            else onCreate(draft)
            setForm(undefined)
          }}
          onDelete={() => {
            if (target) onDelete(target.id)
            setForm(undefined)
          }}
        />
      ) : null}
    </div>
  )
}

function subtitle(plan: PlanInfo): string {
  const parts = [
    plan.createdBy ? t('By {name}', { name: plan.createdBy }) : null,
    plan.raceDate ? t('Run {date}', { date: dayLabel(plan.raceDate) }) : null,
    plan.goal ? t('Goal: {goal}', { goal: plan.goal }) : null,
    plan.objective || null,
  ].filter((part): part is string => part !== null)
  return parts.length > 0 ? parts.join(' · ') : t('No run date yet')
}

function dayLabel(day: string): string {
  return fmtDate(parseDay(day), { day: 'numeric', month: 'short', year: 'numeric' })
}

function PlanForm({
  plan,
  canDelete,
  sessions,
  onClose,
  onSave,
  onDelete,
}: {
  plan: PlanInfo | null
  canDelete: boolean
  sessions: number
  onClose: () => void
  onSave: (draft: PlanDraft) => void
  onDelete: () => void
}) {
  const t = useT()
  const ids = { name: useId(), createdBy: useId(), goal: useId(), objective: useId(), date: useId() }
  const [name, setName] = useState(plan?.name ?? '')
  const sync = useSync()
  // A coach acting for an athlete is the author of the plans they create ("By <coach>").
  const [createdBy, setCreatedBy] = useState(plan?.createdBy || (sync.actingAs ? sync.user?.username ?? '' : ''))
  const [goal, setGoal] = useState(plan?.goal ?? '')
  const [objective, setObjective] = useState(plan?.objective ?? '')
  const [raceDate, setRaceDate] = useState(plan?.raceDate ?? '')
  const [missing, setMissing] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const race = raceDate ? raceText(raceDate) : null

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (name.trim() === '') {
      setMissing(true)
      return
    }
    onSave({ name, goal, objective, raceDate: raceDate || null, createdBy })
  }

  return (
    <Modal title={plan ? t('Edit plan') : t('New plan')} onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <div>
          <label htmlFor={ids.name} className="text-[11px] font-medium uppercase tracking-[0.14em] text-slate-400">
            {t('Name')}
          </label>
          <input
            id={ids.name}
            autoFocus
            value={name}
            maxLength={NAME_MAX}
            aria-invalid={missing}
            aria-describedby={missing ? `${ids.name}-error` : undefined}
            placeholder={t('Marathon build, Base phase…')}
            onChange={(event) => {
              setName(event.target.value)
              setMissing(false)
            }}
            className={`mt-1.5 w-full rounded-xl border bg-breeze px-3.5 py-2.5 text-sm text-slate-900 outline-none placeholder:text-slate-400 focus:border-sky-300 ${missing ? 'border-[#E7A3A3]' : 'border-slate-200'}`}
          />
          {missing ? (
            <p id={`${ids.name}-error`} className="mt-1.5 text-xs text-rose-500">
              {t('Give the plan a name.')}
            </p>
          ) : null}
        </div>

        <div>
          <label htmlFor={ids.createdBy} className="flex items-baseline justify-between text-[11px] font-medium uppercase tracking-[0.14em] text-slate-400">
            {t('Created by')}
            <span className="normal-case tracking-normal text-slate-400">{t('Optional')}</span>
          </label>
          <input
            id={ids.createdBy}
            value={createdBy}
            maxLength={NAME_MAX}
            placeholder={t('Coach or athlete name')}
            onChange={(event) => setCreatedBy(event.target.value)}
            className="mt-1.5 w-full rounded-xl border border-slate-200 bg-breeze px-3.5 py-2.5 text-sm text-slate-900 outline-none placeholder:text-slate-400 focus:border-sky-300"
          />
        </div>

        <div>
          <label htmlFor={ids.date} className="flex items-baseline justify-between text-[11px] font-medium uppercase tracking-[0.14em] text-slate-400">
            {t('Run date')}
            <span className="normal-case tracking-normal text-slate-400">{t('Optional')}</span>
          </label>
          <div className="mt-1.5 flex items-center gap-2">
            <input
              id={ids.date}
              type="date"
              value={raceDate}
              onChange={(event) => setRaceDate(event.target.value)}
              className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-breeze px-3.5 py-2.5 text-sm text-slate-900 outline-none [color-scheme:light] focus:border-sky-300"
            />
            {raceDate ? (
              <button type="button" onClick={() => setRaceDate('')} className="shrink-0 rounded-lg px-2.5 py-2 text-xs font-semibold text-slate-400 hover:bg-sky-50 hover:text-slate-900">
                {t('Clear')}
              </button>
            ) : null}
          </div>
          {raceDate ? <p className="mt-1.5 text-xs text-slate-400">{race ?? t('This date has passed.')}</p> : null}
        </div>

        <div>
          <label htmlFor={ids.goal} className="flex items-baseline justify-between text-[11px] font-medium uppercase tracking-[0.14em] text-slate-400">
            {t('Goal')}
            <span className="normal-case tracking-normal text-slate-400">{t('Optional')}</span>
          </label>
          <input
            id={ids.goal}
            value={goal}
            maxLength={GOAL_MAX}
            placeholder={t('1h38′ · 4′38″/km')}
            onChange={(event) => setGoal(event.target.value)}
            className="mt-1.5 w-full rounded-xl border border-slate-200 bg-breeze px-3.5 py-2.5 text-sm text-slate-900 outline-none placeholder:text-slate-400 focus:border-sky-300"
          />
          <p className="mt-1.5 text-xs text-slate-400">{t('Target time or pace, e.g. 1h38 · 4′38″/km')}</p>
        </div>

        <div>
          <label htmlFor={ids.objective} className="flex items-baseline justify-between text-[11px] font-medium uppercase tracking-[0.14em] text-slate-400">
            {t('Objective')}
            <span className="normal-case tracking-normal text-slate-400">{t('Optional')}</span>
          </label>
          <textarea
            id={ids.objective}
            rows={3}
            value={objective}
            maxLength={OBJECTIVE_MAX}
            placeholder={t('Progressive 12-week build')}
            onChange={(event) => setObjective(event.target.value)}
            className="mt-1.5 w-full resize-none rounded-xl border border-slate-200 bg-breeze px-3.5 py-2.5 text-sm text-slate-900 outline-none placeholder:text-slate-400 focus:border-sky-300"
          />
        </div>

        {confirming && plan ? (
          <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3.5">
            <DeleteMessage plan={plan} sessions={sessions} />
            <div className="mt-3 flex gap-2">
              <button type="button" onClick={onDelete} className="rounded-full bg-rose-500 px-4 py-2 text-xs font-semibold text-white">
                {t('Delete plan')}
              </button>
              <button type="button" onClick={() => setConfirming(false)} className="rounded-full px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-sky-50">
                {t('Keep it')}
              </button>
            </div>
          </div>
        ) : null}

        <div className="flex items-center gap-2 pt-1">
          {plan && canDelete && !confirming ? (
            <button type="button" onClick={() => setConfirming(true)} className="mr-auto rounded-full px-3 py-2 text-xs font-semibold text-rose-500 hover:bg-rose-50">
              {t('Delete plan')}
            </button>
          ) : (
            <span className="mr-auto" />
          )}
          <button type="button" onClick={onClose} className="rounded-full px-4 py-2.5 text-sm font-semibold text-slate-600 hover:bg-sky-50">
            {t('Cancel')}
          </button>
          <button type="submit" className="rounded-full bg-sky-500 px-5 py-2.5 text-sm font-semibold text-white hover:bg-sky-600">
            {plan ? t('Save') : t('Create plan')}
          </button>
        </div>
      </form>
    </Modal>
  )
}

/** What deleting a plan takes with it, and the choice to keep it. */
function DeleteConfirm({ plan, sessions, onClose, onDelete }: { plan: PlanInfo; sessions: number; onClose: () => void; onDelete: () => void }) {
  const t = useT()
  return (
    <Modal title={t('Delete plan')} onClose={onClose}>
      <DeleteMessage plan={plan} sessions={sessions} />
      <div className="mt-5 flex justify-end gap-2">
        <button type="button" autoFocus onClick={onClose} className="rounded-full px-4 py-2.5 text-sm font-semibold text-slate-600 hover:bg-sky-50">
          {t('Keep it')}
        </button>
        <button type="button" onClick={onDelete} className="rounded-full bg-rose-500 px-5 py-2.5 text-sm font-semibold text-white">
          {t('Delete plan')}
        </button>
      </div>
    </Modal>
  )
}

/** The question with the plan name in bold, then what goes with the plan. The name sits where the translation puts `{name}`. */
function DeleteMessage({ plan, sessions }: { plan: PlanInfo; sessions: number }) {
  const t = useT()
  const [before, after] = t('Delete {name}?').split('{name}')
  const taken =
    sessions === 0 ? t('It has no session.') : plural(sessions, 'Its {count} session and week tags go with it.', 'Its {count} sessions and week tags go with it.')
  return (
    <p className="text-sm text-slate-900">
      {before}
      <span className="font-semibold">{plan.name}</span>
      {after} {taken} {t('This cannot be undone.')}
    </p>
  )
}

function IconButton({ label, onClick, danger = false, children }: { label: string; onClick: () => void; danger?: boolean; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={`grid h-8 w-8 shrink-0 place-items-center rounded-xl ${danger ? 'bg-slate-100 text-rose-500 hover:bg-rose-50' : 'text-slate-400 hover:bg-sky-50 hover:text-slate-900'}`}
    >
      {children}
    </button>
  )
}

function PencilIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2.8 13.2 3.4 10 10.8 2.6a1.4 1.4 0 0 1 2 0l.6.6a1.4 1.4 0 0 1 0 2L6 12.6l-3.2.6Z" />
      <path d="m9.6 3.8 2.6 2.6" />
    </svg>
  )
}

function BinIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3.5 4.5h9M6.2 4.4V3.2h3.6v1.2M4.4 4.5l.5 8.2h6.2l.5-8.2" />
    </svg>
  )
}

function ChevronDown() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-slate-400" aria-hidden="true">
      <path d="m4 6 4 4 4-4" />
    </svg>
  )
}

function CheckIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m3.5 8.5 3 3 6-7" />
    </svg>
  )
}
