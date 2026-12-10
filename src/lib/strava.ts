import FitParser, { type FitData, type FitLap, type FitLength } from 'fit-file-parser'
import JSZip from 'jszip'
import { t } from './i18n'
import type { Activity, ActivityMetrics, ImportReport, ImportedUser, Lap, Sport, StrengthSet, StreamPoint, SwimLength, SwimStroke } from '../types'
import { mergeMetrics } from './activityModel'

const RUN = new Set(['run', 'virtualrun', 'trailrun', 'snowshoe', 'trail'])
const SWIM = new Set(['swim', 'swimming', 'openwaterswim', 'poolswim'])
const RIDE = new Set(['ride', 'virtualride', 'mountainbikeride', 'gravelride', 'ebikeride', 'emountainbikeride', 'velomobile', 'handcycle'])
/** Gym and strength sessions: Strava and Garmin type names, folded. `workout` is Strava's generic gym type. */
const STRENGTH = new Set(['weighttraining', 'strength', 'strengthtraining', 'functionalstrengthtraining', 'crossfit', 'workout', 'hiit'])

const TRACK_EXTENSIONS = ['.gpx', '.gpx.gz', '.fit', '.fit.gz']

export type ImportProgress = {
  done: number
  total: number
  label: string
}

type Draft = Activity & { file: string }

/** What a FIT file adds to an activity besides the map and the stream. */
export type FitDetail = Pick<Activity, 'laps' | 'poolLengthM' | 'poolUnit' | 'subSport' | 'maxHr' | 'avgCadence' | 'avgPower' | 'metrics'>

/** Session-level totals from a FIT file (used by live connectors that do not have a Strava CSV). */
export type FitSummary = {
  movingSec: number | null
  elapsedSec: number | null
  distanceM: number | null
  elevationM: number | null
  avgHr: number | null
}

export type TrackFile = {
  track: [number, number][]
  stream: StreamPoint[]
  /** When the file says the activity started, in ms since epoch. Null when it does not say. */
  startedAt: number | null
  /** Empty for a GPX file. */
  detail: FitDetail
  /** Session-level totals from FIT session/laps. Undefined for GPX files. */
  summary?: FitSummary
}

export function parseCsv(text: string): Record<string, string>[] {
  const source = text.replace(/^\uFEFF/, '')
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false

  for (let index = 0; index < source.length; index += 1) {
    const char = source[index]
    if (quoted) {
      if (char === '"') {
        if (source[index + 1] === '"') {
          cell += '"'
          index += 1
        } else {
          quoted = false
        }
      } else {
        cell += char
      }
      continue
    }
    if (char === '"') {
      quoted = true
    } else if (char === ',') {
      row.push(cell)
      cell = ''
    } else if (char === '\n') {
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
    } else if (char !== '\r') {
      cell += char
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell)
    rows.push(row)
  }

  const header = rows[0]?.map((name) => name.trim()) ?? []
  if (header.length === 0) return []

  return rows.slice(1).flatMap((values) => {
    if (!values.some((value) => value.trim())) return []
    const record: Record<string, string> = {}
    header.forEach((name, index) => {
      if (!name) return
      const value = values[index] ?? ''
      // Strava repeats Distance. The first value is kilometers; the later one is meters.
      if (record[name] === undefined || value.trim()) record[name] = value
    })
    return [record]
  })
}

/** Lowercase, strip accents and typographic apostrophes so French and English labels compare equally. */
function fold(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[’‘`]/g, "'")
    .toLowerCase()
    .trim()
}

export function sportFromType(type: string): Sport {
  const key = fold(type).replace(/[\s_'-]/g, '')
  if (RUN.has(key)) return 'run'
  if (SWIM.has(key)) return 'swim'
  if (RIDE.has(key)) return 'ride'
  if (STRENGTH.has(key)) return 'strength'
  // French exports: "Course à pied", "Course sur sentier", "Vélo", "Sortie à vélo gravel", "Natation"... Hikes ("Randonnée") are not runs.
  if (key.startsWith('course')) return 'run'
  if (key.startsWith('natation')) return 'swim'
  if (key.startsWith('velo') || key.startsWith('sortieavelo') || key.startsWith('vtt') || key.startsWith('sortieenvtt')) return 'ride'
  if (key.startsWith('renforcement') || key.startsWith('musculation') || key.startsWith('gainage')) return 'strength'
  return 'other'
}

function numberFrom(value: string | undefined): number {
  if (!value) return 0
  const parsed = Number(value.replace(',', '.').trim())
  return Number.isFinite(parsed) ? parsed : 0
}

function nullableNumber(value: string | undefined): number | null {
  if (!value?.trim()) return null
  const parsed = Number(value.replace(',', '.').trim())
  return Number.isFinite(parsed) ? parsed : null
}

const FRENCH_MONTHS: Record<string, number> = {
  janv: 0, janvier: 0,
  fevr: 1, fevrier: 1,
  mars: 2,
  avr: 3, avril: 3,
  mai: 4,
  juin: 5,
  juil: 6, juillet: 6,
  aout: 7,
  sept: 8, septembre: 8,
  oct: 9, octobre: 9,
  nov: 10, novembre: 10,
  dec: 11, decembre: 11,
}

/** French export dates look like "19 nov. 2026, 07:48:11". Strava exports are in UTC. */
function parseFrenchDate(value: string): string | null {
  const match = fold(value).match(/^(\d{1,2})\s+([a-z]+)\.?,?\s+(\d{4}),?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?$/)
  if (!match) return null
  const month = FRENCH_MONTHS[match[2]]
  if (month === undefined) return null
  const time = Date.UTC(Number(match[3]), month, Number(match[1]), Number(match[4]), Number(match[5]), Number(match[6] ?? 0))
  return Number.isNaN(time) ? null : new Date(time).toISOString()
}

function parseStravaDate(value: string): string | null {
  const trimmed = value.trim()
  if (!trimmed) return null
  const french = parseFrenchDate(trimmed)
  if (french) return french
  const parsed = Date.parse(trimmed)
  if (Number.isNaN(parsed)) return null
  return new Date(parsed).toISOString()
}

export function downsample(track: [number, number][], maxPoints: number): [number, number][] {
  if (track.length <= maxPoints) return track
  const step = (track.length - 1) / (maxPoints - 1)
  const next: [number, number][] = []
  for (let index = 0; index < maxPoints; index += 1) {
    next.push(track[Math.round(index * step)])
  }
  return next
}

/** FIT stores coordinates as semicircles. The parser usually converts them to degrees. */
function toDegrees(value: number): number {
  if (Math.abs(value) <= 180) return value
  return value * (180 / 2147483648)
}

function thin<T>(items: T[], maxPoints: number): T[] {
  if (items.length <= maxPoints) return items
  const step = (items.length - 1) / (maxPoints - 1)
  const next: T[] = []
  for (let index = 0; index < maxPoints; index += 1) next.push(items[Math.round(index * step)])
  return next
}

function haversine(from: [number, number], to: [number, number]): number {
  const radius = 6371000
  const lat1 = (from[0] * Math.PI) / 180
  const lat2 = (to[0] * Math.PI) / 180
  const dLat = lat2 - lat1
  const dLon = ((to[1] - from[1]) * Math.PI) / 180
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2
  return 2 * radius * Math.asin(Math.min(1, Math.sqrt(h)))
}

export function parseGpx(xml: string): TrackFile {
  const track: [number, number][] = []
  const raw: Array<{ lat: number; lon: number; t: number | null; alt: number | null; hr: number | null; cad: number | null }> = []
  const pattern = /<trkpt\b([^>]*)>([\s\S]*?)<\/trkpt>/gi
  for (const match of xml.matchAll(pattern)) {
    const attrs = match[1]
    const body = match[2]
    const lat = Number(attrs.match(/\blat="([^"]+)"/i)?.[1])
    const lon = Number(attrs.match(/\blon="([^"]+)"/i)?.[1])
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue
    track.push([lat, lon])
    const time = body.match(/<time>([^<]+)<\/time>/i)?.[1]
    const parsedTime = time ? Date.parse(time) : Number.NaN
    const ele = Number(body.match(/<ele>([^<]+)<\/ele>/i)?.[1])
    const hr = Number(body.match(/<(?:[\w-]+:)?hr>([^<]+)</i)?.[1])
    const cad = Number(body.match(/<(?:[\w-]+:)?cad>([^<]+)</i)?.[1])
    raw.push({
      lat,
      lon,
      t: Number.isNaN(parsedTime) ? null : parsedTime,
      alt: Number.isFinite(ele) ? ele : null,
      hr: Number.isFinite(hr) && hr > 0 ? hr : null,
      cad: Number.isFinite(cad) && cad > 0 ? cad : null,
    })
  }

  let distance = 0
  const origin = raw.find((point) => point.t !== null)?.t ?? null
  const stream = raw.map((point, index) => {
    if (index > 0) distance += haversine([raw[index - 1].lat, raw[index - 1].lon], [point.lat, point.lon])
    const previous = raw[index - 1]
    const seconds = origin !== null && point.t !== null ? (point.t - origin) / 1000 : index
    let speed: number | null = null
    if (previous && point.t !== null && previous.t !== null && point.t > previous.t) {
      const step = haversine([previous.lat, previous.lon], [point.lat, point.lon])
      speed = step / ((point.t - previous.t) / 1000)
    }
    return { t: seconds, d: distance, alt: point.alt, hr: point.hr, cad: point.cad, speed }
  })

  return { track: downsample(track, 180), stream: thin(stream, 360), startedAt: origin, detail: {} }
}

/** Column names per field, English first, then the French export. Compared accent- and case-insensitively. */
const COLUMNS = {
  date: ['Activity Date', "Date de l'activité"],
  type: ['Activity Type', "Type d'activité"],
  id: ['Activity ID', "ID de l'activité"],
  name: ['Activity Name', "Nom de l'activité"],
  moving: ['Moving Time', 'Durée de déplacement'],
  elapsed: ['Elapsed Time', 'Temps écoulé'],
  distance: ['Distance'],
  elevation: ['Elevation Gain', 'Dénivelé positif'],
  avgHr: ['Average Heart Rate', 'Fréquence cardiaque moyenne'],
  file: ['Filename', 'Nom du fichier'],
} as const

function activitiesFromCsv(rows: Record<string, string>[]): Draft[] {
  return rows.flatMap((raw, index) => {
    const row = new Map<string, string>()
    for (const [name, value] of Object.entries(raw)) row.set(fold(name), value)
    const get = (names: readonly string[]): string => {
      for (const name of names) {
        const value = row.get(fold(name))
        if (value?.trim()) return value
      }
      return ''
    }

    const date = parseStravaDate(get(COLUMNS.date))
    if (!date) return []
    const type = get(COLUMNS.type).trim() || 'Workout'
    const moving = numberFrom(get(COLUMNS.moving))
    const elapsed = numberFrom(get(COLUMNS.elapsed))
    return [
      {
        id: get(COLUMNS.id).trim() || `row-${index + 1}`,
        name: get(COLUMNS.name).trim() || t('Session'),
        type,
        sport: sportFromType(type),
        date,
        movingSec: moving || elapsed,
        elapsedSec: elapsed || moving,
        distanceM: numberFrom(get(COLUMNS.distance)),
        elevationM: numberFrom(get(COLUMNS.elevation)),
        avgHr: nullableNumber(get(COLUMNS.avgHr)),
        track: [],
        stream: [],
        file: get(COLUMNS.file).trim(),
      },
    ]
  })
}

async function gunzip(buffer: ArrayBuffer): Promise<ArrayBuffer> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error(t('gzip is not supported in this browser'))
  }
  const stream = new Blob([buffer]).stream().pipeThrough(new DecompressionStream('gzip'))
  return new Response(stream).arrayBuffer()
}

function optionalNumber(value: number | undefined, acceptZero = true): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null
  if (!acceptZero && value <= 0) return null
  return value
}

/** FIT `swim_stroke` enum, by number. The parser usually gives the name already. */
const SWIM_STROKES: SwimStroke[] = ['freestyle', 'backstroke', 'breaststroke', 'butterfly', 'drill', 'mixed', 'im']

function swimStroke(value: string | number | undefined): SwimStroke | null {
  if (typeof value === 'number') return SWIM_STROKES[value] ?? null
  return SWIM_STROKES.find((stroke) => stroke === value) ?? null
}

function timeOf(value: Date | string | undefined): number | null {
  if (value === undefined) return null
  const ms = new Date(value).getTime()
  return Number.isNaN(ms) ? null : ms
}

/** FIT stores cadence as a whole number plus a fraction in a second field. */
function cadenceOf(whole: number | undefined, fraction: number | undefined): number | null {
  const base = optionalNumber(whole, false)
  if (base === null) return null
  return base + (optionalNumber(fraction) ?? 0)
}

/** Active lengths, strokes and per-length splits of one swim lap, from the length messages when the file has them. */
function swimCounts(lap: FitLap, lengths: FitLength[]): { lengths: number | null; strokes: number | null; lengthItems?: SwimLength[] } {
  const first = lap.first_length_index
  const count = lap.num_lengths
  if (typeof first === 'number' && typeof count === 'number' && count > 0 && first + count <= lengths.length) {
    const active = lengths.slice(first, first + count).filter((length) => length.length_type === 'active' || length.length_type === 1)
    if (active.length > 0) {
      return {
        lengths: active.length,
        strokes: active.reduce((sum, length) => sum + (optionalNumber(length.total_strokes) ?? 0), 0),
        lengthItems: active.map((length) => ({
          timerSec: optionalNumber(length.total_timer_time) ?? 0,
          strokes: optionalNumber(length.total_strokes),
          stroke: swimStroke(length.swim_stroke),
        })),
      }
    }
  }
  return {
    lengths: optionalNumber(lap.num_active_lengths),
    strokes: optionalNumber(lap.total_cycles ?? lap.total_strokes),
  }
}

/** Laps, pool length and session figures of a parsed FIT file. Pure, so it can be checked without a file. */
export function fitDetail(data: FitData): FitDetail {
  const session = data.sessions?.[0]
  const sport = session?.sport ?? data.laps?.[0]?.sport
  const swim = sport === 'swimming'
  const lengths = data.lengths ?? []
  const origin = timeOf(session?.start_time) ?? timeOf(data.laps?.[0]?.start_time)
  const laps: Lap[] = (data.laps ?? []).map((lap) => {
    const started = timeOf(lap.start_time)
    const timerSec = optionalNumber(lap.total_timer_time) ?? 0
    const distanceM = optionalNumber(lap.total_distance) ?? 0
    const counts = swim ? swimCounts(lap, lengths) : { lengths: null, strokes: null }
    const rest = lap.intensity === 'rest' || lap.intensity === 1 || (swim && (distanceM <= 0 || counts.lengths === 0))
    return {
      kind: rest ? 'rest' : 'active',
      startSec: started !== null && origin !== null ? Math.max(0, (started - origin) / 1000) : 0,
      timerSec,
      elapsedSec: optionalNumber(lap.total_elapsed_time) ?? timerSec,
      distanceM: rest && swim ? 0 : distanceM,
      avgHr: optionalNumber(lap.avg_heart_rate, false),
      maxHr: optionalNumber(lap.max_heart_rate, false),
      avgSpeed: optionalNumber(lap.enhanced_avg_speed ?? lap.avg_speed, false),
      avgCadence: cadenceOf(lap.avg_cadence, lap.avg_fractional_cadence),
      ascentM: optionalNumber(lap.total_ascent),
      avgPower: optionalNumber(lap.avg_power, false),
      maxPower: optionalNumber(lap.max_power, false),
      stroke: swim && !rest ? swimStroke(lap.swim_stroke) : null,
      lengths: rest ? null : counts.lengths,
      strokes: rest ? null : counts.strokes,
      ...(rest || !counts.lengthItems ? {} : { lengthItems: counts.lengthItems }),
    }
  })
  const pool = optionalNumber(session?.pool_length, false)
  const statute = session?.pool_length_unit === 'statute' || session?.pool_length_unit === 1
  // The watch's own average pace, used before anything computed from the laps. It leaves rests and drill intervals out.
  const speed = optionalNumber(session?.enhanced_avg_speed ?? session?.avg_speed, false)
  const metrics = sportMetricsOf(data, sport)
  return {
    laps,
    poolLengthM: swim && pool !== null ? pool : null,
    ...(swim && pool !== null ? { poolUnit: statute ? ('yd' as const) : ('m' as const) } : {}),
    subSport: session?.sub_sport ?? null,
    maxHr: optionalNumber(session?.max_heart_rate, false),
    avgCadence: cadenceOf(session?.avg_cadence, session?.avg_fractional_cadence),
    avgPower: optionalNumber(session?.avg_power, false),
    metrics: swim && speed !== null ? { ...metrics, swim: { pace100: 100 / speed } } : metrics,
  }
}

/** Sport figures of a session that the FIT file gives: power and training load for rides and runs, work for rides, sets for strength. */
function sportMetricsOf(data: FitData, sport: string | undefined): ActivityMetrics {
  const session = data.sessions?.[0]
  const power = {
    maxPower: optionalNumber(session?.max_power, false),
    normalizedPower: optionalNumber(session?.normalized_power, false),
  }
  const metrics: ActivityMetrics = {}
  if (sport === 'running') metrics.run = power
  if (sport === 'cycling') {
    const work = optionalNumber(session?.total_work, false)
    metrics.ride = {
      ...power,
      // FIT stores work in joules.
      workKj: work === null ? null : work / 1000,
      intensityFactor: optionalNumber(session?.intensity_factor, false),
      tss: optionalNumber(session?.training_stress_score, false),
      indoor: session?.sub_sport === 'indoor_cycling' ? true : null,
    }
  }
  const sets = strengthSetsOf(data)
  if (sets.length > 0) metrics.strength = strengthTotals(sets)
  return metrics
}

/**
 * Strength sets of a FIT file, from its `set` messages. Rest sets stay in the list for the timeline but do not count.
 * The bundled parser does not decode `set` fields, so on today's files this returns no sets.
 */
export function strengthSetsOf(data: FitData): StrengthSet[] {
  const session = data.sessions?.[0]
  const origin = timeOf(session?.start_time)
  return (data.sets ?? []).map((set, index) => {
    const started = timeOf(set.start_time)
    const rest = set.set_type === 'rest' || set.set_type === 0
    const category = set.category === undefined || set.category === null ? null : String(set.category)
    return {
      index,
      exercise: category ?? 'Exercise',
      category,
      kind: rest ? 'rest' : 'active',
      reps: optionalNumber(set.repetitions, false),
      weightKg: optionalNumber(set.weight, false),
      durationSec: optionalNumber(set.duration) ?? 0,
      startSec: started !== null && origin !== null ? Math.max(0, (started - origin) / 1000) : 0,
    }
  })
}

/** Totals of the active sets: count, reps and volume (reps times kg). */
export function strengthTotals(sets: StrengthSet[]): NonNullable<ActivityMetrics['strength']> {
  const active = sets.filter((set) => set.kind === 'active')
  return {
    totalSets: active.length,
    totalReps: active.reduce((sum, set) => sum + (set.reps ?? 0), 0),
    totalVolumeKg: active.reduce((sum, set) => sum + (set.reps ?? 0) * (set.weightKg ?? 0), 0),
    sets,
  }
}

/** Session totals from a parsed FIT file. Falls back to lap ascent totals when session ascent is missing. */
export function fitSummary(data: FitData): FitSummary {
  const session = data.sessions?.[0]
  const sessionAscent = optionalNumber(session?.total_ascent)
  const lapAscents = (data.laps ?? []).map((lap) => optionalNumber(lap.total_ascent)).filter((value): value is number => value !== null)
  const elevationM = sessionAscent ?? (lapAscents.length > 0 ? lapAscents.reduce((sum, value) => sum + value, 0) : null)
  return {
    movingSec: optionalNumber(session?.total_timer_time, false),
    elapsedSec: optionalNumber(session?.total_elapsed_time, false),
    distanceM: optionalNumber(session?.total_distance, false),
    elevationM,
    avgHr: optionalNumber(session?.avg_heart_rate, false),
  }
}

export function parseFit(buffer: ArrayBuffer): Promise<TrackFile> {
  return new Promise((resolve, reject) => {
    const parser = new FitParser({
      force: true,
      mode: 'list',
      lengthUnit: 'm',
      speedUnit: 'm/s',
      temperatureUnit: 'celsius',
      elapsedRecordField: true,
    })
    parser.parse(new Uint8Array(buffer), (error, data) => {
      if (error) {
        reject(new Error(error))
        return
      }
      const track: [number, number][] = []
      const stream: StreamPoint[] = []
      for (const record of data.records ?? []) {
        const rawLat = record.position_lat ?? record.positionLat
        const rawLon = record.position_long ?? record.positionLong
        if (typeof rawLat === 'number' && typeof rawLon === 'number') {
          const latitude = toDegrees(rawLat)
          const longitude = toDegrees(rawLon)
          if (Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180) track.push([latitude, longitude])
        }
        const elapsed = optionalNumber(record.elapsed_time)
        const distance = optionalNumber(record.distance)
        if (elapsed === null && distance === null) continue
        stream.push({
          t: elapsed ?? stream.length,
          d: distance ?? stream[stream.length - 1]?.d ?? 0,
          alt: optionalNumber(record.enhanced_altitude ?? record.altitude),
          hr: optionalNumber(record.heart_rate, false),
          cad: optionalNumber(record.cadence, false),
          speed: optionalNumber(record.enhanced_speed ?? record.speed, false),
          power: optionalNumber(record.power, false),
        })
      }
      const started = data.sessions?.[0]?.start_time
      const startedAt = started ? new Date(started).getTime() : Number.NaN
      resolve({ track: downsample(track, 180), stream: thin(stream, 360), startedAt: Number.isNaN(startedAt) ? null : startedAt, detail: fitDetail(data), summary: fitSummary(data) })
    })
  })
}

async function readTrack(bytes: ArrayBuffer, filename: string): Promise<TrackFile> {
  const lower = filename.toLowerCase()
  const payload = lower.endsWith('.gz') ? await gunzip(bytes) : bytes
  const name = lower.replace(/\.gz$/, '')
  if (name.endsWith('.gpx')) return parseGpx(new TextDecoder().decode(payload))
  if (name.endsWith('.fit')) return parseFit(payload)
  return { track: [], stream: [], startedAt: null, detail: {} }
}

function findZipEntry(files: Record<string, JSZip.JSZipObject>, filename: string): JSZip.JSZipObject | null {
  const wanted = filename.replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase()
  if (!wanted) return null
  const entries = Object.entries(files)
  const exact = entries.find(([name, entry]) => !entry.dir && name.replace(/\\/g, '/').toLowerCase() === wanted)
  if (exact) return exact[1]
  const suffix = entries.find(([name, entry]) => !entry.dir && name.replace(/\\/g, '/').toLowerCase().endsWith(`/${wanted}`))
  return suffix?.[1] ?? null
}

/** First and last name from profile.csv, when the export has one. Best effort: the column names differ by language. */
async function stravaUser(files: Record<string, JSZip.JSZipObject>): Promise<ImportedUser> {
  const none = { name: null, maxHr: null }
  const entry = Object.entries(files).find(([name, item]) => !item.dir && /(^|\/)profile\.csv$/i.test(name))
  if (!entry) return none
  const [raw] = parseCsv(await entry[1].async('string'))
  if (!raw) return none
  const row = new Map(Object.entries(raw).map(([key, value]) => [fold(key), value.trim()]))
  const pick = (...names: string[]) => names.map((name) => row.get(fold(name))).find(Boolean) ?? ''
  const name = `${pick('First Name', 'Prénom')} ${pick('Last Name', 'Nom')}`.trim()
  return { name: name || null, maxHr: null }
}

export async function readStravaZip(
  file: Blob,
  onProgress?: (progress: ImportProgress) => void,
  source: ImportReport['source'] = 'zip',
): Promise<{ activities: Activity[]; report: ImportReport; user: ImportedUser }> {
  const zip = await JSZip.loadAsync(file)
  const csvEntry = Object.entries(zip.files).find(
    ([name, entry]) => !entry.dir && name.toLowerCase().endsWith('activities.csv'),
  )
  if (!csvEntry) {
    throw new Error(t('This zip has no activities.csv. Use the export from Strava → Settings → My Account.'))
  }

  const drafts = activitiesFromCsv(parseCsv(await csvEntry[1].async('string')))
  if (drafts.length === 0) throw new Error(t('activities.csv has no dated sessions.'))

  let tracks = 0
  let skipped = 0
  let unreadable = 0

  for (let index = 0; index < drafts.length; index += 1) {
    const activity = drafts[index]
    onProgress?.({ done: index, total: drafts.length, label: activity.name })
    const filename = activity.file
    const lower = filename.toLowerCase()
    const supported = TRACK_EXTENSIONS.some((extension) => lower.endsWith(extension))
    if (!filename || !supported) {
      if (filename) skipped += 1
      continue
    }
    const entry = findZipEntry(zip.files, filename)
    if (!entry) {
      skipped += 1
      continue
    }
    try {
      const parsed = await readTrack(await entry.async('arraybuffer'), filename)
      activity.track = parsed.track
      activity.stream = parsed.stream
      const { metrics, avgPower, ...detail } = parsed.detail
      Object.assign(activity, detail, { avgPower: activity.avgPower ?? avgPower ?? null, metrics: mergeMetrics(metrics, activity.metrics) })
      if (activity.track.length >= 2) tracks += 1
    } catch {
      unreadable += 1
    }
    if (index % 8 === 0) await new Promise((resolve) => setTimeout(resolve, 0))
  }

  onProgress?.({ done: drafts.length, total: drafts.length, label: t('Done') })
  const activities = drafts.map(({ file: _file, ...activity }) => ({ ...activity, source: 'zip' as const }))
  return {
    activities,
    report: { sessions: activities.length, tracks, skipped, unreadable, source },
    user: await stravaUser(zip.files),
  }
}
