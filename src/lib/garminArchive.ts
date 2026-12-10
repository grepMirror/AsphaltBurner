import JSZip from 'jszip'
import { t } from './i18n'
import { GARMIN_TYPE, summaryFigures, summaryPoolLength, withFit } from './garmin'
import { parseFit, sportFromType, type ImportProgress } from './strava'
import type { Activity, ImportedUser, ImportReport } from '../types'

/** What the Garmin export (Account, Data Management, Export Your Data) holds, as far as the app reads it. */
const SUMMARIES = /summarizedActivities\.json$/i
const NESTED_ZIPS = /UploadedFiles[^/]*\.zip$/i
const USER_PROFILE = /user_profile\.json$/i
const HR_ZONES = /heartRateZones\.json$/i
/** Smaller FIT files are wellness or settings files: no activity fits in 2 KB. */
const MIN_FIT_BYTES = 2048
/** FIT and summary start times agree to the second; a little slack covers rounding. */
const MATCH_SECONDS = 2

type Row = {
  activityId?: number
  name?: string
  activityType?: string
  startTimeGmt?: number
  startTimeLocal?: number
  duration?: number
  movingDuration?: number
  elapsedDuration?: number
  distance?: number
  elevationGain?: number
  avgHr?: number
  maxHr?: number
  poolLength?: number
  unitOfPoolLength?: { unitKey?: string; factor?: number }
  /** Centimetres per millisecond: 10 times the metres per second. */
  avgSpeed?: number
  avgSwolf?: number
  /** Average strokes per length, drill lengths left out. */
  avgStrokes?: number
  avgPower?: number
  maxPower?: number
  normPower?: number
  totalSets?: number
  totalReps?: number
}

type Draft = { activity: Activity; gmtSec: number }

/** True when the zip is a Garmin export. */
export function isGarminZip(zip: JSZip): boolean {
  return Object.values(zip.files).some((entry) => !entry.dir && SUMMARIES.test(entry.name))
}

/**
 * One summary of the export as an activity. The export counts in centimetres and milliseconds, the live sync in
 * metres and seconds. `startTimeLocal` is the wall clock of the athlete stored as if it were UTC, so its UTC
 * fields are parsed as local time: the same date the live sync gives for the same activity.
 */
export function activityOf(row: Row): Draft | null {
  const gmt = row.startTimeGmt ?? row.startTimeLocal
  if (typeof row.activityId !== 'number' || typeof gmt !== 'number') return null
  const wall = new Date(row.startTimeLocal ?? gmt).toISOString().slice(0, 19)
  const ms = Date.parse(wall)
  if (Number.isNaN(ms)) return null
  const key = row.activityType ?? 'other'
  const type = GARMIN_TYPE[key] ?? key
  const moving = (row.movingDuration ?? row.duration ?? 0) / 1000
  const sport = sportFromType(type)
  return {
    gmtSec: Math.round(gmt / 1000),
    activity: {
      id: `garmin:${row.activityId}`,
      name: row.name || t('Session'),
      type,
      sport,
      date: new Date(ms).toISOString(),
      movingSec: moving,
      elapsedSec: (row.elapsedDuration ?? row.duration ?? 0) / 1000 || moving,
      distanceM: (row.distance ?? 0) / 100,
      elevationM: (row.elevationGain ?? 0) / 100,
      avgHr: row.avgHr && row.avgHr > 0 ? row.avgHr : null,
      maxHr: row.maxHr && row.maxHr > 0 ? row.maxHr : null,
      poolLengthM: summaryPoolLength(row.poolLength, row.unitOfPoolLength),
      ...summaryFigures(sport, {
        speedMps: row.avgSpeed === undefined ? undefined : row.avgSpeed * 10,
        swolf: row.avgSwolf,
        strokesPerLength: row.avgStrokes,
        avgPower: row.avgPower,
        maxPower: row.maxPower,
        normPower: row.normPower,
        totalSets: row.totalSets,
        totalReps: row.totalReps,
      }),
      track: [],
      stream: [],
      source: 'garmin-export',
    },
  }
}

async function readJson(entry: JSZip.JSZipObject): Promise<unknown> {
  try {
    return JSON.parse(await entry.async('string'))
  } catch {
    return null
  }
}

async function summariesOf(zip: JSZip): Promise<Draft[]> {
  const drafts = new Map<string, Draft>()
  for (const entry of Object.values(zip.files)) {
    if (entry.dir || !SUMMARIES.test(entry.name)) continue
    const raw = await readJson(entry)
    // The file is a one-item list holding `summarizedActivitiesExport`.
    const wrapper = Array.isArray(raw) ? (raw[0] as { summarizedActivitiesExport?: unknown } | undefined) : undefined
    const rows = wrapper?.summarizedActivitiesExport
    if (!Array.isArray(rows)) continue
    for (const row of rows as Row[]) {
      const draft = activityOf(row)
      if (draft) drafts.set(draft.activity.id, draft)
    }
  }
  return [...drafts.values()]
}

/** The name and the maximum heart rate the export holds, when it holds them. */
async function userOf(zip: JSZip): Promise<ImportedUser> {
  let name: string | null = null
  let maxHr: number | null = null
  for (const entry of Object.values(zip.files)) {
    if (entry.dir) continue
    if (USER_PROFILE.test(entry.name)) {
      const raw = (await readJson(entry)) as { firstName?: unknown } | null
      if (typeof raw?.firstName === 'string' && raw.firstName.trim()) name = raw.firstName.trim()
    } else if (HR_ZONES.test(entry.name)) {
      const zones = (await readJson(entry)) as { maxHeartRateUsed?: unknown; sport?: unknown }[] | null
      const values = Array.isArray(zones) ? zones.filter((zone) => zone.sport === 'DEFAULT' || zone.sport === undefined).map((zone) => zone.maxHeartRateUsed) : []
      const value = values.find((item): item is number => typeof item === 'number' && item > 0)
      if (value) maxHr = value
    }
  }
  return { name, maxHr }
}

/** Every FIT file big enough to be an activity: in the nested upload zips, or loose when the zips were opened. */
async function fitEntries(zip: JSZip): Promise<JSZip.JSZipObject[]> {
  const found: JSZip.JSZipObject[] = []
  const collect = (source: JSZip) => {
    for (const entry of Object.values(source.files)) if (!entry.dir && entry.name.toLowerCase().endsWith('.fit')) found.push(entry)
  }
  collect(zip)
  for (const entry of Object.values(zip.files)) {
    if (entry.dir || !NESTED_ZIPS.test(entry.name)) continue
    collect(await JSZip.loadAsync(await entry.async('arraybuffer')))
  }
  return found
}

/**
 * Reads a Garmin export zip. The summaries give the sessions; the FIT files add the map and the curves,
 * matched to a session by start time. Rows come back as `garmin-export`, so a live Garmin row with the same id replaces them.
 */
export async function readGarminZip(
  zip: JSZip,
  onProgress?: (progress: ImportProgress) => void,
): Promise<{ activities: Activity[]; report: ImportReport; user: ImportedUser }> {
  const drafts = await summariesOf(zip)
  if (drafts.length === 0) throw new Error(t('This Garmin export has no activities (summarizedActivities.json).'))
  const bySecond = new Map<number, Draft>()
  for (const draft of drafts) bySecond.set(draft.gmtSec, draft)

  const fits = await fitEntries(zip)
  let tracks = 0
  let skipped = 0
  let unreadable = 0
  for (let index = 0; index < fits.length; index += 1) {
    const bytes = await fits[index].async('arraybuffer')
    if (bytes.byteLength >= MIN_FIT_BYTES) {
      try {
        const parsed = await parseFit(bytes)
        if (parsed.startedAt !== null) {
          const second = Math.round(parsed.startedAt / 1000)
          let draft: Draft | undefined
          for (let slack = 0; slack <= MATCH_SECONDS && !draft; slack += 1) draft = bySecond.get(second + slack) ?? bySecond.get(second - slack)
          if (!draft) skipped += 1
          else if (draft.activity.stream.length === 0) {
            draft.activity = withFit(draft.activity, parsed)
            if (parsed.track.length >= 2) tracks += 1
          }
        }
      } catch {
        unreadable += 1
      }
    }
    if (index % 8 === 0) {
      onProgress?.({ done: index, total: fits.length, label: t('Reading Garmin files') })
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
  }
  onProgress?.({ done: fits.length, total: fits.length, label: t('Done') })

  const activities = drafts.map((draft) => draft.activity)
  return { activities, report: { sessions: activities.length, tracks, skipped, unreadable, source: 'garmin' }, user: await userOf(zip) }
}

const entry = (globalThis as { process?: { argv?: string[] } }).process?.argv?.[1]
if (entry?.endsWith('garminArchive.ts')) {
  // units: cm and ms become m and s, the local wall clock gives the date the live sync would give
  const run = activityOf({ activityId: 7, name: 'Morning', activityType: 'running', startTimeGmt: Date.UTC(2026, 10, 20, 7, 0, 0), startTimeLocal: Date.UTC(2026, 10, 20, 8, 0, 0), duration: 2757522, movingDuration: 2755000, distance: 817925, elevationGain: 6350, avgHr: 156 })
  if (!run) throw new Error('summary read')
  const a = run.activity
  if (a.id !== 'garmin:7' || a.sport !== 'run' || a.type !== 'Run' || a.source !== 'garmin-export') throw new Error('identity')
  if (Math.round(a.distanceM) !== 8179 || Math.round(a.elevationM) !== 64 || Math.round(a.movingSec) !== 2755 || a.avgHr !== 156) throw new Error('units')
  if (new Date(a.date).getHours() !== 8) throw new Error('local wall clock')
  if (run.gmtSec !== Math.round(Date.UTC(2026, 10, 20, 7) / 1000)) throw new Error('gmt key')
  if (activityOf({ name: 'no id' }) !== null) throw new Error('rows without id are skipped')
  console.log('SELFTEST garminArchive OK')
}
