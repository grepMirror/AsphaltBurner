export type Sport = 'run' | 'swim' | 'ride' | 'strength' | 'other'

export type StreamPoint = {
  t: number
  d: number
  alt: number | null
  hr: number | null
  cad: number | null
  speed: number | null
  /** Watts, when the device records power. */
  power?: number | null
}

export type SwimStroke = 'freestyle' | 'backstroke' | 'breaststroke' | 'butterfly' | 'drill' | 'mixed' | 'im'

/** One active pool length from a FIT length message. */
export type SwimLength = {
  timerSec: number
  strokes: number | null
  stroke: SwimStroke | null
}

/** One lap of the watch file: a lap press or an auto lap, and for a pool swim an interval or the rest between two. */
export type Lap = {
  /** `rest` is a pool-swim pause: no distance, the clock keeps running. */
  kind: 'active' | 'rest'
  /** Seconds from the start of the activity. */
  startSec: number
  timerSec: number
  elapsedSec: number
  distanceM: number
  avgHr: number | null
  maxHr: number | null
  /** m/s */
  avgSpeed: number | null
  /** As the FIT file stores it: one foot per minute for a run, rpm for a ride, strokes per minute for a swim. */
  avgCadence: number | null
  ascentM: number | null
  stroke: SwimStroke | null
  /** Active pool lengths in the lap. */
  lengths: number | null
  /** Swim strokes in the lap. */
  strokes: number | null
  /** Per-length details of a pool swim lap, when the FIT file recorded length messages. */
  lengthItems?: SwimLength[]
  /** Watts, when the device records power. */
  avgPower?: number | null
  maxPower?: number | null
}

/** One exercise set of a strength session (FIT `set` message, or a set the user logged). */
export type StrengthSet = {
  index: number
  /** Exercise name, or the FIT exercise category when no name is given. */
  exercise: string
  category: string | null
  kind: 'active' | 'rest'
  reps: number | null
  weightKg: number | null
  durationSec: number
  startSec: number
  /** Reps in reserve, when the athlete logged the set in the app. Watch files leave it out. */
  rir?: number | null
  /** Library exercise this set came from, when the athlete logged it in the app. */
  exerciseId?: string | null
  /** Tempo or asymmetry note for this set, when the athlete logged it in the app. */
  note?: string | null
}

/** Sport figures that do not need a column. Stored in `activities.metrics_json`, `strength.sets` in `activity_detail.sets_json`. */
export type ActivityMetrics = {
  run?: { maxPower?: number | null; normalizedPower?: number | null }
  ride?: {
    maxPower?: number | null
    normalizedPower?: number | null
    workKj?: number | null
    intensityFactor?: number | null
    tss?: number | null
    indoor?: boolean | null
  }
  /** Pool swim figures as Garmin reports them, or computed from the laps when the file has none. */
  swim?: {
    /** Seconds per 100 m. */
    pace100?: number | null
    swolf?: number | null
    strokesPerLength?: number | null
  }
  strength?: {
    totalSets?: number | null
    totalReps?: number | null
    totalVolumeKg?: number | null
    sets?: StrengthSet[]
    /** Note written on an exercise the athlete logged, keyed by library id when known. */
    exerciseNotes?: { exerciseId?: string | null; name: string; note?: string; restSec?: number }[]
  }
}

export type Activity = {
  id: string
  name: string
  type: string
  sport: Sport
  date: string
  movingSec: number
  elapsedSec: number
  distanceM: number
  elevationM: number
  avgHr: number | null
  track: [number, number][]
  stream: StreamPoint[]
  /** Missing on rows saved before connectors existed; those count as zip. `garmin` comes from the live Garmin sync, `garmin-export` from a Garmin export zip; a live row replaces an export row with the same id. `coros` is the live COROS MCP sync. `manual` is a strength session logged in the app. */
  source?: 'zip' | 'garmin' | 'garmin-export' | 'coros' | 'manual'
  /** When this row last changed. The server sends it; a manual strength session sets it so the next sync can push it. */
  updatedAt?: string
  /** Laps of the FIT file. Missing on rows read before laps were kept; empty when the file has none. */
  laps?: Lap[]
  /** Pool length of a pool swim, in metres (FIT session `pool_length`). */
  poolLengthM?: number | null
  /** `yd` when the watch counted the pool in yards. `poolLengthM` stays in metres. */
  poolUnit?: 'm' | 'yd'
  /** FIT session sub sport, e.g. `lap_swimming`, `open_water`, `trail`, `treadmill`. */
  subSport?: string | null
  maxHr?: number | null
  /** Session average cadence, FIT units (see `Lap.avgCadence`). */
  avgCadence?: number | null
  /** Session average power in watts. */
  avgPower?: number | null
  /** Sport-specific figures (swim SWOLF and pace, ride power and TSS, strength totals and sets). */
  metrics?: ActivityMetrics
}

/** What the app knows about a login besides the login itself. */
type LoginStatus = {
  /** The service no longer accepts this login: the athlete must reconnect. */
  refused?: boolean
  /** A coach's view of an athlete: the server makes the calls, and the key and tokens here are empty. */
  viaServer?: boolean
}

export type GarminState = LoginStatus & {
  apiKey: string
  token: string | null
  tokenExpiresAt: number
  lastSync: string | null
  /** Top of the processed region (local YYYY-MM-DD). */
  newestDay: string | null
  /** Bottom of the processed region (local YYYY-MM-DD). */
  oldestDay: string | null
  historyComplete: boolean
}

export type CorosState = LoginStatus & {
  clientId: string
  accessToken: string
  refreshToken: string
  tokenExpiresAt: number
  /** Regional MCP host, e.g. https://mcpeu.coros.com */
  host: string
  lastSync: string | null
  newestDay: string | null
  oldestDay: string | null
  historyComplete: boolean
}

export type ImportReport = {
  sessions: number
  tracks: number
  skipped: number
  unreadable: number
  source: 'zip' | 'garmin' | 'sample'
}

/** Who an export belongs to, when the export says. It fills a profile that was never edited and is never kept in the archive. */
export type ImportedUser = { name: string | null; maxHr: number | null }

export type RangeId = '4w' | '12w' | '12m' | 'all' | 'custom'
export type MetricId = 'km' | 'h' | 'sessions' | 'elev'

export type DateWindow = {
  start: string
  end: string
}
