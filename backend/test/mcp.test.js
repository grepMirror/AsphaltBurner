import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

// paths.js reads DATA_DIR when it is first imported, so the temp folder is set before the imports below.
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'asphalt-mcp-'))
process.env.DATA_DIR = dataDir
process.env.MCP_TZ = 'Europe/Paris'

let app
let user
let mcp
let server
let baseUrl
let athleteId
let coachId
let athleteToken
let coachToken
let revokedToken

/** Stream of a steady 5 km run: one point every 100 m, 36 s apart (1800 s), heart rate 140. */
function runStream() {
  return Array.from({ length: 51 }, (_, index) => ({ t: index * 36, d: index * 100, alt: 100, hr: 140, cad: null, speed: 2.8 }))
}

async function rpc(token, body, headers = {}) {
  const response = await fetch(`${baseUrl}/mcp`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })
  const text = await response.text()
  return { status: response.status, headers: response.headers, body: text ? JSON.parse(text) : null }
}

let nextId = 1
async function callTool(token, name, args = {}, headers = {}) {
  const res = await rpc(token, { jsonrpc: '2.0', id: nextId++, method: 'tools/call', params: { name, arguments: args } }, headers)
  return { status: res.status, result: res.body?.result, error: res.body?.error }
}

/** The JSON a tool returned. Fails the test when the tool reported an error. */
function dataOf(result) {
  expect(result.isError, result.content?.[0]?.text).toBeFalsy()
  return JSON.parse(result.content[0].text)
}

beforeAll(async () => {
  app = await import('../src/db/app.js')
  const userDb = await import('../src/db/user.js')
  user = userDb
  mcp = await import('../src/mcp/handler.js')
  const paths = await import('../src/paths.js')
  paths.ensureRoot()
  app.openAppDb()

  app.createInvite('invite-athlete')
  app.createInvite('invite-coach')
  const athlete = app.registerUser({ invite: 'invite-athlete', username: 'athlete', password: 'athlete-pass-1' })
  const coach = app.registerUser({ invite: 'invite-coach', username: 'coach', password: 'coach-pass-1' })
  athleteId = athlete.id
  coachId = coach.id

  userDb.upsertActivities(athleteId, [
    {
      id: 'run-a',
      name: 'Run A',
      type: 'Run',
      sport: 'run',
      date: '2026-12-07T07:00:00.000Z',
      movingSec: 1800,
      elapsedSec: 1800,
      distanceM: 5000,
      elevationM: 20,
      avgHr: 140,
      track: [],
      stream: runStream(),
      updatedAt: '2026-12-07T08:00:00.000Z',
    },
    {
      id: 'run-b',
      name: 'Run B',
      type: 'Run',
      sport: 'run',
      date: '2026-11-30T07:00:00.000Z',
      movingSec: 1800,
      elapsedSec: 1800,
      distanceM: 5000,
      elevationM: 10,
      avgHr: 140,
      track: [],
      stream: runStream(),
      updatedAt: '2026-11-30T08:00:00.000Z',
    },
    {
      id: 'ride-a',
      name: 'Ride',
      type: 'Ride',
      sport: 'ride',
      date: '2026-12-08T09:00:00.000Z',
      movingSec: 3600,
      elapsedSec: 3700,
      distanceM: 20000,
      elevationM: 150,
      avgHr: null,
      track: [],
      stream: [],
      updatedAt: '2026-12-08T10:00:00.000Z',
      metrics: { ride: { tss: 55, workKj: 700 } },
    },
    {
      id: 'swim-a',
      name: 'Pool',
      type: 'Swim',
      sport: 'swim',
      date: '2026-12-05T06:00:00.000Z',
      movingSec: 1500,
      elapsedSec: 1500,
      distanceM: 1000,
      elevationM: 0,
      avgHr: null,
      track: [],
      stream: [],
      updatedAt: '2026-12-05T07:00:00.000Z',
      metrics: { swim: { swolf: 40, pace100: 110 } },
    },
    {
      id: 'gym-a',
      name: 'Gym',
      type: 'StrengthTraining',
      sport: 'strength',
      date: '2026-12-06T17:00:00.000Z',
      movingSec: 2400,
      elapsedSec: 2700,
      distanceM: 0,
      elevationM: 0,
      avgHr: null,
      track: [],
      stream: [],
      updatedAt: '2026-12-06T18:00:00.000Z',
      metrics: { strength: { totalSets: 3, totalReps: 30, totalVolumeKg: 1500, sets: [{ index: 0, exercise: 'Squat', category: 'squat', kind: 'active', reps: 10, weightKg: 50, durationSec: 40, startSec: 0 }] } },
    },
  ])

  userDb.writeProfile(athleteId, {
    schema: 1,
    settings: { name: 'Secret Name', maxHr: 190, restHr: 50, method: 'karvonen', zones: [60, 70, 80, 90], settingsAt: '2026-01-01T00:00:00.000Z' },
    plans: [{ id: 'p1', name: 'Base', goal: '1h38', objective: 'Build', raceDate: '2027-04-18', createdBy: 'Coach Name', updatedAt: '2026-12-01T00:00:00.000Z' }],
    sessions: [{ id: 's1', planId: 'p1', week: '2026-12-07', sport: 'run', tag: 'vma', blocks: [{ repeat: 4, steps: [{ kind: 'active', by: 'time', value: 240, pace: 240 }] }], status: 'planned', activityId: null, updatedAt: '2026-12-01T00:00:00.000Z' }],
    blocks: { custom: [], tags: { p1: { '2026-12-07': 'vma' } } },
    tombstones: { plans: {}, sessions: {} },
  })

  athleteToken = app.createMcpToken(athleteId, { label: 'Mistral' }).token
  coachToken = app.createMcpToken(coachId, { label: 'Claude' }).token
  revokedToken = app.createMcpToken(athleteId, { label: 'Old phone', days: 30 }).token

  app.addShare(athleteId, 'coach')

  server = http.createServer((req, res) => {
    if (new URL(req.url, 'http://x').pathname === '/mcp') mcp.handleMcpHttp(req, res)
    else res.end('no')
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  baseUrl = `http://127.0.0.1:${server.address().port}`
})

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve))
  user.closeUserDbs()
  app.closeAppDb()
  fs.rmSync(dataDir, { recursive: true, force: true })
})

describe('bearer auth and hardening', () => {
  it('answers 401 with a Bearer challenge without a token', async () => {
    const res = await rpc(null, { jsonrpc: '2.0', id: 1, method: 'tools/list' }, { 'x-forwarded-for': '198.51.100.1' })
    expect(res.status).toBe(401)
    expect(res.headers.get('www-authenticate')).toContain('Bearer')
  })

  it('refuses a session token, a made-up token and an expired token', async () => {
    const session = app.loginUser({ username: 'athlete', password: 'athlete-pass-1' }).token
    expect((await rpc(session, { jsonrpc: '2.0', id: 1, method: 'tools/list' }, { 'x-forwarded-for': '198.51.100.2' })).status).toBe(401)
    expect((await rpc('ab_mcp_nope', { jsonrpc: '2.0', id: 1, method: 'tools/list' }, { 'x-forwarded-for': '198.51.100.2' })).status).toBe(401)
    const id = app.listMcpTokens(athleteId).find((item) => item.label === 'Old phone').id
    app.openAppDb().prepare('UPDATE mcp_tokens SET expires_at = ? WHERE id = ?').run('2000-01-01T00:00:00.000Z', id)
    expect((await rpc(revokedToken, { jsonrpc: '2.0', id: 1, method: 'tools/list' }, { 'x-forwarded-for': '198.51.100.2' })).status).toBe(401)
  })

  it('refuses GET and other methods', async () => {
    const res = await fetch(`${baseUrl}/mcp`, { method: 'GET', headers: { authorization: `Bearer ${athleteToken}` } })
    expect(res.status).toBe(405)
  })

  it('caps the body size', async () => {
    const big = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: { pad: 'x'.repeat(70 * 1024) } })
    const res = await rpc(athleteToken, big)
    expect(res.status).toBe(413)
  })

  it('refuses an IP after too many failed tokens', async () => {
    const headers = { 'x-forwarded-for': '203.0.113.77' }
    for (let index = 0; index < 30; index += 1) {
      expect((await rpc('ab_mcp_wrong', { jsonrpc: '2.0', id: 1, method: 'tools/list' }, headers)).status).toBe(401)
    }
    expect((await rpc(athleteToken, { jsonrpc: '2.0', id: 1, method: 'tools/list' }, headers)).status).toBe(429)
  })
})

describe('protocol', () => {
  it('initializes with server instructions and lists the tools', async () => {
    const init = await rpc(athleteToken, {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } },
    })
    expect(init.status).toBe(200)
    expect(init.body.result.serverInfo.name).toBe('asphaltburner')
    expect(init.body.result.instructions).toContain('get_athlete_overview')
    expect(init.body.result.instructions).toContain('whose username is "ai"')

    const list = await rpc(athleteToken, { jsonrpc: '2.0', id: 2, method: 'tools/list' })
    const names = list.body.result.tools.map((tool) => tool.name).sort()
    expect(names).toEqual([
      'create_exercise',
      'delete_exercise',
      'delete_session',
      'get_activity_detail',
      'get_athlete_overview',
      'get_exercise_history',
      'get_exercises',
      'get_hr_profile',
      'get_planner',
      'get_records',
      'get_training_load',
      'list_activities',
      'plan_session',
      'update_exercise',
    ])
    const writes = new Set(['create_exercise', 'update_exercise', 'delete_exercise', 'plan_session', 'delete_session'])
    for (const tool of list.body.result.tools) {
      expect(tool.annotations.readOnlyHint).toBe(!writes.has(tool.name))
      expect(tool.description.length).toBeGreaterThan(40)
    }
  })
})

describe('tools', () => {
  it('overview has the heart-rate settings and totals, and never the profile name', async () => {
    const result = await callTool(athleteToken, 'get_athlete_overview')
    const text = result.result.content[0].text
    expect(text).not.toContain('Secret Name')
    expect(text).not.toContain('Coach Name')
    const data = JSON.parse(text)
    expect(data.heartRate).toMatchObject({ maxHr: 190, restHr: 50, method: 'karvonen' })
    expect(data.heartRate.zoneUpperBpm).toHaveLength(4)
    expect(data.lifetime.all.sessions).toBe(5)
    expect(data.lifetime.bySport.run).toMatchObject({ sessions: 2, distanceM: 10000, firstDate: '2026-11-30T07:00:00.000Z' })
    expect(data.lifetime.bySport.strength.volumeKg).toBe(1500)
    expect(data.records.map((record) => record.distanceM)).toEqual([1000, 5000])
    expect(data.plans.plans[0]).not.toHaveProperty('createdBy')
  })

  it('lists activities by local day with ids, and the sport filter', async () => {
    const all = dataOf((await callTool(athleteToken, 'list_activities', { from: '2026-11-30', to: '2026-12-07' })).result)
    // The ride is on Dec 8, after the window end, so it is not part of this list.
    expect(all.total).toBe(4)
    expect(all.activities.map((item) => item.id)).toEqual(['run-a', 'gym-a', 'swim-a', 'run-b'])
    expect(all.activities.find((item) => item.id === 'swim-a')).toMatchObject({ pace100: 110, swolf: 40 })
    expect(all.activities.find((item) => item.id === 'run-a')).not.toHaveProperty('swolf')
    const runs = dataOf((await callTool(athleteToken, 'list_activities', { from: '2026-11-30', to: '2026-12-07', sport: 'run' })).result)
    expect(runs.activities.map((item) => item.id)).toEqual(['run-a', 'run-b'])
    expect(runs.activities[0].localDay).toBe('2026-12-07')
  })

  it('treats the window end day as included, using the local day', async () => {
    // The ride is at 09:00 UTC on Dec 8, so Dec 8 local. A window ending Dec 7 must not include it.
    const before = dataOf((await callTool(athleteToken, 'list_activities', { from: '2026-12-05', to: '2026-12-07' })).result)
    expect(before.activities.map((item) => item.id)).not.toContain('ride-a')
  })

  it('reports invalid days and inverted windows as tool errors', async () => {
    const bad = await callTool(athleteToken, 'list_activities', { from: '2026-02-30', to: '2026-03-01' })
    expect(bad.result.isError).toBe(true)
    const inverted = await callTool(athleteToken, 'list_activities', { from: '2026-12-08', to: '2026-12-01' })
    expect(inverted.result.isError).toBe(true)
  })

  it('returns detail parts by id, with stream sampled on request', async () => {
    const detail = dataOf((await callTool(athleteToken, 'get_activity_detail', { id: 'gym-a', fields: ['summary', 'sets'] })).result)
    expect(detail.activities[0].sets[0]).toMatchObject({ exercise: 'Squat', weightKg: 50 })
    expect(detail.activities[0].summary.sport).toBe('strength')
    expect(detail.activities[0].stream).toBeUndefined()

    const stream = dataOf((await callTool(athleteToken, 'get_activity_detail', { id: 'run-a', fields: ['stream'], maxStreamPoints: 10 })).result)
    const sampled = stream.activities[0].stream
    expect(sampled.totalPoints).toBe(51)
    expect(sampled.points.length).toBeLessThanOrEqual(11)
    expect(sampled.points[sampled.points.length - 1].t).toBe(1800)
  })

  it('reports a missing id per activity, and refuses more than 20 ids', async () => {
    const mixed = dataOf((await callTool(athleteToken, 'get_activity_detail', { ids: ['run-a', 'nope'], fields: ['summary'] })).result)
    expect(mixed.activities[1]).toEqual({ id: 'nope', error: 'not found' })
    const tooMany = await callTool(athleteToken, 'get_activity_detail', { ids: Array.from({ length: 21 }, (_, index) => `x${index}`) })
    expect(tooMany.error || tooMany.result?.isError).toBeTruthy()
  })

  it('returns the heart-rate profile', async () => {
    const hr = dataOf((await callTool(athleteToken, 'get_hr_profile')).result)
    expect(hr).toMatchObject({ maxHr: 190, restHr: 50, method: 'karvonen', zones: [60, 70, 80, 90] })
    expect(hr.zoneUpperBpm[1]).toBe(Math.round(50 + (190 - 50) * 0.7))
    expect(JSON.stringify(hr)).not.toContain('Secret Name')
  })

  it('returns the planner for a window, without who made the plan', async () => {
    const plan = dataOf((await callTool(athleteToken, 'get_planner', { from: '2026-12-01', to: '2026-12-31' })).result)
    expect(plan.sessions.map((session) => session.id)).toEqual(['s1'])
    expect(plan.sessions[0].blocks[0].repeat).toBe(4)
    expect(plan.weekTags.p1).toEqual({ '2026-12-07': 'vma' })
    expect(JSON.stringify(plan)).not.toContain('Coach Name')
  })

  it('training load by week, with run time in zones from the stream', async () => {
    const load = dataOf((await callTool(athleteToken, 'get_training_load', { from: '2026-11-30', to: '2026-12-13', sports: ['run', 'ride', 'swim', 'strength'] })).result)
    expect(load.includeZones).toBe(true)
    expect(load.buckets.map((bucket) => bucket.key)).toEqual(['2026-11-30', '2026-12-07'])
    const [first, second] = load.buckets
    expect(first.sessions).toBe(3)
    expect(first.bySport.swim.avgSwolf).toBe(40)
    expect(first.bySport.strength.volumeKg).toBe(1500)
    // 140 bpm with a 190 max and 50 rest is 64 % of reserve: zone 2, all 1800 s of the run.
    expect(first.zoneSeconds).toEqual([0, 1800, 0, 0, 0])
    expect(second.bySport.ride.tss).toBe(55)
    expect(second.changeVsPreviousPct.distance).toBe(316.7)
  })

  it('training load by month, and the presets return buckets', async () => {
    const month = dataOf((await callTool(athleteToken, 'get_training_load', { from: '2026-11-01', to: '2026-12-31', groupBy: 'month' })).result)
    expect(month.buckets.map((bucket) => bucket.key)).toEqual(['2026-11', '2026-12'])
    expect(month.buckets[0].sessions).toBe(1)
    const preset = dataOf((await callTool(athleteToken, 'get_training_load', { range: '12m', groupBy: 'month', includeZones: false })).result)
    expect(preset.buckets).toHaveLength(12)
    expect(preset.includeZones).toBe(false)
    expect(preset.sports).toEqual(['run', 'swim', 'ride', 'strength', 'other'])
  })

  it('averages swim SWOLF per pool length and fills it from the laps', async () => {
    user.upsertActivities(athleteId, [
      { id: 'swim-25', name: 'Pool', type: 'Swim', sport: 'swim', date: '2027-01-06T06:00:00.000Z', movingSec: 800, elapsedSec: 800, distanceM: 1000, elevationM: 0, avgHr: 130, poolLengthM: 25, track: [], stream: [], updatedAt: '2027-01-06T07:00:00.000Z', metrics: { swim: { swolf: 44, pace100: 120 } } },
      { id: 'swim-50', name: 'Pool', type: 'Swim', sport: 'swim', date: '2027-01-06T08:00:00.000Z', movingSec: 800, elapsedSec: 800, distanceM: 1000, elevationM: 0, avgHr: 130, poolLengthM: 50, track: [], stream: [], updatedAt: '2027-01-06T09:00:00.000Z', metrics: { swim: { swolf: 86, pace100: 122 } } },
      { id: 'swim-laps', name: 'Pool', type: 'Swim', sport: 'swim', date: '2027-01-06T10:00:00.000Z', movingSec: 80, elapsedSec: 80, distanceM: 100, elevationM: 0, avgHr: null, poolLengthM: 25, track: [], stream: [], laps: [{ kind: 'active', timerSec: 80, elapsedSec: 80, distanceM: 100, lengths: 4, strokes: 40, stroke: 'freestyle' }], updatedAt: '2027-01-06T11:00:00.000Z' },
    ])
    const listed = dataOf((await callTool(athleteToken, 'list_activities', { from: '2027-01-06', to: '2027-01-06', sport: 'swim' })).result)
    expect(listed.activities.find((item) => item.id === 'swim-laps')).toMatchObject({ pace100: 80, swolf: 30 })
    const load = dataOf((await callTool(athleteToken, 'get_training_load', { from: '2027-01-06', to: '2027-01-06', sports: ['swim'] })).result)
    const swim = load.buckets.find((bucket) => bucket.sessions > 0).bySport.swim
    expect(swim.avgSwolf).toBeUndefined()
    expect(swim.byPool).toEqual([
      { poolLengthM: 25, sessions: 2, avgSwolf: 37 },
      { poolLengthM: 50, sessions: 1, avgSwolf: 86 },
    ])
    expect(swim.avgPace100Sec).toBe(107.3)
  })

  it('records: best time per distance, optionally in a window', async () => {
    const all = dataOf((await callTool(athleteToken, 'get_records')).result)
    const five = all.records.find((record) => record.distanceM === 5000)
    expect(five).toMatchObject({ sport: 'run', distance: '5 km', timeSec: 1800, paceSecPerKm: 360 })
    const window = dataOf((await callTool(athleteToken, 'get_records', { from: '2026-12-01', to: '2026-12-31' })).result)
    expect(window.records.map((record) => record.activityId)).toEqual(['run-a', 'run-a'])
    user.upsertActivities(athleteId, [{
      id: 'swim-rec',
      name: 'Race',
      type: 'Swim',
      sport: 'swim',
      date: '2026-10-02T06:00:00.000Z',
      movingSec: 80,
      elapsedSec: 80,
      distanceM: 100,
      elevationM: 0,
      avgHr: null,
      poolLengthM: 25,
      track: [],
      stream: [],
      laps: [{ kind: 'active', timerSec: 80, elapsedSec: 80, distanceM: 100, lengths: 4, strokes: 40 }],
      updatedAt: '2026-10-02T07:00:00.000Z',
    }])
    const withSwim = dataOf((await callTool(athleteToken, 'get_records')).result)
    expect(withSwim.records.find((record) => record.sport === 'swim')).toMatchObject({ distance: '100 m', distanceM: 100, timeSec: 80, paceSecPer100: 80, activityId: 'swim-rec' })
    expect(withSwim.records.find((record) => record.sport === 'run' && record.distanceM === 1000)).toMatchObject({ paceSecPerKm: 360 })
  })

  it('reads a shared athlete by username, and refuses one who did not share', async () => {
    const shared = dataOf((await callTool(coachToken, 'list_activities', { athlete: 'athlete', from: '2026-11-30', to: '2026-12-07', sport: 'run' })).result)
    expect(shared.activities.map((item) => item.id)).toEqual(['run-a', 'run-b'])
    const own = dataOf((await callTool(athleteToken, 'get_athlete_overview', { athlete: 'athlete' })).result)
    const coached = dataOf((await callTool(coachToken, 'get_athlete_overview', { athlete: 'Athlete' })).result)
    expect(coached.lifetime.all.sessions).toBe(own.lifetime.all.sessions)
    expect(own.lifetime.all.sessions).toBeGreaterThan(0)

    const denied = await callTool(athleteToken, 'list_activities', { athlete: 'coach', from: '2026-11-30', to: '2026-12-07' })
    expect(denied.result.isError).toBe(true)
  })

  it('keeps tokens separate: a token never reads another account', async () => {
    const own = dataOf((await callTool(coachToken, 'list_activities', { from: '2026-11-30', to: '2026-12-07' })).result)
    expect(own.total).toBe(0)
  })

  it('lists tokens without the secret and revokes them', async () => {
    const list = app.listMcpTokens(athleteId)
    expect(JSON.stringify(list)).not.toContain('ab_mcp_')
    const id = list.find((item) => item.label === 'Old phone').id
    expect(app.revokeMcpToken(athleteId, id)).toBe(true)
    expect(app.revokeMcpToken(athleteId, id)).toBe(false)
    expect(app.revokeMcpToken(coachId, app.listMcpTokens(athleteId)[0].id)).toBe(false)
  })

  it('plans a strength session the MCP created, and refuses a user row even when the username is ai', async () => {
    const exercise = dataOf(
      (await callTool(athleteToken, 'create_exercise', {
        name: 'Squat',
        description: 'Bar on the upper back, sit until the hips pass the knees, then stand.',
        muscleGroup: 'quads',
        mode: 'reps',
        legs: 'bipodal',
      })).result,
    )
    expect(exercise.createdBy).toBe('ai')

    user.upsertActivities(athleteId, [
      {
        id: 'gym-squat',
        name: 'Squat day',
        type: 'Strength',
        sport: 'strength',
        date: '2026-12-10T18:00:00.000Z',
        movingSec: 600,
        elapsedSec: 600,
        distanceM: 0,
        elevationM: 0,
        avgHr: null,
        track: [],
        stream: [],
        updatedAt: '2026-12-10T19:00:00.000Z',
        metrics: {
          strength: {
            totalSets: 1,
            totalReps: 5,
            totalVolumeKg: 400,
            sets: [{ index: 0, exercise: 'Squat', category: null, kind: 'active', reps: 5, weightKg: 80, durationSec: 0, startSec: 0, rir: 2, exerciseId: exercise.id }],
          },
        },
      },
    ])
    const history = dataOf((await callTool(athleteToken, 'get_exercise_history', { exerciseId: exercise.id })).result)
    expect(history.results).toEqual([{ date: '2026-12-10', activityId: 'gym-squat', sets: [{ reps: 5, durationSec: null, weightKg: 80, rir: 2 }] }])

    const refusedSport = await callTool(athleteToken, 'plan_session', { sport: 'run', week: '2026-12-11', exercises: [{ exerciseId: exercise.id, sets: [{ reps: 5, weightKg: 80 }] }] })
    expect(refusedSport.result.isError).toBe(true)
    const unknown = await callTool(athleteToken, 'plan_session', { sport: 'strength', week: '2026-12-11', exercises: [{ exerciseId: 'missing', sets: [{ reps: 5, weightKg: 80 }] }] })
    expect(unknown.result.content[0].text).toContain('Unknown exercise')

    const planned = dataOf(
      (await callTool(athleteToken, 'plan_session', {
        sport: 'strength',
        week: '2026-12-11',
        planId: 'p1',
        exercises: [{ exerciseId: exercise.id, note: 'Knees out because the left one is sore.', restSec: 90, sets: [{ reps: 5, weightKg: 80, rir: 2 }] }],
      })).result,
    )
    expect(planned.session).toMatchObject({ planId: 'p1', week: '2026-12-07', sport: 'strength', createdBy: 'ai', status: 'planned' })
    expect(planned.session.strength[0]).toMatchObject({ exerciseId: exercise.id, name: 'Squat', note: 'Knees out because the left one is sore.', restSec: 90 })

    const seen = dataOf((await callTool(athleteToken, 'get_planner', { from: '2026-12-01', to: '2026-12-31', planId: 'p1' })).result)
    expect(seen.sessions.some((session) => session.id === planned.session.id && session.createdBy === 'ai')).toBe(true)
    expect(seen.sessions.find((session) => session.id === 's1').createdBy).toBe('user')

    const updated = dataOf(
      (await callTool(athleteToken, 'plan_session', {
        sport: 'strength',
        week: '2026-12-11',
        planId: 'p1',
        sessionId: planned.session.id,
        exercises: [{ exerciseId: exercise.id, sets: [{ reps: 6, weightKg: 82 }] }],
      })).result,
    )
    expect(updated.session.strength[0].sets[0].reps).toBe(6)

    const kept = await callTool(athleteToken, 'delete_session', { sessionId: 's1' })
    expect(kept.result.content[0].text).toContain('not created by the MCP')
    expect(user.readProfile(athleteId).sessions.some((session) => session.id === 's1')).toBe(true)

    const removed = dataOf((await callTool(athleteToken, 'delete_session', { sessionId: planned.session.id })).result)
    expect(removed.deleted).toBe(planned.session.id)
    const after = user.readProfile(athleteId)
    expect(after.sessions.some((session) => session.id === planned.session.id)).toBe(false)
    expect(after.tombstones.sessions[planned.session.id]).toBeTruthy()

    const renamed = dataOf(
      (await callTool(athleteToken, 'update_exercise', {
        id: exercise.id,
        name: 'Back squat',
        description: 'Bar on the upper back, sit until the hips pass the knees, then stand.',
        muscleGroup: 'quads',
        mode: 'reps',
      })).result,
    )
    expect(renamed.name).toBe('Back squat')
    expect(renamed.createdBy).toBe('ai')

    const appDb = await import('../src/db/exercises.js')
    const human = appDb.createExercise(athleteId, { name: 'Lunge', description: null, muscleGroup: 'quads', mode: 'reps', legs: 'bipodal' })
    const blocked = await callTool(athleteToken, 'delete_exercise', { id: human.id })
    expect(blocked.result.content[0].text).toContain('not created by the MCP')
    expect(appDb.exerciseOf(athleteId, human.id).name).toBe('Lunge')

    const aiUserId = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'
    app.openAppDb().prepare('INSERT INTO users (id, username, password_hash, created_at) VALUES (?, ?, ?, ?)').run(aiUserId, 'ai', 'x', '2026-12-01T00:00:00.000Z')
    const aiToken = app.createMcpToken(aiUserId, { label: 'named ai' }).token
    user.writeProfile(aiUserId, {
      schema: 1,
      settings: { name: 'ai', maxHr: 180, restHr: 50, method: 'max', zones: [60, 70, 80, 90], settingsAt: '' },
      plans: [{ id: 'only', name: 'Plan', goal: '', objective: '', raceDate: null, createdBy: 'ai', updatedAt: '2026-12-01T00:00:00.000Z' }],
      sessions: [],
      blocks: { custom: [], tags: {} },
      tombstones: { plans: {}, sessions: {} },
    })
    const theirs = appDb.createExercise(aiUserId, { name: 'Row', description: 'Pull the bar to the ribs.', muscleGroup: 'back', mode: 'reps', legs: 'bipodal' })
    const named = await callTool(aiToken, 'update_exercise', {
      id: theirs.id,
      name: 'Row',
      description: 'Pull the bar to the ribs.',
      muscleGroup: 'back',
      mode: 'reps',
    })
    expect(named.result.content[0].text).toContain('not created by the MCP')
    expect(appDb.exerciseOf(aiUserId, theirs.id).name).toBe('Row')

    const extra = user.readProfile(athleteId)
    extra.plans = [...extra.plans, { id: 'p2', name: 'Other', goal: '', objective: '', raceDate: null, createdBy: '', updatedAt: '2026-12-01T00:00:00.000Z' }]
    user.writeProfile(athleteId, extra)
    const needsPlan = await callTool(athleteToken, 'plan_session', {
      sport: 'strength',
      week: '2026-12-11',
      exercises: [{ exerciseId: exercise.id, sets: [{ reps: 5, weightKg: 80 }] }],
    })
    expect(needsPlan.result.content[0].text).toContain('Give planId')
    extra.plans = extra.plans.filter((plan) => plan.id !== 'p2')
    user.writeProfile(athleteId, extra)

    expect(dataOf((await callTool(athleteToken, 'delete_exercise', { id: exercise.id })).result).deleted).toBe(exercise.id)
  })

  it('a password change revokes every AI-assistant token of the account', async () => {
    expect((await rpc(athleteToken, { jsonrpc: '2.0', id: 1, method: 'tools/list' }, { 'x-forwarded-for': '198.51.100.9' })).status).toBe(200)
    app.changePassword(athleteId, { currentPassword: 'athlete-pass-1', newPassword: 'athlete-pass-2' })
    expect((await rpc(athleteToken, { jsonrpc: '2.0', id: 1, method: 'tools/list' }, { 'x-forwarded-for': '198.51.100.9' })).status).toBe(401)
    expect(app.listMcpTokens(athleteId)).toHaveLength(0)
    expect(app.listMcpTokens(coachId)).toHaveLength(1)
  })
})
