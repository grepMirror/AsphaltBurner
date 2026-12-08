export type Sport = 'run' | 'swim' | 'ride' | 'other'

export type StreamPoint = {
  t: number
  d: number
  alt: number | null
  hr: number | null
  cad: number | null
  speed: number | null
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
  /** Missing on rows saved before connectors existed; those count as zip. `garmin` comes from the live Garmin sync, `garmin-export` from a Garmin export zip; a live row replaces an export row with the same id. `coros` is the live COROS MCP sync. */
  source?: 'zip' | 'garmin' | 'garmin-export' | 'coros'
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
  /** Seconds per 100 m as Garmin reports it (FIT session or activity summary). Shown before the figure computed from the laps. */
  sessionPace100?: number | null
  /** Average SWOLF of a swim as the Garmin activity summary gives it. The FIT file has none. */
  sessionSwolf?: number | null
  /** Average strokes per length of a swim as the Garmin activity summary gives it (`avgStrokes`). The FIT file has none. */
  sessionStrokesPerLength?: number | null
}

export type GarminState = {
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

export type CorosState = {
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
