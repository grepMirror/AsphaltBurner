import type { Activity, Lap } from '../types'
import { STROKE_LABEL, isSwim, lapsOrSplits, pacePer100, pacePerKm, poolLabel, stepsPerMinute, strokesPerLength, swimTotals, swolf } from './laps'

/**
 * Plain text of one activity, lap by lap, for pasting into a chat with a coach or an assistant.
 * English and locale-free on purpose: the reader is a model, not the app's user.
 */

const SPORT_NAME: Record<Activity['sport'], string> = {
  run: 'Running',
  swim: 'Swimming',
  ride: 'Cycling',
  strength: 'Strength training',
  other: 'Other',
}

/** `6:09`, `40:38`, `1:02:03`. */
export function clock(seconds: number): string {
  const total = Math.max(0, Math.round(seconds))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const rest = String(total % 60).padStart(2, '0')
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`
}

/** Local wall clock: `2026-12-02 13:09`. */
export function stamp(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

const km = (meters: number) => `${(meters / 1000).toFixed(2)} km`
const bpm = (value: number | null | undefined) => (value ? `${Math.round(value)} bpm` : null)

function sportText(activity: Activity): string {
  const name = activity.sport === 'other' ? activity.type || SPORT_NAME.other : SPORT_NAME[activity.sport]
  const sub = activity.subSport && activity.subSport !== 'generic' ? activity.subSport : isSwim(activity) && activity.poolLengthM ? 'lap_swimming' : null
  return sub ? `${name} (\`${sub}\`)` : name
}

function maxHrOf(activity: Activity): number | null {
  if (activity.maxHr) return activity.maxHr
  const heart = (activity.stream ?? []).map((point) => point.hr).filter((value): value is number => value !== null && value > 0)
  return heart.length ? Math.max(...heart) : null
}

function heartText(activity: Activity): string | null {
  const avg = activity.avgHr ? Math.round(activity.avgHr) : null
  const max = maxHrOf(activity)
  if (avg && max) return `Avg ${avg} / Max ${Math.round(max)} bpm`
  if (avg) return `Avg ${avg} bpm`
  if (max) return `Max ${Math.round(max)} bpm`
  return null
}

function avgCadenceOf(activity: Activity): number | null {
  if (activity.avgCadence) return activity.avgCadence
  const cadence = (activity.stream ?? []).map((point) => point.cad).filter((value): value is number => value !== null && value > 0)
  return cadence.length ? cadence.reduce((sum, value) => sum + value, 0) / cadence.length : null
}

function cadenceText(sport: Activity['sport'], cadence: number | null | undefined): string | null {
  if (!cadence || cadence <= 0) return null
  if (sport === 'run') return `${Math.round(stepsPerMinute(cadence) ?? 0)} spm`
  if (sport === 'ride') return `${Math.round(cadence)} rpm`
  return null
}

function field(label: string, value: string | null): string | null {
  return value === null ? null : `**${label}:** ${value}`
}

function join(parts: (string | null)[], separator = ' | '): string {
  return parts.filter((part): part is string => part !== null && part !== '').join(separator)
}

function swimHeader(activity: Activity): string {
  const totals = swimTotals(activity)
  const pace = totals?.pace100 ?? pacePer100(activity.distanceM, activity.movingSec)
  return join([
    field('Date', stamp(activity.date)),
    field('Sport', sportText(activity)),
    field('Pool', poolLabel(activity)),
    field('Distance', `${Math.round(activity.distanceM || totals?.distanceM || 0)} m`),
    field('Active Time', clock(totals?.activeSec ?? activity.movingSec)),
    field('Elapsed', clock(activity.elapsedSec || activity.movingSec)),
    field('Avg Pace', pace === null ? null : `${clock(pace)} /100m`),
    field('HR', heartText(activity)),
    field('Avg SWOLF', totals?.swolf == null ? null : String(totals.swolf)),
    field('Avg Strokes/Len', totals?.strokesPerLength == null ? null : totals.strokesPerLength.toFixed(1)),
  ])
}

function swimLap(lap: Lap, number: number): string {
  if (lap.kind === 'rest') return `- #${number} [Rest] ${clock(lap.timerSec || lap.elapsedSec)}`
  const pace = pacePer100(lap.distanceM, lap.timerSec)
  const perLength = strokesPerLength(lap)
  const score = swolf(lap)
  return `- #${number} [Interval ${number}] ${join([
    `${Math.round(lap.distanceM)} m in ${clock(lap.timerSec)}`,
    pace === null ? null : `${clock(pace)}/100m`,
    lap.stroke ? STROKE_LABEL[lap.stroke] : null,
    score === null ? null : `SWOLF ${score}`,
    perLength === null ? null : `${perLength.toFixed(1)} strk/L`,
    bpm(lap.avgHr),
  ])}`
}

function pace(activity: Pick<Activity, 'sport'>, distanceM: number, seconds: number, spaced: boolean): string | null {
  if (activity.sport === 'ride') {
    if (distanceM <= 0 || seconds <= 0) return null
    return `${(distanceM / 1000 / (seconds / 3600)).toFixed(1)} km/h`
  }
  const perKm = pacePerKm(distanceM, seconds)
  return perKm === null ? null : `${clock(perKm)}${spaced ? ' ' : ''}/km`
}

function landHeader(activity: Activity): string {
  const cadence = cadenceText(activity.sport, avgCadenceOf(activity))
  return join([
    field('Date', stamp(activity.date)),
    field('Sport', sportText(activity)),
    field('Distance', km(activity.distanceM)),
    field('Moving Time', clock(activity.movingSec)),
    field('Elapsed', clock(activity.elapsedSec || activity.movingSec)),
    field(activity.sport === 'ride' ? 'Avg Speed' : 'Avg Pace', pace(activity, activity.distanceM, activity.movingSec, true)),
    field('HR', heartText(activity)),
    field('Elevation', activity.elevationM > 0 ? `+${Math.round(activity.elevationM)} m` : null),
    field('Avg Cadence', cadence),
  ])
}

function landLap(activity: Activity, lap: Lap, number: number, label: string): string {
  const heart = lap.avgHr ? `${Math.round(lap.avgHr)} bpm${lap.maxHr ? ` (max ${Math.round(lap.maxHr)})` : ''}` : null
  if (lap.kind === 'rest' && lap.distanceM < 10) return `- #${number} [Rest] ${join([clock(lap.timerSec || lap.elapsedSec), heart])}`
  return `- #${number} [${lap.kind === 'rest' ? 'Rest' : `${label} ${number}`}] ${join([
    `${km(lap.distanceM)} in ${clock(lap.timerSec)}`,
    pace(activity, lap.distanceM, lap.timerSec, false),
    heart,
    cadenceText(activity.sport, lap.avgCadence),
    lap.ascentM && lap.ascentM > 0 ? `+${Math.round(lap.ascentM)} m` : null,
  ])}`
}

export type SessionTextMode = 'laps' | 'lengths'

/** True when a swim has per-length FIT records stored on at least one active interval. */
export function hasSwimLengths(activity: Activity): boolean {
  return (activity.laps ?? []).some((lap) => lap.kind === 'active' && (lap.lengthItems?.length ?? 0) > 0)
}

function swimLengthLines(activity: Activity, laps: Lap[]): string[] {
  const poolM = activity.poolLengthM && activity.poolLengthM > 0 ? activity.poolLengthM : null
  const lines: string[] = []
  let intervalNum = 0
  let lengthNum = 0
  for (let index = 0; index < laps.length; index++) {
    const lap = laps[index]
    if (lap.kind === 'rest') {
      lines.push(`- [Rest] ${clock(lap.timerSec || lap.elapsedSec)}`)
      continue
    }
    intervalNum++
    const items = lap.lengthItems
    if (!items || items.length === 0) {
      lines.push(swimLap(lap, index + 1))
      continue
    }
    const dist = poolM ?? (lap.lengths && lap.lengths > 0 && lap.distanceM > 0 ? lap.distanceM / lap.lengths : 0)
    const distText = dist > 0 ? `${Math.round(dist)} m` : null
    for (const item of items) {
      lengthNum++
      const pace = dist > 0 ? pacePer100(dist, item.timerSec) : null
      const score = item.strokes !== null && item.timerSec > 0 ? Math.round(item.timerSec + item.strokes) : null
      const stroke = item.stroke ?? lap.stroke
      lines.push(
        `- #${lengthNum} [Length ${lengthNum} · Int ${intervalNum}] ${join([
          distText ? `${distText} in ${clock(item.timerSec)}` : clock(item.timerSec),
          pace === null ? null : `${clock(pace)}/100m`,
          stroke ? STROKE_LABEL[stroke] : null,
          score === null ? null : `SWOLF ${score}`,
          item.strokes === null ? null : `${item.strokes} strk`,
        ])}`,
      )
    }
  }
  return lines
}

/**
 * The whole activity as text: a title, one header line with the session figures, then one line per lap.
 * Pool swims list every interval and every rest; when `mode` is `'lengths'` and per-length FIT data is present,
 * each 25 m / 50 m length is listed individually. Activities without laps fall back to 1 km splits of the stream.
 * `number` is the session number in the title, for pasting several sessions one after another.
 */
/**
 * A strength session: a header with the totals, then one line per working set. Rest sets are left out.
 * The sets are only there when the FIT file had them; otherwise the header alone is written.
 */
function strengthText(activity: Activity, number: number): string {
  const totals = activity.metrics?.strength
  const header = join([
    field('Date', stamp(activity.date)),
    field('Sport', sportText(activity)),
    field('Active Time', clock(activity.movingSec)),
    field('Elapsed', clock(activity.elapsedSec || activity.movingSec)),
    field('HR', heartText(activity)),
    field('Sets', totals?.totalSets == null ? null : String(totals.totalSets)),
    field('Reps', totals?.totalReps == null ? null : String(totals.totalReps)),
    field('Volume', totals?.totalVolumeKg == null ? null : `${Math.round(totals.totalVolumeKg)} kg`),
  ])
  const working = (totals?.sets ?? []).filter((set) => set.kind === 'active')
  const lines = working.map((set, index) =>
    `- #${index + 1} [${set.exercise}] ${join([
      set.reps === null ? null : `${set.reps} reps`,
      set.weightKg === null ? null : `${set.weightKg} kg`,
      set.durationSec > 0 ? clock(set.durationSec) : null,
      set.rir != null ? `RIR ${set.rir}` : null,
    ])}`,
  )
  const notes = (totals?.exerciseNotes ?? [])
    .filter((note) => note.note)
    .map((note) => `- Note [${note.name}]: ${note.note}`)
  return [`Session ${number}: ${activity.name}`, '', header, ...lines, ...notes].join('\n')
}

export function sessionText(activity: Activity, number = 1, mode: SessionTextMode = 'laps'): string {
  // Strength has no distance, so the land layout (km, pace) does not apply.
  if (activity.sport === 'strength') return strengthText(activity, number)
  const swim = isSwim(activity)
  const { laps, fromStream } = lapsOrSplits(activity)
  const header = swim ? swimHeader(activity) : landHeader(activity)
  const lines =
    swim && mode === 'lengths'
      ? swimLengthLines(activity, laps)
      : laps.map((lap, index) => (swim ? swimLap(lap, index + 1) : landLap(activity, lap, index + 1, fromStream ? 'Km' : 'Lap')))
  return [`Session ${number}: ${activity.name}`, '', header, ...lines].join('\n')
}
