import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Activity, CorosState, GarminState } from '../types'
import { syncCoros } from './coros'
import { syncGarmin } from './garmin'
import * as api from './server/api'

vi.mock('./server/api', async (original) => ({ ...(await original<typeof api>()), watch: vi.fn() }))

const progress = { lastSync: null, newestDay: '2026-12-01', oldestDay: '2026-01-01', historyComplete: true, viaServer: true }
const garmin: GarminState = { ...progress, apiKey: '', token: null, tokenExpiresAt: 0 }
const coros: CorosState = { ...progress, clientId: '', accessToken: '', refreshToken: '', tokenExpiresAt: 0, host: '' }

const run = { activityId: 77, activityName: 'Morning run', startTimeLocal: '2026-12-30 08:00:00', activityType: { typeKey: 'running' }, distance: 5000, duration: 1500 }
const records = 'Sport Records (1 records)\n1. Outdoor Run — 2026-12-30\n   Duration: 30:00 | Distance: 5.00 km\n   LabelId: 55 | SportType: 100'

function hooks() {
  const added: Activity[] = []
  return { added, zipDays: new Set<string>(), known: new Set<string>(), add: async (batch: Activity[]) => void added.push(...batch), saveState: async () => undefined, saveLogin: vi.fn() }
}

const direct = vi.fn(() => Promise.reject(new Error('a coach’s browser must not call Garmin or COROS')))

beforeEach(() => {
  vi.mocked(api.watch).mockReset()
  direct.mockClear()
  vi.stubGlobal('fetch', direct)
  vi.stubGlobal('setTimeout', (done: () => void) => queueMicrotask(done))
})

describe('sync of an athlete by a coach', () => {
  it('reads Garmin through the server, under the same activity ids', async () => {
    vi.mocked(api.watch).mockImplementation(async (path) =>
      path.startsWith('/garmin/activities?start=0') ? Response.json([run]) : path.startsWith('/garmin/activities') ? Response.json([]) : new Response('no zip'),
    )
    const sync = hooks()
    await syncGarmin(garmin, sync, 'p1')
    expect(sync.added.map((activity) => activity.id)).toEqual(['garmin:77'])
    expect(vi.mocked(api.watch).mock.calls.map(([path]) => path)).toContain('/garmin/files/77')
    expect(direct).not.toHaveBeenCalled()
  })

  it('reads COROS through the server, and goes on without a missing file', async () => {
    vi.mocked(api.watch).mockImplementation(async (path) => {
      if (path.startsWith('/coros/records')) return Response.json({ text: records })
      if (path.startsWith('/coros/file')) throw new api.WatchStop('no_file', 'No file')
      return Response.json({ text: '' })
    })
    const sync = hooks()
    await syncCoros(coros, sync)
    expect(sync.added.map((activity) => activity.id)).toEqual(['coros:55'])
    expect(sync.saveLogin).not.toHaveBeenCalled()
    expect(direct).not.toHaveBeenCalled()
  })

  it.each(['login_refused', 'limit'])('stops on %s without saving a half-read workout', async (code) => {
    vi.mocked(api.watch).mockImplementation(async (path) => {
      if (path.startsWith('/coros/records')) return Response.json({ text: records })
      throw new api.WatchStop(code, 'stop')
    })
    const sync = hooks()
    await expect(syncCoros(coros, sync)).rejects.toMatchObject({ refused: code === 'login_refused' })
    expect(sync.added).toEqual([])
    await expect(syncGarmin(garmin, hooks(), 'p1')).rejects.toMatchObject({ refused: code === 'login_refused' })
  })
})

describe('sync by the athlete', () => {
  it('saves a renewed COROS login before using it, even when the sync then fails', async () => {
    const calls: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      calls.push(url.replace(/.*\/connectors\/coros/, ''))
      if (url.includes('.well-known')) return Response.json({ authorization_endpoint: 'https://mcpeu.coros.com/a', token_endpoint: 'https://mcpeu.coros.com/token', registration_endpoint: 'https://mcpeu.coros.com/r' })
      if (url.endsWith('/token')) return Response.json({ access_token: 'new-access', refresh_token: 'new-refresh', expires_in: 3600 })
      return new Response('', { status: 503 })
    }))
    const sync = hooks()
    sync.saveLogin.mockImplementation(async () => void calls.push('saved'))
    await expect(syncCoros({ ...coros, viaServer: undefined, clientId: 'c', refreshToken: 'old', accessToken: 'old', host: 'https://mcpeu.coros.com' }, sync)).rejects.toMatchObject({ refused: false })
    expect(sync.saveLogin).toHaveBeenCalledWith(expect.objectContaining({ refreshToken: 'new-refresh', accessToken: 'new-access' }))
    expect(calls.indexOf('saved')).toBeLessThan(calls.indexOf('/mcp'))
  })
})

it('does not take a missing AsphaltBurner session for a refused watch login', async () => {
  const relay = vi.fn(async (_url: string, _init?: RequestInit) => new Response('{}', { status: 428 }))
  vi.stubGlobal('fetch', relay)
  await expect(syncGarmin({ ...garmin, viaServer: undefined, apiKey: 'k' }, hooks(), 'p2')).rejects.toMatchObject({ refused: false, resetToken: false })
  await expect(syncCoros({ ...coros, viaServer: undefined, clientId: 'c', refreshToken: 'r', host: 'https://mcpeu.coros.com' }, hooks())).rejects.toMatchObject({ refused: false })
  expect(relay.mock.calls.every(([, init]) => new Headers(init?.headers).has('x-session-token'))).toBe(true)
})
