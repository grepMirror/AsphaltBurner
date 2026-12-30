import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { SessionLoad } from './SessionLoad'
import { SportIcon } from './SportIcon'
import { formatDistance, formatDuration, formatPaceOrSpeed, formatWhen } from '../lib/format'
import {
  SESSION_TAGS,
  blockTotals,
  defaultBlocks,
  formatClock,
  formatSpan,
  isBlock,
  isHard,
  isSimple,
  parseClock,
  simpleBlocks,
  step,
  stepLabel,
  tagLabel,
  totalsText,
  blocksSummary,
  type Block,
  type Measure,
  type PlannedSession,
  type PlanSport,
  type SessionTag,
  type Step,
  type StepKind,
  type ZonePace,
} from '../lib/plan'
import { num, useT, type Key } from '../lib/i18n'
import { formatPace } from '../lib/series'
import type { Activity } from '../types'
import { StrengthEditor, StrengthReadout } from './StrengthSession'
import { BOARD_PAD, BTN_PRIMARY, SECTION_TITLE } from './ui'
import type { HrZones } from '../lib/weekLoad'

/** StrideSky session colors: chart ink / badge wash / label text. */
export type TagTone = { chart: string; badge: string; text: string }

export const TAG_PALETTE: Record<SessionTag, TagTone> = {
  ef: { chart: '#0EA5E9', badge: '#E0F2FE', text: '#0369A1' }, // Breeze Sky
  threshold: { chart: '#F59E0B', badge: '#FEFCE8', text: '#92400E' }, // Morning Sun
  vma: { chart: '#FB7185', badge: '#FFF1F2', text: '#BE123C' }, // Runner's Coral
  long: { chart: '#2DD4BF', badge: '#CCFBF1', text: '#0F766E' }, // Long teal (extends palette)
  climb: { chart: '#A78BFA', badge: '#F5F3FF', text: '#5B21B6' }, // Climb violet (extends palette)
}

/** Chart/strip accent for a session tag (WorkoutStrip, left rail). */
/** Same pink as the strength session cards. Strength is a sport, not an EF run. */
export const STRENGTH_TONE: TagTone = { chart: '#DB2777', badge: '#FCE7F3', text: '#9D174D' }

export const TAG_COLOR: Record<SessionTag, string> = {
  ef: TAG_PALETTE.ef.chart,
  vma: TAG_PALETTE.vma.chart,
  long: TAG_PALETTE.long.chart,
  threshold: TAG_PALETTE.threshold.chart,
  climb: TAG_PALETTE.climb.chart,
}

const KIND_LABEL: Record<StepKind, Key> = { warmup: 'Warm up', active: 'Active', recover: 'Recover' }
const KIND_COLOR: Record<Exclude<StepKind, 'active'>, string> = { warmup: '#0EA5E9', recover: '#4A5264' }

/** Pastel fill for a step, the same badge wash the week session cards use. */
function stepSurface(accent: string): string {
  const tone = Object.values(TAG_PALETTE).find((item) => item.chart.toLowerCase() === accent.toLowerCase())
  return `${tone ? tone.badge : '#F1F5F9'}99`
}
const TIME_PRESETS = [30, 45, 60, 75, 90]
const KM_PRESETS = [5, 8, 10, 12, 15]

function paceText(kmh: number): string {
  return formatPace(3600 / kmh)
}

export function SessionEditor({
  initial,
  isNew,
  plan,
  pace,
  activities,
  zones,
  onBack,
  onSave,
  onDelete,
}: {
  initial: PlannedSession
  isNew: boolean
  plan: PlannedSession[]
  pace: ZonePace | null
  /** Runs by id, to show what was really done last week. */
  activities: ReadonlyMap<string, Activity>
  /** Heart-rate settings, to sort the runs of the load chart into zones. */
  zones: HrZones
  onBack: () => void
  onSave: (session: PlannedSession) => void
  onDelete: () => void
}) {
  const t = useT()
  const [draft, setDraft] = useState(initial)
  const kmh = pace?.mid ?? null
  const totals = totalsText(draft.blocks, draft.tag, kmh)
  const setBlocks = (blocks: Block[]) => setDraft((current) => ({ ...current, blocks }))

  const pickTag = (tag: SessionTag) =>
    setDraft((current) => {
      if (tag === current.tag) return current
      let blocks = current.blocks
      if (isSimple(tag) && !isSimple(current.tag)) blocks = simpleBlocks(Math.round((blockTotals(current.blocks, kmh).seconds ?? 2700) / 60) * 60)
      if (!isSimple(tag) && isSimple(current.tag)) blocks = defaultBlocks(tag)
      return { ...current, tag, blocks }
    })

  /** What was entered for the sport left behind, so switching there and back loses nothing. */
  const kept = useRef<{ blocks?: Block[]; strength?: PlannedSession['strength'] }>({})
  /** False on opening: only a switch slides the content in. */
  const [switched, setSwitched] = useState(false)
  const pickSport = (sport: PlanSport) => {
    if (sport === draft.sport || sport === 'swim' || sport === 'ride') return
    setSwitched(true)
    if (sport === 'strength') {
      kept.current.blocks = draft.blocks
      setDraft({ ...draft, sport, blocks: [], strength: draft.strength ?? kept.current.strength ?? [] })
    } else {
      kept.current.strength = draft.strength
      const blocks = draft.blocks.length ? draft.blocks : kept.current.blocks?.length ? kept.current.blocks : defaultBlocks(draft.tag)
      setDraft({ ...draft, sport: 'run', blocks, strength: undefined })
    }
  }

  const strength = draft.sport === 'strength'

  const save = (
    <button type="button" onClick={() => onSave(draft)} className={`${BTN_PRIMARY} w-full py-3`}>
      {isNew ? t('Add to week') : t('Save')}
    </button>
  )
  const remove = isNew ? null : (
    <button type="button" onClick={onDelete} className="w-full py-2 text-sm text-slate-500 hover:text-rose-600">
      {t('Delete session')}
    </button>
  )

  // One tree for both sports: the title, the sport buttons and Save keep their place, only the middle changes.
  return (
    <div className="mx-auto w-full max-w-2xl">
      <BackLink onClick={onBack} />
      <h1 className="mt-4 font-display text-2xl font-semibold tracking-tight text-slate-900">{isNew ? t('New session') : t('Edit session')}</h1>
      <div className="mt-4">
        <SportPicker value={draft.sport} onChange={pickSport} />
      </div>
      <div key={draft.sport} className={switched ? (strength ? 'sport-in-right' : 'sport-in-left') : undefined}>
        {strength ? (
          <StrengthEditor sessionId={draft.id} exercises={draft.strength ?? []} activities={[...activities.values()]} onChange={(next) => setDraft((current) => ({ ...current, strength: next }))} />
        ) : (
          <div className="mt-5 flex flex-col gap-4">
            <section className={BOARD_PAD}>
              <TagPicker value={draft.tag} onChange={pickTag} />
              <div className="mt-5 flex items-end justify-between gap-4 border-t border-slate-100 pt-5">
                <span className="font-display text-5xl font-semibold leading-none tabular-nums">{totals.time}</span>
                <span className="font-display text-2xl font-semibold tabular-nums text-slate-600">{totals.distance}</span>
              </div>
              <WorkoutStrip blocks={draft.blocks} tag={draft.tag} kmh={kmh} className="mt-4" />
              <SessionLoad draft={draft} plan={plan} kmh={kmh} activities={activities} zones={zones} onReuse={setBlocks} />
            </section>
            <section className={BOARD_PAD}>
              <h2 className={SECTION_TITLE}>{t('Workout')}</h2>
              {isSimple(draft.tag) ? <SimpleEditor draft={draft} pace={pace} onBlocks={setBlocks} /> : <WorkoutCreator draft={draft} pace={pace} onBlocks={setBlocks} />}
            </section>
          </div>
        )}
      </div>
      {/* Stays in sight in a long session. On a phone it sits above the tab bar. */}
      <div className="sticky bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-10 -mx-2 mt-4 bg-gradient-to-t from-white via-white/90 to-white/0 px-2 pb-3 pt-4 md:bottom-0">{save}</div>
      {remove}
    </div>
  )
}

export function SessionViewer({
  session,
  activity,
  kmh,
  onBack,
  onTag,
  onEdit,
  onUncomplete,
  onOpenActivity,
}: {
  session: PlannedSession
  activity: Activity | null
  kmh: number | null
  onBack: () => void
  onTag: (tag: SessionTag) => void
  onEdit: () => void
  onUncomplete: () => void
  onOpenActivity: (id: string) => void
}) {
  const t = useT()
  const strength = session.sport === 'strength'
  const totals = totalsText(session.blocks, session.tag, kmh)
  if (strength) {
    return (
      <div className="mx-auto w-full max-w-2xl">
        <BackLink onClick={onBack} />
        <p className="mt-6 flex items-center gap-2 text-[11px] font-medium uppercase tracking-[0.16em] text-emerald-600">
          <CheckIcon />
          {t('Completed')}
        </p>
        <div className="mt-4 flex items-center gap-2 text-sm font-semibold text-slate-900">
          <SportIcon sport="strength" className="h-4 w-4" />
          {t('Strength')}
        </div>
        <Section label={t('Session created')} action={<TextButton onClick={onEdit}>{t('Edit')}</TextButton>}>
          <StrengthReadout exercises={session.strength ?? []} />
        </Section>
        <button type="button" onClick={onUncomplete} className="mt-8 w-full py-2 text-sm text-slate-400 hover:text-slate-900">
          {t('Mark as not completed')}
        </button>
      </div>
    )
  }
  return (
    <div className="mx-auto w-full max-w-2xl">
      <BackLink onClick={onBack} />
      <p className="mt-6 flex items-center gap-2 text-[11px] font-medium uppercase tracking-[0.16em] text-emerald-600">
        <CheckIcon />
        {t('Completed')}
      </p>
      <div className="mt-4">
        <TagPicker value={session.tag} onChange={onTag} />
      </div>
      <div className="mt-6 grid grid-cols-2 gap-3">
        <Stat label={t('Planned')} value={totals.time} sub={totals.distance} />
        <Stat label={t('Realized')} value={activity ? formatDuration(activity.movingSec) : '—'} sub={activity ? formatDistance(activity.distanceM) : t('No activity linked')} />
      </div>

      <Section label={t('Activity realized')}>
        {activity ? (
          <div className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4">
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">{activity.name}</p>
              <p className="mt-1 flex flex-wrap items-center gap-x-1.5 text-xs text-slate-400">
                <SportIcon sport={activity.sport} className="h-3.5 w-3.5" />
                {formatWhen(activity.date)} · {formatPaceOrSpeed(activity)} · {Math.round(activity.elevationM)}&nbsp;m
              </p>
            </div>
            <button type="button" onClick={() => onOpenActivity(activity.id)} className="shrink-0 rounded-xl bg-sky-500 px-3 py-2 text-sm font-semibold text-white">
              {t('Open')}
            </button>
          </div>
        ) : (
          <p className="text-sm text-slate-400">{t('Completed without an activity.')}</p>
        )}
      </Section>

      <Section label={t('Session created')} action={<TextButton onClick={onEdit}>{t('Edit')}</TextButton>}>
        <div className="rounded-2xl border border-slate-200 bg-breeze p-4">
          <WorkoutStrip blocks={session.blocks} tag={session.tag} kmh={kmh} />
          <ol className="mt-4 flex flex-col gap-2">
            {session.blocks.map((block, index) => (
              <li key={index} className="flex items-start gap-3 text-sm">
                <span className="w-9 shrink-0 pt-0.5 text-right text-xs tabular-nums text-slate-400">{block.repeat > 1 ? `${block.repeat}×` : ''}</span>
                <StepList block={block} tag={session.tag} />
              </li>
            ))}
          </ol>
        </div>
      </Section>

      <button type="button" onClick={onUncomplete} className="mt-8 w-full py-2 text-sm text-slate-400 hover:text-slate-900">
        {t('Mark as not completed')}
      </button>
    </div>
  )
}

export function StepList({ block, tag, kmh = null }: { block: Block; tag: SessionTag; kmh?: number | null }) {
  const t = useT()
  return (
    <span className="flex flex-col gap-1">
      {block.steps.map((item, index) =>
        isBlock(item) ? (
          <span key={index} className="flex items-start gap-2">
            <span className="w-9 shrink-0 pt-0.5 text-right text-xs tabular-nums text-slate-400">{item.repeat > 1 ? `${item.repeat}×` : ''}</span>
            <StepList block={item} tag={tag} kmh={kmh} />
          </span>
        ) : (
          <span key={index} className="flex items-center gap-2">
            <span className="h-2 w-2 rounded-full" style={{ background: kindColor(item.kind, tag) }} />
            <span className="text-slate-600">{isSimple(tag) ? tagLabel(tag) : t(KIND_LABEL[item.kind])}</span>
            <span className="tabular-nums">{stepLabel(item)}</span>
            <StepPace item={item} kmh={kmh} />
          </span>
        ),
      )}
    </span>
  )
}

/** Stored target when the step has one, otherwise the zone pace the plan already uses to estimate it. */
function StepPace({ item, kmh }: { item: Step; kmh: number | null }) {
  const pace = item.pace ?? (kmh ? Math.round(3600 / kmh) : null)
  if (!pace) return null
  return (
    <span className="text-xs tabular-nums text-slate-400">
      {item.pace ? '' : '≈ '}
      {formatPace(pace)}/km
    </span>
  )
}

function SimpleEditor({ draft, pace, onBlocks }: { draft: PlannedSession; pace: ZonePace | null; onBlocks: (blocks: Block[]) => void }) {
  const t = useT()
  const kmh = pace?.mid ?? null
  const head = draft.blocks[0]?.steps[0]
  const current = head && !isBlock(head) ? head : step('active', 'time', 2700)
  const setStep = (next: Step) => onBlocks([{ repeat: 1, steps: [next] }])
  const byTime = current.by === 'time'

  const switchTo = (by: Measure) => {
    if (by === current.by) return
    if (by === 'km') setStep({ ...current, by, value: kmh ? Math.max(500, Math.round((current.value * kmh) / 3.6 / 500) * 500) : 8000 })
    else setStep({ ...current, by, value: kmh ? Math.max(300, Math.round(current.value / (kmh / 3.6) / 300) * 300) : 2700 })
  }
  const unit = byTime ? 60 : 1000
  const stepSize = byTime ? 300 : 500
  const nudge = (sign: number) => setStep({ ...current, value: Math.max(stepSize, current.value + sign * stepSize) })

  return (
    <>
      <div>
        <InfoCard label={t('Estimated EF pace')}>
          {pace ? (
            <span className="tabular-nums">
              {paceText(pace.low)} – {paceText(pace.high)} <span className="text-slate-400">/km</span>
            </span>
          ) : (
            <span className="text-slate-400">{t('Import runs with heart rate')}</span>
          )}
        </InfoCard>
      </div>

      <div className="mt-3 rounded-2xl border border-slate-200 bg-breeze p-5">
        <div className="flex justify-center">
          <Toggle
            label={t('Measure')}
            value={current.by}
            options={[
              { id: 'time', label: t('Time') },
              { id: 'km', label: t('Distance') },
            ]}
            onChange={switchTo}
          />
        </div>
        <div className="mt-6 flex items-center justify-center gap-5">
          <RoundButton label={byTime ? t('5 minutes less') : t('500 m less')} onClick={() => nudge(-1)}>
            −
          </RoundButton>
          <div className="w-32 text-center">
            <Field
              key={current.by}
              label={byTime ? t('Duration in minutes') : t('Distance in km')}
              value={current.value}
              format={(value) => {
                if (byTime) return String(Math.round(value / 60))
                const km = parseFloat((value / 1000).toFixed(1))
                return num(km, Number.isInteger(km) ? 0 : 1)
              }}
              parse={(text) => {
                const parsed = Number(text.replace(',', '.'))
                return Number.isFinite(parsed) && parsed > 0 ? Math.min(byTime ? 360 : 100, parsed) * unit : null
              }}
              onCommit={(value) => value != null && setStep({ ...current, value })}
              className="justify-center"
              inputClass="w-full text-center font-display text-5xl font-semibold"
            />
            <span className="mt-1 block text-xs text-slate-400">{byTime ? t('minutes') : 'km'}</span>
          </div>
          <RoundButton label={byTime ? t('5 minutes more') : t('500 m more')} onClick={() => nudge(1)}>
            +
          </RoundButton>
        </div>
        <div className="mt-5 flex flex-wrap justify-center gap-1.5">
          {(byTime ? TIME_PRESETS : KM_PRESETS).map((preset) => {
            const on = current.value === preset * unit
            return (
              <button
                key={preset}
                type="button"
                aria-pressed={on}
                onClick={() => setStep({ ...current, value: preset * unit })}
                className={`rounded-full px-3 py-1.5 text-xs tabular-nums ${on ? 'bg-sky-50 text-slate-900' : 'text-slate-400 hover:text-slate-900'}`}
              >
                {preset}
                {byTime ? '′' : '\u00a0km'}
              </button>
            )
          })}
        </div>
      </div>
    </>
  )
}

/** Seconds as a runner reads them: whole minutes once past ten minutes. */
function spanOf(seconds: number): string {
  return formatSpan(seconds >= 600 ? Math.round(seconds / 60) * 60 : seconds)
}

export function runLine(run: Activity): string {
  return `${spanOf(run.movingSec)} · ${formatDistance(run.distanceM)} · ${formatPaceOrSpeed(run)} · ${Math.round(run.elevationM)}\u00a0m`
}

/** The main facts of a session for a chip card: what was realized when a run is linked, the plan otherwise. */
export function SessionBrief({ session, run, kmh }: { session: PlannedSession; run: Activity | null; kmh: number | null }) {
  const t = useT()
  if (session.sport === 'strength') {
    const names = (session.strength ?? []).map((exercise) => exercise.name).filter(Boolean)
    return (
      <div className="flex flex-col gap-1.5">
        <p className="flex items-baseline justify-between gap-2">
          <span className="text-sm font-semibold" style={{ color: STRENGTH_TONE.text }}>{t('Strength')}</span>
          <span className="text-[10px] font-medium uppercase tracking-[0.12em] text-slate-400">{session.status === 'done' ? t('Completed') : t('Planned')}</span>
        </p>
        {names.length > 0 ? <p className="text-slate-600">{names.join(' · ')}</p> : null}
      </div>
    )
  }
  const totals = totalsText(session.blocks, session.tag, kmh)
  return (
    <div className="flex flex-col gap-1.5">
      <p className="flex items-baseline justify-between gap-2">
        <span className="text-sm font-semibold" style={{ color: TAG_PALETTE[session.tag].text }}>
          {tagLabel(session.tag)}
        </span>
        <span className="text-[10px] font-medium uppercase tracking-[0.12em] text-slate-400">{session.status === 'done' ? t('Completed') : t('Planned')}</span>
      </p>
      {run ? (
        <>
          <p className="truncate text-slate-600">{run.name}</p>
          <p className="tabular-nums text-slate-900">{runLine(run)}</p>
          <p className="tabular-nums text-slate-400">
            {t('Planned')} {totals.time} · {totals.distance}
          </p>
        </>
      ) : (
        <>
          {isSimple(session.tag) ? null : <p className="text-slate-600">{blocksSummary(session.blocks)}</p>}
          <p className="tabular-nums text-slate-900">
            {totals.time} · {totals.distance}
          </p>
          {session.status === 'done' ? <p className="text-slate-400">{t('No run linked')}</p> : null}
        </>
      )}
    </div>
  )
}

function WorkoutCreator({
  draft,
  pace,
  onBlocks,
}: {
  draft: PlannedSession
  pace: ZonePace | null
  onBlocks: (blocks: Block[]) => void
}) {
  const t = useT()
  const kmh = pace?.mid ?? null
  const color = TAG_COLOR[draft.tag]
  const zoneHint = pace ? paceText(pace.mid) : undefined

  const setBlock = (index: number, block: Block) => onBlocks(draft.blocks.map((item, itemIndex) => (itemIndex === index ? block : item)))
  const dropBlock = (index: number) => onBlocks(draft.blocks.filter((_, itemIndex) => itemIndex !== index))
  const moveBlock = (index: number, delta: number) => {
    const target = index + delta
    if (target < 0 || target >= draft.blocks.length) return
    const next = draft.blocks.slice()
    ;[next[index], next[target]] = [next[target], next[index]]
    onBlocks(next)
  }
  const add = (block: Block) => onBlocks([...draft.blocks, block])

  return (
    <>
        <div className="flex flex-col gap-2">
          {draft.blocks.map((block, index) => (
            <BlockCard
              key={index}
              block={block}
              color={color}
              kmh={kmh}
              zoneHint={zoneHint}
              first={index === 0}
              last={index === draft.blocks.length - 1}
              onChange={(next) => setBlock(index, next)}
              onRemove={() => dropBlock(index)}
              onMove={(delta) => moveBlock(index, delta)}
            />
          ))}
          {draft.blocks.length === 0 ? <p className="rounded-2xl border border-dashed border-slate-200 p-4 text-center text-sm text-slate-400">{t('Add a first step.')}</p> : null}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <AddButton onClick={() => add({ repeat: 1, steps: [step('warmup', 'time', 900)] })}>{t('Warm up')}</AddButton>
          <AddButton onClick={() => add({ repeat: 1, steps: [step('active', 'time', 600)] })}>{t('Active')}</AddButton>
          <AddButton onClick={() => add({ repeat: 1, steps: [step('recover', 'time', 300)] })}>{t('Recover')}</AddButton>
          <AddButton onClick={() => add({ repeat: 6, steps: [step('active', 'km', 400), step('recover', 'time', 90)] })}>{t('Intervals')}</AddButton>
        </div>
    </>
  )
}

function BlockCard({
  block,
  color,
  kmh,
  zoneHint,
  first,
  last,
  depth = 0,
  onChange,
  onRemove,
  onMove,
}: {
  block: Block
  color: string
  kmh: number | null
  zoneHint?: string
  first: boolean
  last: boolean
  depth?: number
  onChange: (block: Block) => void
  onRemove: () => void
  onMove: (delta: number) => void
}) {
  const t = useT()
  const interval = block.repeat > 1 || block.steps.length > 1
  const setItem = (index: number, next: Step | Block) => onChange({ ...block, steps: block.steps.map((item, itemIndex) => (itemIndex === index ? next : item)) })
  const dropItem = (index: number) => (block.steps.length === 1 ? onRemove() : onChange({ ...block, steps: block.steps.filter((_, itemIndex) => itemIndex !== index) }))
  const moveItem = (index: number, delta: number) => {
    const target = index + delta
    if (target < 0 || target >= block.steps.length) return
    const steps = block.steps.slice()
    ;[steps[index], steps[target]] = [steps[target], steps[index]]
    onChange({ ...block, steps })
  }
  const order = (
    <span className="flex">
      <IconButton label={t('Move up')} disabled={first} onClick={() => onMove(-1)}>
        <Arrow up />
      </IconButton>
      <IconButton label={t('Move down')} disabled={last} onClick={() => onMove(1)}>
        <Arrow />
      </IconButton>
    </span>
  )

  return (
    <div className={interval ? 'rounded-2xl border border-slate-200 bg-breeze p-2.5' : ''}>
      {interval ? (
        <div className="mb-2 flex items-center justify-between gap-2 pl-1">
          <div className="flex items-center gap-2">
            <RoundButton small label={t('One repeat less')} onClick={() => onChange({ ...block, repeat: Math.max(1, block.repeat - 1) })}>
              −
            </RoundButton>
            <span className="min-w-[2.5rem] text-center font-display text-lg font-semibold tabular-nums">{block.repeat}×</span>
            <RoundButton small label={t('One repeat more')} onClick={() => onChange({ ...block, repeat: Math.min(50, block.repeat + 1) })}>
              +
            </RoundButton>
          </div>
          <span className="flex items-center">
            {order}
            <IconButton label={t('Remove intervals')} onClick={onRemove}>
              <CloseIcon />
            </IconButton>
          </span>
        </div>
      ) : null}
      <div className="flex flex-col gap-1.5">
        {block.steps.map((item, index) =>
          isBlock(item) ? (
            <BlockCard
              key={index}
              block={item}
              color={color}
              kmh={kmh}
              zoneHint={zoneHint}
              depth={depth + 1}
              first={index === 0}
              last={index === block.steps.length - 1}
              onChange={(next) => setItem(index, next)}
              onRemove={() => dropItem(index)}
              onMove={(delta) => moveItem(index, delta)}
            />
          ) : (
            <StepRow key={index} step={item} color={color} kmh={kmh} zoneHint={zoneHint} order={interval ? null : order} onChange={(next) => setItem(index, next)} onRemove={() => dropItem(index)} />
          ),
        )}
      </div>
      {interval ? (
        <div className="mt-2 flex gap-3 px-1">
          <button type="button" onClick={() => onChange({ ...block, steps: [...block.steps, step('recover', 'time', 60)] })} className="text-xs font-semibold text-slate-400 hover:text-slate-900">
            {t('+ Step')}
          </button>
          {depth < 1 ? (
            <button
              type="button"
              onClick={() => onChange({ ...block, steps: [...block.steps, { repeat: 3, steps: [step('active', 'km', 200), step('recover', 'time', 45)] }] })}
              className="text-xs font-semibold text-slate-400 hover:text-slate-900"
            >
              {t('+ Intervals')}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

function StepRow({
  step: item,
  color,
  kmh,
  zoneHint,
  order,
  onChange,
  onRemove,
}: {
  step: Step
  color: string
  kmh: number | null
  zoneHint?: string
  order: ReactNode
  onChange: (step: Step) => void
  onRemove: () => void
}) {
  const t = useT()
  const accent = item.kind === 'active' ? color : KIND_COLOR[item.kind]
  const switchTo = (by: Measure) => {
    if (by === item.by) return
    const speed = item.pace ? 1000 / item.pace : kmh ? kmh / 3.6 : null
    if (by === 'km') onChange({ ...item, by, value: speed ? Math.max(100, Math.round((item.value * speed) / 100) * 100) : 1000 })
    else onChange({ ...item, by, value: speed ? Math.max(15, Math.round(item.value / speed / 15) * 15) : 300 })
  }
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border border-slate-200/80 py-2 pl-3.5 pr-1.5" style={{ background: stepSurface(accent), borderLeftWidth: 4, borderLeftColor: accent }}>
      <select
        aria-label={t('Step type')}
        value={item.kind}
        onChange={(event) => onChange({ ...item, kind: event.target.value as StepKind })}
        className="cursor-pointer rounded-md bg-transparent py-1 text-sm font-semibold text-slate-900 outline-none focus-visible:ring-1 focus-visible:ring-white/40"
      >
        {(Object.keys(KIND_LABEL) as StepKind[]).map((kind) => (
          <option key={kind} value={kind} className="bg-white">
            {t(KIND_LABEL[kind])}
          </option>
        ))}
      </select>
      <Toggle
        small
        label={t('Measure')}
        value={item.by}
        options={[
          { id: 'time', label: t('Time') },
          { id: 'km', label: t('Dist') },
        ]}
        onChange={switchTo}
      />
      {item.by === 'time' ? (
        <Field
          key="time"
          label={t('Duration, minutes:seconds')}
          value={item.value}
          format={formatClock}
          parse={(text) => {
            const seconds = parseClock(text)
            return seconds && seconds >= 10 ? Math.min(6 * 3600, seconds) : null
          }}
          onCommit={(value) => value != null && onChange({ ...item, value })}
          className="rounded-lg bg-white/80 px-2 py-1"
          inputClass="w-14 text-sm font-semibold"
          inputMode="text"
        />
      ) : (
        <Field
          key="km"
          label={t('Distance in metres')}
          value={item.value}
          format={(value) => String(Math.round(value))}
          parse={(text) => {
            const meters = Number(text)
            return Number.isFinite(meters) && meters >= 50 ? Math.min(100_000, Math.round(meters)) : null
          }}
          onCommit={(value) => value != null && onChange({ ...item, value })}
          suffix="m"
          className="rounded-lg bg-white/80 px-2 py-1"
          inputClass="w-12 text-right text-sm font-semibold"
          inputMode="numeric"
        />
      )}
      <Field
        optional
        label={t('Pace target, minutes:seconds per km')}
        value={item.pace}
        format={formatPace}
        parse={(text) => {
          const seconds = parseClock(text.includes(':') ? text : `${text}:00`)
          return seconds && seconds >= 120 && seconds <= 900 ? seconds : null
        }}
        onCommit={(pace) => onChange({ ...item, pace })}
        placeholder={item.kind === 'active' ? t('pace') : (zoneHint ?? t('pace'))}
        suffix="/km"
        className="rounded-lg bg-white/80 px-2 py-1"
        inputClass="w-10 text-right text-sm"
        inputMode="text"
      />
      <span className="ml-auto flex items-center">
        {order}
        <IconButton label={t('Remove step')} onClick={onRemove}>
          <CloseIcon />
        </IconButton>
      </span>
    </div>
  )
}

/** Shape of the workout: width is time, height is effort. */
export function WorkoutStrip({ blocks, tag, kmh, small = false, className = '' }: { blocks: Block[]; tag: SessionTag; kmh: number | null; small?: boolean; className?: string }) {
  const parts: { seconds: number; kind: StepKind }[] = []
  const expand = (block: Block) => {
    for (let round = 0; round < block.repeat; round += 1) {
      for (const item of block.steps) {
        if (isBlock(item)) expand(item)
        else {
          const speed = item.pace ? 1000 / item.pace : (kmh ?? 10) / 3.6
          parts.push({ seconds: item.by === 'time' ? item.value : item.value / speed, kind: item.kind })
        }
      }
    }
  }
  for (const block of blocks) expand(block)
  if (parts.length === 0) return null
  const activeHeight = isHard(tag) ? '100%' : '62%'
  return (
    <div aria-hidden className={`flex items-end gap-[2px] ${small ? 'h-6' : 'h-12'} ${className}`}>
      {parts.map((part, index) => (
        <span
          key={index}
          className="min-w-[2px] rounded-[3px]"
          style={{
            flexGrow: part.seconds,
            flexBasis: 0,
            height: part.kind === 'active' ? activeHeight : part.kind === 'warmup' ? '40%' : '26%',
            background: kindColor(part.kind, tag),
          }}
        />
      ))}
    </div>
  )
}

function kindColor(kind: StepKind, tag: SessionTag): string {
  return kind === 'active' ? TAG_PALETTE[tag].chart : KIND_COLOR[kind]
}

export function TagPicker({ value, onChange }: { value: SessionTag; onChange: (tag: SessionTag) => void }) {
  const t = useT()
  return (
    <div role="radiogroup" aria-label={t('Session type')} className="flex flex-wrap gap-2">
      {SESSION_TAGS.map((item) => {
        const on = value === item.id
        const tone = TAG_PALETTE[item.id]
        return (
          <button
            key={item.id}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(item.id)}
            className="rounded-full px-4 py-2 text-sm font-semibold"
            style={on ? { background: tone.badge, color: tone.text, boxShadow: `inset 0 0 0 1px ${tone.chart}` } : { boxShadow: 'inset 0 0 0 1px #E2E8F0', color: '#94A3B8' }}
          >
            {tagLabel(item.id)}
          </button>
        )
      })}
    </div>
  )
}

function SportPicker({ value, onChange }: { value: PlanSport; onChange: (sport: PlanSport) => void }) {
  const t = useT()
  const sports: { id: PlanSport; label: Key; enabled: boolean }[] = [
    { id: 'run', label: 'Run', enabled: true },
    { id: 'strength', label: 'Strength', enabled: true },
    { id: 'swim', label: 'Swim', enabled: false },
    { id: 'ride', label: 'Bike', enabled: false },
  ]
  // The highlight is one element that slides to the chosen sport.
  const track = useRef<HTMLDivElement>(null)
  const [pill, setPill] = useState<{ left: number; width: number } | null>(null)
  useLayoutEffect(() => {
    const el = track.current
    if (!el) return
    const place = () => {
      const button = el.querySelector<HTMLElement>('[aria-checked="true"]')
      if (button) setPill({ left: button.offsetLeft, width: button.offsetWidth })
    }
    place()
    const observer = new ResizeObserver(place)
    observer.observe(el)
    return () => observer.disconnect()
  }, [value])
  return (
    <div ref={track} role="radiogroup" aria-label={t('Sport')} className="relative flex rounded-xl bg-slate-100 p-1 sm:w-fit">
      {pill ? (
        <span
          aria-hidden="true"
          className="absolute inset-y-1 left-0 rounded-lg bg-white shadow-sm ring-1 ring-inset ring-sky-300 transition-[transform,width] duration-[240ms] ease-out motion-reduce:transition-none"
          style={{ width: pill.width, transform: `translateX(${pill.left}px)` }}
        />
      ) : null}
      {sports.map((sport) => {
        const on = sport.enabled && value === sport.id
        return (
          <button
            key={sport.id}
            type="button"
            role="radio"
            aria-checked={on}
            disabled={!sport.enabled}
            title={sport.enabled ? undefined : t('Coming soon')}
            onClick={() => onChange(sport.id)}
            className={`relative flex flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-lg px-3 py-2 text-sm font-semibold transition-colors duration-[240ms] focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-500/50 sm:flex-none ${sport.enabled ? '' : 'max-sm:hidden'} ${on ? 'text-slate-900' : sport.enabled ? 'text-slate-600 hover:text-slate-900' : 'cursor-not-allowed text-slate-400'}`}
          >
            <SportIcon sport={sport.id} className="h-4 w-4" />
            {t(sport.label)}
            {sport.enabled ? null : <span className="text-[10px] font-medium uppercase tracking-wider">{t('soon')}</span>}
          </button>
        )
      })}
    </div>
  )
}

export function Field({
  label,
  value,
  format,
  parse,
  onCommit,
  optional = false,
  placeholder,
  prefix,
  suffix,
  className = '',
  inputClass = '',
  inputMode = 'decimal',
}: {
  label: string
  value: number | null
  format: (value: number) => string
  parse: (text: string) => number | null
  onCommit: (value: number | null) => void
  optional?: boolean
  placeholder?: string
  prefix?: string
  suffix?: string
  className?: string
  inputClass?: string
  inputMode?: 'decimal' | 'numeric' | 'text'
}) {
  const shown = value == null ? '' : format(value)
  const [text, setText] = useState(shown)
  useEffect(() => setText(shown), [shown])
  const commit = () => {
    if (text.trim() === '') {
      if (optional) onCommit(null)
      else setText(shown)
      return
    }
    const parsed = parse(text.trim())
    if (parsed == null) {
      setText(shown)
      return
    }
    setText(format(parsed))
    onCommit(parsed)
  }
  return (
    <label className={`flex items-baseline gap-1 ${className}`}>
      {prefix ? <span className="shrink-0">{prefix}</span> : null}
      <input
        aria-label={label}
        value={text}
        placeholder={placeholder}
        inputMode={inputMode}
        onChange={(event) => setText(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur()
        }}
        className={`min-w-0 rounded-md bg-transparent tabular-nums text-slate-900 outline-none placeholder:text-slate-400 focus-visible:bg-white/[0.04] ${inputClass}`}
      />
      {suffix ? <span className="shrink-0 text-xs text-slate-400">{suffix}</span> : null}
    </label>
  )
}

function Toggle<T extends string>({ label, value, options, onChange, small = false }: { label: string; value: T; options: { id: T; label: string }[]; onChange: (value: T) => void; small?: boolean }) {
  return (
    <div role="group" aria-label={label} className="inline-flex rounded-full border border-sky-200 bg-white p-0.5">
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          aria-pressed={value === option.id}
          onClick={() => onChange(option.id)}
          className={`rounded-full font-semibold ${small ? 'px-2.5 py-1 text-[11px]' : 'px-3.5 py-1 text-xs'} ${value === option.id ? 'bg-sky-500 text-white' : 'text-slate-500 hover:text-slate-900'}`}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

/** With `fold`, the title is a button that shows or hides the content. */
function Section({ label, action, fold, children }: { label: string; action?: ReactNode; fold?: { open: boolean; onToggle: () => void }; children: ReactNode }) {
  return (
    <section className="mt-7">
      <div className={`flex items-center justify-between ${fold && !fold.open ? '' : 'mb-3'}`}>
        {fold ? (
          <h2 className="text-[11px] font-medium uppercase tracking-[0.16em] text-slate-400">
            <button type="button" aria-expanded={fold.open} onClick={fold.onToggle} className="flex items-center gap-1.5 uppercase tracking-[0.16em] hover:text-slate-900">
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={`transition-transform ${fold.open ? 'rotate-90' : ''}`}>
                <path d="m4.5 2.5 3.5 3.5-3.5 3.5" />
              </svg>
              {label}
            </button>
          </h2>
        ) : (
          <h2 className="text-[11px] font-medium uppercase tracking-[0.16em] text-slate-400">{label}</h2>
        )}
        {action}
      </div>
      {fold && !fold.open ? null : children}
    </section>
  )
}

function InfoCard({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-breeze px-4 py-3">
      <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-slate-400">{label}</p>
      <p className="mt-1.5 text-sm">{children}</p>
    </div>
  )
}

function Stat({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-breeze px-4 py-3">
      <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-slate-400">{label}</p>
      <p className="mt-1.5 font-display text-2xl font-semibold tabular-nums">{value}</p>
      <p className="text-xs tabular-nums text-slate-400">{sub}</p>
    </div>
  )
}

function BackLink({ onClick }: { onClick: () => void }) {
  const t = useT()
  return (
    <button type="button" onClick={onClick} className="-my-2 py-2 text-sm text-slate-400 hover:text-slate-900">
      {t('← Week')}
    </button>
  )
}

function TextButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="text-xs font-semibold text-slate-400 hover:text-slate-900">
      {children}
    </button>
  )
}

function AddButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="inline-flex items-center justify-center gap-1.5 rounded-2xl border-2 border-dashed border-sky-200 bg-canvas/80 px-3.5 py-2 text-xs font-bold text-sky-700 transition-all hover:border-sky-400 hover:bg-sky-50">
      <span className="text-base leading-none">+</span>
      {children}
    </button>
  )
}

function RoundButton({ label, onClick, small = false, children }: { label: string; onClick: () => void; small?: boolean; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className={`grid place-items-center rounded-full border border-slate-200 text-slate-900 hover:bg-sky-50 ${small ? 'h-7 w-7 text-sm' : 'h-11 w-11 text-lg'}`}
    >
      {children}
    </button>
  )
}

function IconButton({ label, onClick, disabled = false, children }: { label: string; onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <button type="button" aria-label={label} disabled={disabled} onClick={onClick} className="grid h-8 w-8 place-items-center rounded-full text-slate-400 hover:bg-sky-50 hover:text-slate-900 disabled:opacity-25 disabled:hover:bg-transparent">
      {children}
    </button>
  )
}

function Arrow({ up = false }: { up?: boolean }) {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={up ? 'M4 10l4-4 4 4' : 'M4 6l4 4 4-4'} />
    </svg>
  )
}

export function CloseIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
      <path d="M4 4l8 8M12 4l-8 8" />
    </svg>
  )
}

export function CheckIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2.5 6.2 4.8 8.5 9.5 3.5" />
    </svg>
  )
}
