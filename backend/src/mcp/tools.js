/**
 * The read-only tools of the AsphaltBurner MCP server. Every tool works on the account behind the bearer token, or on
 * an athlete shared with that account (`athlete` argument). Nothing here writes data.
 */
import { z } from 'zod'
import { sharedAthleteByName } from '../db/app.js'
import {
  activitiesBetween,
  activityParts,
  countActivities,
  lapsByActivity,
  listActivities,
  listRecordRows,
  readProfile,
  sportTotals,
  streamOf,
} from '../db/user.js'
import { listExercises } from '../db/exercises.js'
import {
  hrSettingsOf,
  loadBuckets,
  plannerOf,
  planSummaryOf,
  publicHrOf,
  recordsOf,
  totalsOf,
  weeklyAverageOf,
} from './analytics.js'
import { swimFigures } from '../../shared/swim.js'
import { MCP_TZ, addDays, isDay, localDayOf, mondayOf, today, windowOf } from './time.js'

/** Errors the caller can read. Anything else is logged and answered with a generic message. */
export class ToolError extends Error {}

const SPORTS = ['run', 'swim', 'ride', 'strength', 'other']
const DAY_SHAPE = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a local day written YYYY-MM-DD')
  .describe('Local calendar day YYYY-MM-DD in the athlete time zone.')
const ATHLETE = z
  .string()
  .max(32)
  .optional()
  .describe('Optional. Username of an athlete who shared their training with this account. Omit it for your own data.')
const READ_ONLY = { readOnlyHint: true, openWorldHint: false, destructiveHint: false, idempotentHint: true }

const ok = (data) => ({ content: [{ type: 'text', text: JSON.stringify(data) }] })
const fail = (message) => ({ content: [{ type: 'text', text: message }], isError: true })

/** The account whose data the call reads: the token's own account, or a shared athlete. */
function athleteOf(actor, name) {
  if (!name) return actor
  const asked = String(name).trim().toLowerCase()
  if (actor.username && actor.username.toLowerCase() === asked) return actor
  const owner = sharedAthleteByName(actor.id, asked)
  if (!owner) throw new ToolError('No athlete shared with this account has that username.')
  return owner
}

/** Pace and SWOLF of each swim, filled from the laps when the summary did not store them. */
function withSwimFigures(userId, rows) {
  const missing = rows.filter((row) => row.sport === 'swim' && (row.metrics?.swim?.pace100 == null || row.metrics?.swim?.swolf == null)).map((row) => row.id)
  const laps = lapsByActivity(userId, missing)
  return rows.map((row) => {
    if (row.sport !== 'swim') return row
    const figures = swimFigures({ metrics: row.metrics, laps: laps.get(row.id) ?? null, distanceM: row.distanceM, movingSec: row.movingSec })
    return { ...row, ...figures, swimPace100: figures.pace100, swimSwolf: figures.swolf }
  })
}

function checkDays(from, to) {
  if (from !== undefined && !isDay(from)) throw new ToolError(`"${from}" is not a valid YYYY-MM-DD day.`)
  if (to !== undefined && !isDay(to)) throw new ToolError(`"${to}" is not a valid YYYY-MM-DD day.`)
  if (from && to && from > to) throw new ToolError('"from" must be on or before "to".')
}

/** Keeps only the fields an AI needs for a summary row. The local day is added next to the UTC timestamp. */
function summaryOut(row) {
  return {
    id: row.id,
    name: row.name,
    sport: row.sport,
    subSport: row.subSport,
    type: row.type,
    date: row.date,
    localDay: localDayOf(row.date),
    movingSec: row.movingSec,
    elapsedSec: row.elapsedSec,
    distanceM: row.distanceM,
    elevationM: row.elevationM,
    avgHr: row.avgHr,
    maxHr: row.maxHr,
    avgCadence: row.avgCadence,
    avgPower: row.avgPower,
    poolLengthM: row.poolLengthM,
    poolUnit: row.poolUnit,
    metrics: row.metrics,
    source: row.source,
    ...(row.sport === 'swim' ? { pace100: row.pace100 ?? null, swolf: row.swolf ?? null } : {}),
  }
}

/** Strength sets as stored, with the exercise note copied onto each set that has one. */
function setsOut(found) {
  const sets = Array.isArray(found.sets) ? found.sets : []
  const notes = found.summary?.metrics?.strength?.exerciseNotes
  if (!Array.isArray(notes) || notes.length === 0) return sets
  return sets.map((set) => {
    const match = notes.find((note) => (set.exerciseId && note.exerciseId === set.exerciseId) || (note.name && note.name === set.exercise))
    return match?.note ? { ...set, note: match.note } : set
  })
}

/** A stream sampled evenly, always keeping the first and the last point. */
function sampleStream(stream, maxPoints) {
  if (stream.length <= maxPoints) return { points: stream, totalPoints: stream.length, step: 1 }
  const step = Math.ceil(stream.length / maxPoints)
  const points = []
  for (let index = 0; index < stream.length; index += step) points.push(stream[index])
  const last = stream[stream.length - 1]
  if (points[points.length - 1] !== last) points.push(last)
  return { points, totalPoints: stream.length, step }
}

/** The window of a training-load request: explicit days, or one of the presets (weeks start on Monday). */
function loadWindow(range, from, to, now, firstDay) {
  if (from || to) {
    if (!from || !to) throw new ToolError('Give both "from" and "to", or use "range".')
    return { from, to }
  }
  const monday = mondayOf(now)
  switch (range) {
    case 'current':
      return { from: monday, to: addDays(monday, 6) }
    case '4w':
      return { from: addDays(monday, -21), to: now }
    case '12w':
      return { from: addDays(monday, -77), to: now }
    case '12m': {
      const [y, m] = now.split('-').map(Number)
      const start = new Date(Date.UTC(y, m - 1 - 11, 1)).toISOString().slice(0, 10)
      return { from: start, to: now }
    }
    case 'all':
      return { from: firstDay ?? now, to: now }
    default:
      return { from: addDays(monday, -49), to: now }
  }
}

/** Registers the seven read-only tools on `server` for `actor` (the account behind the token). */
export function registerTools(server, actor) {
  const run = (handler) => async (args) => {
    try {
      return ok(handler(args ?? {}))
    } catch (error) {
      if (error instanceof ToolError) return fail(error.message)
      console.error('[mcp] tool failed:', error instanceof Error ? error.stack || error.message : error)
      return fail('The tool failed on the server. Try again or narrow the request.')
    }
  }

  server.registerTool(
    'get_athlete_overview',
    {
      title: 'Athlete overview',
      description:
        'Call this first. Returns the athlete introduction: heart-rate settings (maxHr and restHr in bpm, method, zones as percents and the bpm where each zone starts), ' +
        'lifetime totals per sport and in all (sessions, distanceM, movingSec, elevationM, volumeKg for strength) with firstDate and lastDate per sport, ' +
        'average per week over the last 4 and 12 weeks (Monday to today, the current week included), all-time best run and swim times per distance, and the training plans. ' +
        'Units: metres, seconds, bpm, metres of elevation, kg. Dates are local days YYYY-MM-DD. The athlete name is never returned.',
      inputSchema: { athlete: ATHLETE },
      annotations: READ_ONLY,
    },
    run(({ athlete }) => {
      const owner = athleteOf(actor, athlete)
      const doc = readProfile(owner.id)
      const day = today()
      const totals = totalsOf(sportTotals(owner.id))
      const lastFour = windowOf(addDays(mondayOf(day), -21), day)
      const lastTwelve = windowOf(addDays(mondayOf(day), -77), day)
      return {
        today: day,
        timeZone: MCP_TZ,
        heartRate: publicHrOf(doc?.settings),
        lifetime: totals,
        recentWeeklyAverages: {
          last4Weeks: weeklyAverageOf(totalsOf(sportTotals(owner.id, lastFour)), 4),
          last12Weeks: weeklyAverageOf(totalsOf(sportTotals(owner.id, lastTwelve)), 12),
        },
        records: recordsOf(listRecordRows(owner.id)),
        plans: planSummaryOf(doc, day),
      }
    }),
  )

  server.registerTool(
    'list_activities',
    {
      title: 'List activities',
      description:
        'Activities whose local day is in [from, to], both days included, newest first. Optional sport filter. ' +
        'Returns one summary per activity with its id (use it with get_activity_detail) and total, so you can page with offset. ' +
        'Units: distanceM in metres, movingSec and elapsedSec in seconds, elevationM in metres, avgHr and maxHr in bpm, avgPower in watts, avgCadence per minute, poolLengthM in metres. ' +
        'A swim also has pace100 (seconds per 100 m) and swolf, the same figures as the session summary.',
      inputSchema: {
        athlete: ATHLETE,
        from: DAY_SHAPE,
        to: DAY_SHAPE,
        sport: z.enum(SPORTS).optional().describe('Only this sport. Omit for all sports.'),
        limit: z.number().int().min(1).max(200).optional().describe('Activities per page. Default 50, maximum 200.'),
        offset: z.number().int().min(0).optional().describe('Activities to skip, for the next page. Default 0.'),
      },
      annotations: READ_ONLY,
    },
    run(({ athlete, from, to, sport, limit = 50, offset = 0 }) => {
      checkDays(from, to)
      const owner = athleteOf(actor, athlete)
      const window = windowOf(from, to)
      const rows = withSwimFigures(owner.id, listActivities(owner.id, { fromIso: window.fromIso, toIso: window.toIso, sport, limit, offset }))
      return {
        timeZone: MCP_TZ,
        from,
        to,
        total: countActivities(owner.id, { fromIso: window.fromIso, toIso: window.toIso, sport }),
        offset,
        activities: rows.map(summaryOut),
      }
    }),
  )

  server.registerTool(
    'get_activity_detail',
    {
      title: 'Activity detail',
      description:
        'Detail of one or several activities, by id (from list_activities). Give "id" or "ids" (up to 20). ' +
        '"fields" picks the parts: summary, laps (device laps), splits (1 km for runs, 5 km for rides, with pace and heart rate), ' +
        'sets (strength sets with exercise, reps or durationSec, weightKg, rir when the athlete logged it, and the exercise note), stream (time series), track (GPS points). ' +
        'Default: summary, laps and sets. stream and track are large, so ask for them only when needed; the stream is sampled to maxStreamPoints. ' +
        'Units: seconds, metres, bpm, watts, kg, elevation in metres. A missing id is reported per activity.',
      inputSchema: {
        athlete: ATHLETE,
        id: z.string().max(64).optional().describe('One activity id.'),
        ids: z.array(z.string().max(64)).max(20).optional().describe('Up to 20 activity ids.'),
        fields: z.array(z.enum(['summary', 'laps', 'splits', 'sets', 'stream', 'track'])).optional().describe('Which parts to return.'),
        maxStreamPoints: z.number().int().min(10).max(3000).optional().describe('Stream points returned at most. Default 600.'),
      },
      annotations: READ_ONLY,
    },
    run(({ athlete, id, ids, fields, maxStreamPoints = 600 }) => {
      const wanted = [...new Set([...(id ? [id] : []), ...(ids ?? [])])]
      if (wanted.length === 0) throw new ToolError('Give "id" or "ids".')
      if (wanted.length > 20) throw new ToolError('At most 20 activity ids per call.')
      const parts = new Set(fields?.length ? fields : ['summary', 'laps', 'sets'])
      const owner = athleteOf(actor, athlete)
      return {
        activities: wanted.map((activityId) => {
          const found = activityParts(owner.id, activityId, { stream: parts.has('stream'), track: parts.has('track') })
          if (!found) return { id: activityId, error: 'not found' }
          const out = { id: activityId }
          if (parts.has('summary')) {
            const summary = found.summary
            out.summary = summary.sport === 'swim'
              ? summaryOut({ ...summary, ...swimFigures({ metrics: summary.metrics, laps: found.laps, distanceM: summary.distanceM, movingSec: summary.movingSec }) })
              : summaryOut(summary)
          }
          if (parts.has('laps')) out.laps = found.laps
          if (parts.has('splits')) out.splits = found.splits
          if (parts.has('sets')) out.sets = setsOut(found)
          if (parts.has('stream')) out.stream = sampleStream(found.stream ?? [], maxStreamPoints)
          if (parts.has('track')) out.track = found.track ?? []
          return out
        }),
      }
    }),
  )

  server.registerTool(
    'get_hr_profile',
    {
      title: 'Heart-rate profile',
      description:
        'Heart-rate settings of the athlete: maxHr and restHr in bpm, method ("karvonen" = heart-rate reserve, "max" = percent of max), ' +
        'zones as percents of the method, the bpm where each zone starts (zoneUpperBpm, bpm up to which each of Z1 to Z4 goes), and when they last changed. ' +
        'Use these numbers to read any heart rate or heart-rate time.',
      inputSchema: { athlete: ATHLETE },
      annotations: READ_ONLY,
    },
    run(({ athlete }) => {
      const owner = athleteOf(actor, athlete)
      return publicHrOf(readProfile(owner.id)?.settings)
    }),
  )

  server.registerTool(
    'get_planner',
    {
      title: 'Training plan',
      description:
        'Training plans and their planned sessions. Sessions are filtered by the Monday of their week, which must fall between from and to (local days, inclusive). ' +
        'Defaults: from is the Monday of this week and to is 27 days later. A session has no day, only a week. ' +
        'Each session has tag (ef, vma, long, threshold, climb), status (planned, done, cancelled), activityId when done, and its blocks (steps with kind, by "time" in seconds or "km" in metres, pace in seconds per km). ' +
        'A strength session has sport "strength", empty blocks, and strength: the exercises done (exerciseId, name, note, sets of reps or durationSec, weightKg, rir). ' +
        'weekTags maps plan id, then week Monday, to a session type. Plans never include who created them.',
      inputSchema: {
        athlete: ATHLETE,
        from: DAY_SHAPE.optional(),
        to: DAY_SHAPE.optional(),
        planId: z.string().max(64).optional().describe('Only this plan. Omit for all plans.'),
      },
      annotations: READ_ONLY,
    },
    run(({ athlete, from, to, planId }) => {
      checkDays(from, to)
      const owner = athleteOf(actor, athlete)
      const day = today()
      const start = from ?? mondayOf(day)
      const end = to ?? addDays(start, 27)
      checkDays(start, end)
      return { timeZone: MCP_TZ, from: start, to: end, ...plannerOf(readProfile(owner.id), { from: start, to: end, planId }) }
    }),
  )

  server.registerTool(
    'get_exercises',
    {
      title: 'Strength exercises',
      description:
        'The athlete\'s strength exercise library (at most 40). Each exercise has id, name, description, muscleGroup ' +
        '(chest, back, shoulders, biceps, triceps, quads, hamstrings, glutes, calves, core, full_body, other), ' +
        'mode ("reps" = repetitions and weight, "isometric" = time and weight) and legs ("bipodal" = two legs, "unipodal" = one leg). ' +
        'No dates: when an exercise was performed is on the strength activities and on planned sessions from get_planner. Read-only.',
      inputSchema: { athlete: ATHLETE },
      annotations: READ_ONLY,
    },
    run(({ athlete }) => {
      const owner = athleteOf(actor, athlete)
      return { exercises: listExercises(owner.id) }
    }),
  )

  server.registerTool(
    'get_training_load',
    {
      title: 'Training load',
      description:
        'Training load in buckets of local weeks (Monday to Sunday) or local months, over a period. ' +
        'Give from and to (local days, both included) or a range: current (this week), 4w, 8w (default), 12w (the weeks up to today), 12m (the last 12 months) or all. ' +
        'sports picks the sports to count (default every sport). Each bucket has sessions, distanceM, movingSec, elevationM, the change against the previous bucket in percent, ' +
        'and bySport figures (swim: avgPace100Sec, avgSwolf when every swim used the same pool length, otherwise byPool per poolLengthM; ride: tss, workKj; strength: sets, reps, volumeKg). ' +
        'includeZones adds zoneSeconds per bucket: time in each heart-rate zone (5 zones with zoneStyle "5", 3 intensities with "3"), computed from the stored heart-rate stream and needs maxHr. ' +
        'includeZones defaults to true for windows of 12 weeks or less. Units: metres, seconds, kg, bpm. Sessions with no data count zero.',
      inputSchema: {
        athlete: ATHLETE,
        range: z.enum(['current', '4w', '8w', '12w', '12m', 'all']).optional().describe('Preset window. Default 8w. Ignored when from and to are given.'),
        from: DAY_SHAPE.optional(),
        to: DAY_SHAPE.optional(),
        groupBy: z.enum(['week', 'month']).optional().describe('Bucket size. Default week.'),
        sports: z.array(z.enum(SPORTS)).min(1).max(5).optional().describe('Sports to count. Default: run, swim, ride, strength and other.'),
        zoneStyle: z.enum(['5', '3']).optional().describe('5 heart-rate zones, or 3 intensities (easy, medium, hard). Default 5.'),
        includeZones: z.boolean().optional().describe('Add time in heart-rate zones per bucket. Default true up to 12 weeks, false above.'),
      },
      annotations: READ_ONLY,
    },
    run(({ athlete, range, from, to, groupBy = 'week', sports, zoneStyle = '5', includeZones }) => {
      checkDays(from, to)
      const owner = athleteOf(actor, athlete)
      const day = today()
      const first = sportTotals(owner.id).reduce((min, row) => (row.firstDate && (!min || localDayOf(row.firstDate) < min) ? localDayOf(row.firstDate) : min), null)
      const window = loadWindow(range, from, to, day, first)
      checkDays(window.from, window.to)
      const countSports = sports?.length ? sports : [...SPORTS]
      const span = (Date.parse(window.to) - Date.parse(window.from)) / 86400000
      const zonesOn = includeZones ?? span <= 84
      const doc = readProfile(owner.id)
      const hr = hrSettingsOf(doc?.settings)
      const utc = windowOf(window.from, window.to)
      const rows = withSwimFigures(owner.id, activitiesBetween(owner.id, { fromIso: utc.fromIso, toIso: utc.toIso, sports: countSports }))
      const buckets = loadBuckets({
        rows,
        from: window.from,
        to: window.to,
        groupBy,
        sports: countSports,
        tz: MCP_TZ,
        hr,
        style: zoneStyle,
        includeZones: zonesOn && hr.maxHr !== null,
        streamOf: (activityId) => streamOf(owner.id, activityId),
      })
      const totals = buckets.reduce(
        (sum, bucket) => ({
          sessions: sum.sessions + bucket.sessions,
          distanceM: sum.distanceM + bucket.distanceM,
          movingSec: sum.movingSec + bucket.movingSec,
          elevationM: sum.elevationM + bucket.elevationM,
        }),
        { sessions: 0, distanceM: 0, movingSec: 0, elevationM: 0 },
      )
      return {
        timeZone: MCP_TZ,
        from: window.from,
        to: window.to,
        groupBy,
        sports: countSports,
        zoneStyle,
        includeZones: zonesOn && hr.maxHr !== null,
        totals,
        buckets,
      }
    }),
  )

  server.registerTool(
    'get_records',
    {
      title: 'Best times',
      description:
        'Best time for each record distance. Runs: 1 km, 5 km, 10 km, 15 km, half marathon, marathon, with paceSecPerKm, from the stored stream. ' +
        'Swims: 100 m, 200 m, 400 m, 800 m, 1 km and 1500 m, with paceSecPer100, from the pool lengths (a rest breaks the chain). ' +
        'Each record has sport, so a 1 km swim does not replace a 1 km run. The local day is in [from, to] (both included). ' +
        'Without from and to it covers all time. Each record gives timeSec, the activityId and the date. Units: seconds.',
      inputSchema: {
        athlete: ATHLETE,
        from: DAY_SHAPE.optional(),
        to: DAY_SHAPE.optional(),
      },
      annotations: READ_ONLY,
    },
    run(({ athlete, from, to }) => {
      checkDays(from, to)
      const owner = athleteOf(actor, athlete)
      const window = from && to ? windowOf(from, to) : null
      const rows = listRecordRows(owner.id, window ? { from: window.fromIso, to: window.toIso } : {})
      return { timeZone: MCP_TZ, from: from ?? null, to: to ?? null, records: recordsOf(rows) }
    }),
  )
}