/**
 * Numbers for the MCP tools, computed from stored data. Pure functions over rows the db layer already read, so they
 * can be tested without a database. Zone and best-time rules come from `backend/shared`, never copied here.
 */
import { SWIM_RECORD_LABELS } from '../../shared/swim.js'
import { DEFAULT_REST_HR, DEFAULT_ZONES, reserveRest, zoneFractions } from '../../shared/zones.js'
import { localDayOf, mondayOf, addDays } from './time.js'

/** Labels for the record distances the app keeps, in metres. */
export const RECORD_LABELS = {
  1000: '1 km',
  5000: '5 km',
  10000: '10 km',
  15000: '15 km',
  21097.5: 'half marathon',
  42195: 'marathon',
}

const SPORTS = ['run', 'swim', 'ride', 'strength', 'other']

/** Heart-rate settings as the tools return them. No name, no account data. */
export function hrSettingsOf(settings = {}) {
  const maxHr = Number.isFinite(Number(settings.maxHr)) ? Number(settings.maxHr) : null
  const restHr = Number.isFinite(Number(settings.restHr)) ? Number(settings.restHr) : DEFAULT_REST_HR
  const method = settings.method === 'max' ? 'max' : 'karvonen'
  const zones = Array.isArray(settings.zones) && settings.zones.length === 4 ? settings.zones.map(Number) : [...DEFAULT_ZONES]
  const basis = { restHr, method }
  // The bpm at which each zone starts, from the percent edges. Z1 starts at 0 bpm.
  const bpmAt = (percent) => {
    if (maxHr === null) return null
    if (method === 'max') return Math.round((maxHr * percent) / 100)
    const rest = reserveRest(maxHr, restHr)
    return Math.round(rest + ((maxHr - rest) * percent) / 100)
  }
  return {
    maxHr,
    restHr,
    method,
    zones,
    /** Upper bpm limit of Z1 to Z4 (Z5 has no upper limit). Null without a max heart rate. */
    zoneUpperBpm: zones.map(bpmAt),
    settingsAt: settings.settingsAt || null,
    basis,
  }
}

/** The heart-rate settings as the tools return them: `hrSettingsOf` without its internal calculation basis. */
export function publicHrOf(settings) {
  const { basis: _basis, ...rest } = hrSettingsOf(settings)
  return rest
}

/** Sums that add across a bucket, plus the swim figures that must not be summed across pool lengths. */
function sportFiguresOf(row) {
  const metrics = row.metrics ?? {}
  const base = { sessions: 1, distanceM: row.distanceM, movingSec: row.movingSec, elevationM: row.elevationM }
  if (row.sport === 'swim') {
    return {
      summed: base,
      swim: {
        pace100: row.swimPace100 ?? metrics.swim?.pace100 ?? null,
        swolf: row.swimSwolf ?? metrics.swim?.swolf ?? null,
        poolLengthM: row.poolLengthM ?? null,
      },
    }
  }
  if (row.sport === 'ride') return { summed: { ...base, tss: metrics.ride?.tss ?? null, workKj: metrics.ride?.workKj ?? null } }
  if (row.sport === 'strength') {
    return {
      summed: {
        ...base,
        sets: metrics.strength?.totalSets ?? 0,
        reps: metrics.strength?.totalReps ?? 0,
        volumeKg: metrics.strength?.totalVolumeKg ?? 0,
      },
    }
  }
  return { summed: base }
}

/** One swim, filed under its pool length. SWOLF of a 25 m pool is not averaged with a 50 m pool. */
function noteSwim(sport, swim) {
  const key = swim.poolLengthM == null ? '' : String(swim.poolLengthM)
  const pools = (sport.pools ??= new Map())
  const pool = pools.get(key) ?? { poolLengthM: swim.poolLengthM, sessions: 0, swolfSum: 0, swolfCount: 0 }
  pool.sessions += 1
  if (typeof swim.swolf === 'number') {
    pool.swolfSum += swim.swolf
    pool.swolfCount += 1
  }
  pools.set(key, pool)
  if (typeof swim.pace100 === 'number') {
    sport.pace100Sum = (sport.pace100Sum ?? 0) + swim.pace100
    sport.pace100Count = (sport.pace100Count ?? 0) + 1
  }
}

function addInto(target, figures) {
  for (const [key, value] of Object.entries(figures)) {
    if (value === null || value === undefined || typeof value !== 'number') continue
    target[key] = (target[key] ?? 0) + value
  }
  return target
}

/** Average of a `sum` / `count` pair over the sessions where the figure exists. */
function averageOf(sum, count) {
  return sum !== undefined && count > 0 ? Math.round((sum / count) * 10) / 10 : null
}

/** Percent change of `current` against `previous`. Null when there is nothing to compare with. */
function changePct(current, previous) {
  if (!previous || previous <= 0 || current === undefined) return null
  return Math.round(((current - previous) / previous) * 1000) / 10
}

/**
 * Training load in buckets of local weeks (Monday start) or local months, over the local days `from`..`to` inclusive.
 * Empty buckets are kept, so a quiet week shows as zeros. `streamOf(id)` gives an activity's stream, read only when
 * `includeZones` is set.
 */
export function loadBuckets({ rows, from, to, groupBy = 'week', sports, tz, hr, style = '5', includeZones = false, streamOf }) {
  const keyOf = (day) => (groupBy === 'month' ? day.slice(0, 7) : mondayOf(day))
  const buckets = new Map()
  if (groupBy === 'month') {
    for (let day = `${from.slice(0, 7)}-01`; day <= to; day = nextMonth(day)) {
      buckets.set(day.slice(0, 7), newBucket(day.slice(0, 7)))
    }
  } else {
    for (let day = mondayOf(from); day <= to; day = addDays(day, 7)) buckets.set(day, newBucket(day))
  }

  for (const row of rows) {
    if (!sports.includes(row.sport)) continue
    const day = localDayOf(row.date, tz)
    if (day < from || day > to) continue
    const key = keyOf(day)
    if (!buckets.has(key)) buckets.set(key, newBucket(key))
    const bucket = buckets.get(key)
    const figures = sportFiguresOf(row)
    addInto(bucket.totals, figures.summed)
    const sport = (bucket.bySport[row.sport] ??= { totals: {}, sessions: 0 })
    sport.sessions += 1
    addInto(sport.totals, figures.summed)
    if (figures.swim) noteSwim(sport, figures.swim)
    if (includeZones && hr.maxHr && typeof streamOf === 'function') {
      const fractions = zoneFractions({ stream: streamOf(row.id), avgHr: row.avgHr }, hr.maxHr, style, hr.zones, hr.basis)
      if (fractions) {
        bucket.zoneSeconds ??= fractions.map(() => 0)
        fractions.forEach((share, index) => {
          bucket.zoneSeconds[index] += share * row.movingSec
        })
      }
    }
  }

  const ordered = [...buckets.values()].sort((a, b) => (a.key < b.key ? -1 : 1))
  let previous = null
  const out = ordered.map((bucket) => {
    const totals = bucket.totals
    const bySport = Object.fromEntries(Object.entries(bucket.bySport).map(([name, sport]) => [name, finishSport(sport)]))
    const weekEnd = groupBy === 'week' ? addDays(bucket.key, 6) : null
    const item = {
      key: bucket.key,
      ...(groupBy === 'week' ? { weekStart: bucket.key, weekEnd: weekEnd > to ? to : weekEnd } : {}),
      sessions: totals.sessions ?? 0,
      distanceM: round(totals.distanceM ?? 0),
      movingSec: round(totals.movingSec ?? 0),
      elevationM: round(totals.elevationM ?? 0),
      changeVsPreviousPct: {
        distance: changePct(totals.distanceM, previous?.distanceM),
        time: changePct(totals.movingSec, previous?.movingSec),
      },
      bySport,
    }
    if (bucket.zoneSeconds) item.zoneSeconds = bucket.zoneSeconds.map(round)
    previous = totals
    return item
  })
  return out
}

function nextMonth(day) {
  const [y, m] = day.split('-').map(Number)
  const next = new Date(Date.UTC(y, m, 1))
  return next.toISOString().slice(0, 10)
}

function newBucket(key) {
  return { key, totals: {}, bySport: {} }
}

function finishSport(sport) {
  const out = { sessions: sport.sessions, distanceM: round(sport.totals.distanceM ?? 0), movingSec: round(sport.totals.movingSec ?? 0), elevationM: round(sport.totals.elevationM ?? 0) }
  if (sport.pools) {
    const byPool = [...sport.pools.values()]
      .sort((a, b) => (a.poolLengthM ?? Infinity) - (b.poolLengthM ?? Infinity))
      .map((pool) => ({ poolLengthM: pool.poolLengthM, sessions: pool.sessions, avgSwolf: averageOf(pool.swolfSum, pool.swolfCount) }))
    out.byPool = byPool
    if (byPool.length === 1 && byPool[0].avgSwolf != null) out.avgSwolf = byPool[0].avgSwolf
  }
  if (sport.pace100Count) out.avgPace100Sec = averageOf(sport.pace100Sum, sport.pace100Count)
  if (sport.totals.tss !== undefined) out.tss = round(sport.totals.tss)
  if (sport.totals.workKj !== undefined) out.workKj = round(sport.totals.workKj)
  if (sport.totals.volumeKg !== undefined || sport.totals.sets !== undefined) {
    out.sets = sport.totals.sets ?? 0
    out.reps = sport.totals.reps ?? 0
    out.volumeKg = round(sport.totals.volumeKg ?? 0)
  }
  return out
}

function round(value) {
  return Math.round((Number(value) || 0) * 10) / 10
}

/**
 * Lifetime or window totals per sport, from `sportTotals` rows, plus the combined line.
 * `firstDate` / `lastDate` tell since when the athlete does each sport.
 */
export function totalsOf(rows) {
  const bySport = {}
  const all = { sessions: 0, distanceM: 0, movingSec: 0, elevationM: 0, volumeKg: 0 }
  for (const row of rows) {
    bySport[row.sport] = {
      sessions: row.sessions,
      distanceM: round(row.distanceM),
      movingSec: round(row.movingSec),
      elevationM: round(row.elevationM),
      firstDate: row.firstDate,
      lastDate: row.lastDate,
      ...(row.sport === 'strength' ? { volumeKg: round(row.volumeKg) } : {}),
    }
    all.sessions += row.sessions
    all.distanceM += row.distanceM
    all.movingSec += row.movingSec
    all.elevationM += row.elevationM
    all.volumeKg += row.volumeKg ?? 0
  }
  for (const sport of SPORTS) if (!bySport[sport]) bySport[sport] = { sessions: 0, distanceM: 0, movingSec: 0, elevationM: 0, firstDate: null, lastDate: null }
  return { bySport, all: { sessions: all.sessions, distanceM: round(all.distanceM), movingSec: round(all.movingSec), elevationM: round(all.elevationM), volumeKg: round(all.volumeKg) } }
}

/** Average per week of a count of weeks, from the same window's totals. */
export function weeklyAverageOf(totals, weeks) {
  const per = (value) => round(value / weeks)
  const bySport = Object.fromEntries(
    Object.entries(totals.bySport).map(([name, sport]) => [
      name,
      { sessions: round(sport.sessions / weeks), distanceM: per(sport.distanceM), movingSec: per(sport.movingSec), elevationM: per(sport.elevationM) },
    ]),
  )
  return { weeks, all: { sessions: round(totals.all.sessions / weeks), distanceM: per(totals.all.distanceM), movingSec: per(totals.all.movingSec), elevationM: per(totals.all.elevationM) }, bySport }
}

/** Best time per sport and distance. A 1 km run and a 1 km swim stay separate. Runs first, then swims, shortest first. */
export function recordsOf(rows) {
  const best = new Map()
  for (const row of rows) {
    const sport = row.sport === 'swim' ? 'swim' : 'run'
    const key = `${sport}:${row.distanceM}`
    const current = best.get(key)
    if (!current || row.timeSec < current.timeSec) best.set(key, { ...row, sport })
  }
  const order = { run: 0, swim: 1 }
  return [...best.values()]
    .sort((a, b) => order[a.sport] - order[b.sport] || a.distanceM - b.distanceM)
    .map((row) => {
      const out = {
        sport: row.sport,
        distance: row.sport === 'swim' ? (SWIM_RECORD_LABELS[row.distanceM] ?? `${row.distanceM} m`) : (RECORD_LABELS[row.distanceM] ?? `${row.distanceM} m`),
        distanceM: row.distanceM,
        timeSec: round(row.timeSec),
        activityId: row.activityId,
        date: row.date,
      }
      if (row.sport === 'swim') out.paceSecPer100 = round(row.timeSec / (row.distanceM / 100))
      else out.paceSecPerKm = round(row.timeSec / (row.distanceM / 1000))
      return out
    })
}

/** Planner summary for the overview: plans without who made them, and how many planned sessions are still ahead. */
export function planSummaryOf(doc, today) {
  const plans = (doc?.plans ?? []).map((plan) => ({ id: plan.id, name: plan.name, goal: plan.goal, objective: plan.objective, raceDate: plan.raceDate }))
  const monday = mondayOf(today)
  const upcoming = (doc?.sessions ?? []).filter((session) => session.status === 'planned' && session.week >= monday).length
  return { plans, upcomingPlannedSessions: upcoming }
}

/** Planner filtered to the local days `from`..`to` (by the Monday of each session's week), and one plan when asked. */
export function plannerOf(doc, { from, to, planId }) {
  const first = mondayOf(from)
  const plans = (doc?.plans ?? []).filter((plan) => !planId || plan.id === planId).map((plan) => ({
    id: plan.id,
    name: plan.name,
    goal: plan.goal,
    objective: plan.objective,
    raceDate: plan.raceDate,
  }))
  const planIds = new Set(plans.map((plan) => plan.id))
  const sessions = (doc?.sessions ?? [])
    .filter((session) => planIds.has(session.planId) && session.week >= first && session.week <= to)
    .sort((a, b) => (a.week < b.week ? -1 : a.week > b.week ? 1 : 0))
    .map((session) => {
      const out = {
        id: session.id,
        planId: session.planId,
        week: session.week,
        sport: session.sport,
        tag: session.tag,
        status: session.status,
        activityId: session.activityId ?? null,
        blocks: session.blocks ?? [],
        createdBy: session.createdBy === 'ai' ? 'ai' : 'user',
      }
      if (session.sport === 'strength') out.strength = Array.isArray(session.strength) ? session.strength : []
      return out
    })
  const tags = {}
  for (const plan of plans) {
    const weeks = doc?.blocks?.tags?.[plan.id] ?? {}
    const inRange = Object.fromEntries(Object.entries(weeks).filter(([week]) => week >= first && week <= to))
    if (Object.keys(inRange).length) tags[plan.id] = inRange
  }
  const customKinds = (doc?.blocks?.custom ?? []).map((kind) => ({ id: kind.id, label: kind.label }))
  return { plans, sessions, weekTags: tags, customKinds }
}
