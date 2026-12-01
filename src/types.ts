export type Sport = 'run' | 'swim' | 'ride' | 'other'

export type StreamPoint = {
  t: number
  d: number
  alt: number | null
  hr: number | null
  cad: number | null
  speed: number | null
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
