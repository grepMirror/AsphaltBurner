import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { corosLogin, fakeWatch, garminLogin } from './fakeWatch.js'
import { startServer } from './testServer.js'

let server
let outside
let athlete
let coach
/** Everything the coach was ever sent. */
let seenByCoach

async function send(who, method, path, body, actAs) {
  const headers = { 'content-type': 'application/json', authorization: `Bearer ${who.token}`, ...(actAs ? { 'x-act-as': actAs } : {}) }
  const response = await fetch(`${server.baseUrl}${path}`, { method, headers, body: body && JSON.stringify(body) })
  const text = await response.text()
  if (who === coach) seenByCoach += text + JSON.stringify([...response.headers])
  let json = null
  try {
    json = JSON.parse(text)
  } catch {
    /* a file */
  }
  return { status: response.status, text, json }
}

const watch = (path = '') => send(coach, 'GET', `/api/me/watch${path}`, undefined, athlete.id)
const stored = async () => (await send(athlete, 'GET', '/api/me/credentials')).json
const RECORDS = '/coros/records?startDate=20261201&endDate=20261214'

async function account(username) {
  const invite = username === 'athlete' ? server.invite : (await send(athlete, 'POST', '/api/me/invites', {})).json.code
  const { json } = await send({ token: '' }, 'POST', '/auth/register', { invite, username, password: 'a long password' })
  return { token: json.token, id: json.user.id }
}

beforeEach(async () => {
  outside = fakeWatch()
  seenByCoach = ''
  server = await startServer({ onFetch: outside.onFetch })
  athlete = await account('athlete')
  coach = await account('coach')
  await send(athlete, 'PUT', '/api/me/credentials/garmin', garminLogin)
  await send(athlete, 'PUT', '/api/me/credentials/coros', corosLogin)
  await send(athlete, 'POST', '/api/me/shares', { username: 'coach' })
}, 20000)

afterEach(() => server.stop())

describe('a coach reading an athlete’s watch', () => {
  it('gets the workouts and never a key or a token', async () => {
    expect((await watch()).json).toEqual({
      garmin: { lastSync: null, newestDay: '2026-12-01', oldestDay: '2026-01-01', historyComplete: true, refused: false },
      coros: { lastSync: null, newestDay: null, oldestDay: null, historyComplete: false, refused: false },
    })
    expect((await watch('/garmin/activities?start=0&startDate=2026-12-01')).json[0].activityId).toBe(77)
    expect((await watch('/garmin/files/77')).text).toBe('garmin-file')
    expect((await watch(RECORDS)).json.text).toContain('querySportRecords')
    expect((await watch('/coros/detail?labelId=1&sportType=100')).json.text).toContain('getActivityDetail')
    expect((await watch('/coros/file?labelId=1&sportType=100')).text).toBe('coros-file')
    expect((await send(coach, 'GET', '/api/me/credentials', undefined, athlete.id)).json).toEqual({ garmin: null, coros: null, updatedAt: '' })
    expect(seenByCoach).not.toMatch(/garmin-key|eyJ-garmin|coros-(refresh|access)|client-1|files\.coros/)
    expect(server.log()).not.toMatch(/garmin-key|eyJ-garmin|coros-(refresh|access)/)
  })

  it('is stopped as soon as the share ends, and cannot change the login', async () => {
    for (const [method, path, body] of [
      ['PUT', '/api/me/credentials/garmin', garminLogin],
      ['DELETE', '/api/me/credentials/garmin'],
      ['POST', '/api/me/credentials/garmin/refused', { login: 'garmin-key-1' }],
    ]) expect((await send(coach, method, path, body, athlete.id)).status).toBe(403)
    expect((await send(coach, 'GET', '/api/me/watch')).status).toBe(404)

    await send(athlete, 'DELETE', `/api/me/shares/${coach.id}`)
    outside.state.calls.length = 0
    for (const path of ['', '/garmin/files/77', RECORDS]) expect((await watch(path)).status).toBe(403)
    expect(outside.state.calls).toEqual([])
  })

  it('can only name known reads with plain values', async () => {
    const paths = ['/garmin/files/77%2F..%2Fsecret', '/garmin/other', '/coros/tool?name=x']
    for (const path of paths) expect((await watch(path)).status).toBe(404)
    const values = ['/garmin/activities?start=0%26x', '/garmin/activities?startDate=../..', '/coros/records?startDate=1&endDate=2', '/coros/file?labelId=a/b&sportType=1']
    for (const path of values) expect((await watch(path)).status).toBe(400)
    outside.state.fileUrl = 'https://evil.example/coros.com/run.fit'
    expect((await watch('/coros/file?labelId=1&sportType=100')).json.code).toBe('no_file')
    expect(outside.state.calls.filter((call) => call.includes('evil'))).toEqual([])
  })
})

describe('the login the server keeps', () => {
  it('renews a COROS login once for calls made together, and saves it for the athlete', async () => {
    const answers = await Promise.all([watch(RECORDS), watch(RECORDS), watch(RECORDS)])
    expect(answers.map((answer) => answer.status)).toEqual([200, 200, 200])
    expect(outside.state.renewals.coros).toBe(1)
    expect((await stored()).coros).toMatchObject({ refreshToken: 'coros-refresh-2', accessToken: 'coros-access-2' })
  })

  it('is not replaced by older tokens from the athlete’s browser', async () => {
    await watch(RECORDS)
    await send(athlete, 'PUT', '/api/me/credentials/coros', { ...corosLogin, newestDay: '2026-12-20' })
    expect((await stored()).coros).toMatchObject({ refreshToken: 'coros-refresh-2', newestDay: '2026-12-20' })
    expect((await watch(RECORDS)).status).toBe(200)
  })

  it('makes a new Garmin token when Garmin drops the old one', async () => {
    await watch('/garmin/files/77')
    outside.state.garminTokens.clear()
    expect((await watch('/garmin/files/77')).status).toBe(200)
    expect(outside.state.renewals.garmin).toBe(2)
  })
})

describe('a refused login', () => {
  const cases = [
    ['garmin', '/garmin/files/77', (state) => (state.garminKey = 'garmin-key-2'), { ...garminLogin, apiKey: 'garmin-key-2' }],
    ['coros', RECORDS, (state) => (state.corosRefresh = 'coros-refresh-9'), { ...corosLogin, clientId: 'client-2', refreshToken: 'coros-refresh-9' }],
  ]
  it.each(cases)('warns the athlete, is not tried again, and is over after reconnecting (%s)', async (provider, path, refuse, reconnected) => {
    refuse(outside.state)
    expect(await watch(path)).toMatchObject({ status: 409, json: { code: 'login_refused' } })
    expect((await stored())[provider].refused).toBe(true)
    expect((await watch()).json[provider].refused).toBe(true)

    outside.state.calls.length = 0
    expect((await watch(path)).status).toBe(409)
    expect(outside.state.calls).toEqual([])
    // Saving progress is not reconnecting.
    await send(athlete, 'PUT', `/api/me/credentials/${provider}`, { ...(await stored())[provider], lastSync: '2026-12-30T00:00:00.000Z' })
    expect((await stored())[provider].refused).toBe(true)

    await send(athlete, 'PUT', `/api/me/credentials/${provider}`, reconnected)
    expect((await stored())[provider].refused).toBeUndefined()
    expect((await watch(path)).status).toBe(200)
  })

  it('is not confused with an outage or a limit', async () => {
    outside.state.down = 503
    for (const path of ['/garmin/files/77', RECORDS]) expect((await watch(path)).json.code).toBe('unavailable')
    outside.state.down = 429
    for (const path of ['/garmin/files/77', RECORDS]) expect((await watch(path)).json.code).toMatch(/limit|unavailable/)
    outside.state.down = 0
    outside.state.corosQuota = true
    expect((await watch(RECORDS)).json.code).toBe('limit')
    const { garmin, coros } = await stored()
    expect([garmin.refused, coros.refused]).toEqual([undefined, undefined])
  })

  it('reported by the athlete’s browser counts only for the login the server still holds', async () => {
    await watch(RECORDS)
    const old = await send(athlete, 'POST', '/api/me/credentials/coros/refused', { login: 'coros-refresh-1' })
    expect(old.json.coros).toMatchObject({ refreshToken: 'coros-refresh-2' })
    expect(old.json.coros.refused).toBeUndefined()
    const current = await send(athlete, 'POST', '/api/me/credentials/coros/refused', { login: 'coros-refresh-2' })
    expect(current.json.coros.refused).toBe(true)
  })
})
