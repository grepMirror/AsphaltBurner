import { normalizeActivities } from '../activityModel'
import { t } from '../i18n'
import { readStravaZip } from '../strava'
import type { Activity, ImportReport } from '../../types'

export type ArchiveSource = 'strava' | 'garmin' | 'coros' | 'mixed'

/**
 * The archive the app writes to Drive: the activities of this device and where they came from.
 * Nothing about the profile (name, heart rate, plans, sessions) is in it. That all lives in the profile file.
 */
export type AppArchive = {
  schema: 1
  updatedAt: string
  source: ArchiveSource
  activities: Activity[]
  report: ImportReport | null
}

/** What a window needs to say about an archive. Dates are ISO strings, null when the archive is empty. */
export type ArchiveInfo = { source: ArchiveSource; sessions: number; from: string | null; to: string | null }

/** The schema this build writes. */
const SCHEMA = 1
/** Schemas this build reads. Rows of any of them are brought to the current shape by `normalizeActivities`. */
const READABLE_SCHEMAS: number[] = [1, 2]

export const isGarminRow = (activity: Activity): boolean => activity.source === 'garmin' || activity.source === 'garmin-export'
export const isCorosRow = (activity: Activity): boolean => activity.source === 'coros'
/** Live watch rows (and Garmin export rows) are not zip days. */
export const isWatchRow = (activity: Activity): boolean => isGarminRow(activity) || isCorosRow(activity)
/** Rows the live Garmin / COROS sync wrote. */
export const isLiveRow = (activity: Activity): boolean => activity.source === 'garmin' || activity.source === 'coros'
/** A strength session logged in the app, not a watch file and not an imported zip. */
export const isManualRow = (activity: Activity): boolean => activity.source === 'manual'
/** Rows of the imported history (Strava zip, Garmin export). Manual strength logs and live watch rows are not the archive. */
export const isArchiveRow = (activity: Activity): boolean => !isLiveRow(activity) && !isManualRow(activity)

export function sourceOf(activities: Activity[]): ArchiveSource {
  if (activities.length === 0) return 'strava'
  const garmin = activities.filter(isGarminRow).length
  const coros = activities.filter(isCorosRow).length
  if (garmin === activities.length) return 'garmin'
  if (coros === activities.length) return 'coros'
  if (garmin === 0 && coros === 0) return 'strava'
  return 'mixed'
}

export function describeArchive(archive: AppArchive): ArchiveInfo {
  const dates = archive.activities.map((activity) => activity.date).sort()
  return { source: archive.source, sessions: archive.activities.length, from: dates[0] ?? null, to: dates[dates.length - 1] ?? null }
}

const round = (value: number, digits: number) => Math.round(value * 10 ** digits) / 10 ** digits

/** Fewer digits give a smaller file. A map or curve does not need more. */
function packed(activity: Activity): Activity {
  return {
    ...activity,
    track: activity.track.map(([lat, lon]) => [round(lat, 5), round(lon, 5)]),
    stream: activity.stream.map((point) => ({
      t: round(point.t, 1),
      d: round(point.d, 1),
      alt: point.alt === null ? null : round(point.alt, 1),
      hr: point.hr,
      cad: point.cad,
      speed: point.speed === null ? null : round(point.speed, 2),
      // Watts only when the device recorded them: most activities have none, and the file stays small.
      ...(point.power === undefined || point.power === null ? {} : { power: round(point.power, 0) }),
    })),
  }
}

async function gzip(text: string): Promise<Blob> {
  return new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).blob()
}

async function gunzip(blob: Blob): Promise<string> {
  return new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).text()
}

/** The file to upload: the activities as JSON, gzipped. */
export async function encodeArchive(bundle: { activities: Activity[]; report: ImportReport | null }, now: string = new Date().toISOString()): Promise<Blob> {
  const archive: AppArchive = { schema: SCHEMA, updatedAt: now, source: sourceOf(bundle.activities), activities: bundle.activities.map(packed), report: bundle.report }
  return gzip(JSON.stringify(archive))
}

function cleanActivities(raw: unknown): Activity[] {
  if (!Array.isArray(raw)) return []
  return raw.flatMap((row): Activity[] => {
    if (!row || typeof row !== 'object') return []
    const activity = row as Activity
    if (typeof activity.id !== 'string' || typeof activity.date !== 'string' || Number.isNaN(Date.parse(activity.date))) return []
    return [{ ...activity, track: Array.isArray(activity.track) ? activity.track : [], stream: Array.isArray(activity.stream) ? activity.stream : [] }]
  })
}

/**
 * Reads an archive from Drive. The first bytes tell the format: gzip is the app archive,
 * `PK` is the Strava export zip that earlier versions saved, still read through the zip import.
 */
export async function readArchive(blob: Blob): Promise<AppArchive> {
  const head = new Uint8Array(await blob.slice(0, 2).arrayBuffer())
  if (head[0] === 0x50 && head[1] === 0x4b) {
    const legacy = await readStravaZip(blob)
    return { schema: SCHEMA, updatedAt: '', source: 'strava', activities: legacy.activities, report: legacy.report }
  }
  if (head[0] !== 0x1f || head[1] !== 0x8b) throw new Error(t('This file is not an AsphaltBurner archive.'))
  let raw: Record<string, unknown>
  try {
    raw = JSON.parse(await gunzip(blob)) as Record<string, unknown>
  } catch {
    throw new Error(t('This file is not an AsphaltBurner archive.'))
  }
  if (!READABLE_SCHEMAS.includes(raw.schema as number)) throw new Error(t('This archive comes from a newer version of the app.'))
  const activities = normalizeActivities(cleanActivities(raw.activities))
  return {
    schema: SCHEMA,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : '',
    source: sourceOf(activities),
    activities,
    report: raw.report && typeof raw.report === 'object' ? (raw.report as ImportReport) : null,
  }
}

/** Rows without a real Strava id fall back to date and name, the way the zip merge always did. */
const keyOf = (activity: Activity): string => (activity.id.startsWith('row-') ? `${activity.date}|${activity.name}` : activity.id)

/**
 * One row per activity. The row already here stays, except that a live Garmin row replaces
 * a Garmin export row with the same id. The reverse never happens. Coros ids never collide with Garmin.
 */
export function mergeActivities(local: Activity[], incoming: Activity[]): Activity[] {
  const best = new Map<string, Activity>()
  for (const item of [...local, ...incoming]) {
    const key = keyOf(item)
    const old = best.get(key)
    // Keep existing row, except: live Garmin replaces garmin-export, and a richer COROS row replaces an incomplete COROS row.
    const replaceCoros =
      old?.source === 'coros' &&
      item.source === 'coros' &&
      ((item.stream?.length ?? 0) > (old.stream?.length ?? 0) ||
        ((item.track?.length ?? 0) > (old.track?.length ?? 0)) ||
        (item.elevationM > 0 && old.elevationM === 0))
    if (!old || (old.source === 'garmin-export' && item.source === 'garmin') || replaceCoros) best.set(key, item)
  }
  return [...best.values()]
}

const entry = (globalThis as { process?: { argv?: string[] } }).process?.argv?.[1]
if (entry?.endsWith('appArchive.ts')) {
  const row = (id: string, source?: Activity['source']): Activity => ({
    id,
    name: 'Run',
    type: 'Run',
    sport: 'run',
    date: '2026-11-20T08:00:00.000Z',
    movingSec: 60,
    elapsedSec: 60,
    distanceM: 1000,
    elevationM: 5,
    avgHr: 150,
    track: [[48.123456789, 2.987654321]],
    stream: [{ t: 1.26, d: 10.04, alt: 100.06, hr: 150, cad: null, speed: 3.456 }],
    source,
  })
  void (async () => {
    // round trip: same rows, fewer digits, source worked out, no profile data
    const blob = await encodeArchive({ activities: [row('garmin:1', 'garmin'), row('9')], report: null }, '2026-11-30T10:00:00.000Z')
    const back = await readArchive(blob)
    if (back.activities.length !== 2 || back.source !== 'mixed') throw new Error('round trip')
    if (back.activities[0].track[0][0] !== 48.12346 || back.activities[0].stream[0].speed !== 3.46) throw new Error('rounding')
    if (Object.keys(back).sort().join() !== 'activities,report,schema,source,updatedAt') throw new Error('archive holds only activities')
    if (describeArchive(back).sessions !== 2) throw new Error('describe')
    // junk is rejected
    const junk = await readArchive(new Blob(['nope'])).then(() => true, () => false)
    if (junk) throw new Error('junk rejected')
    // a live Garmin row beats an export row, never the reverse
    const live = mergeActivities([row('garmin:1', 'garmin-export')], [row('garmin:1', 'garmin')])
    if (live.length !== 1 || live[0].source !== 'garmin') throw new Error('live row wins')
    const kept = mergeActivities([row('garmin:1', 'garmin')], [row('garmin:1', 'garmin-export')])
    if (kept[0].source !== 'garmin') throw new Error('export row never wins')
    console.log('SELFTEST appArchive OK')
  })()
}
