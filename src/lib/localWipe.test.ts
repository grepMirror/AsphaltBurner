import { describe, expect, it, vi } from 'vitest'
import { KEPT_KEYS, OWNER_KEY, PENDING_WIPE_KEY, ownedByOther, resumePendingWipe, wipeLocalData, wipedKeys } from './localWipe'

class MemoryStorage {
  private data = new Map<string, string>()
  constructor(entries: Record<string, string> = {}) {
    for (const [key, value] of Object.entries(entries)) this.data.set(key, value)
  }
  get length() {
    return this.data.size
  }
  key(index: number) {
    return [...this.data.keys()][index] ?? null
  }
  getItem(key: string) {
    return this.data.get(key) ?? null
  }
  setItem(key: string, value: string) {
    this.data.set(key, value)
  }
  removeItem(key: string) {
    this.data.delete(key)
  }
  keys() {
    return [...this.data.keys()].sort()
  }
}

const ACCOUNT_KEYS = {
  'asphaltburner.server.token': 'tok',
  'asphaltburner.server.user': '{"id":"u1","username":"a"}',
  'asphaltburner.server.activitiesWatermark:u1': '2026-12-01',
  'asphaltburner.server.profileVersion:u1': '4',
  [OWNER_KEY]: 'u1',
  'asphaltburner.profiles.v1': '{}',
  'asphaltburner.plan.v2': '[]',
  'asphaltburner.plans.v1': '{}',
  'asphaltburner.blocks.v1:profile-x': '{}',
  'asphaltburner.tombstones.v1': '{}',
  'asphaltburner.hrMax': '190',
  'asphaltburner.hrRest': '50',
  'asphaltburner.hrMethod': 'max',
  'asphaltburner.zoneEdges': '60,70,80,90',
}

describe('wipeLocalData', () => {
  it('removes every account key, keeps device preferences and keys of other apps', async () => {
    const local = new MemoryStorage({ ...ACCOUNT_KEYS, 'asphaltburner.lang': 'en', 'asphaltburner.weekTotals': '1', 'other.app': 'x' })
    const session = new MemoryStorage({ 'asphaltburner.garmin.token.main': '{}', 'asphaltburner.coros.pkce': '{}', 'other.app': 'y' })
    const clearDatabase = vi.fn(async () => undefined)

    await wipeLocalData({ local, session, clearDatabase })

    expect(clearDatabase).toHaveBeenCalledOnce()
    expect(local.keys()).toEqual(['asphaltburner.lang', 'asphaltburner.weekTotals', 'other.app'])
    expect(session.keys()).toEqual(['other.app'])
  })

  it('wipes an app key nobody listed yet', () => {
    expect(wipedKeys(['asphaltburner.someFutureKey', ...KEPT_KEYS])).toEqual(['asphaltburner.someFutureKey'])
  })

  it('leaves the pending marker and the data when the database cannot be cleared', async () => {
    const local = new MemoryStorage(ACCOUNT_KEYS)
    const session = new MemoryStorage()
    await expect(wipeLocalData({ local, session, clearDatabase: async () => Promise.reject(new Error('blocked')) })).rejects.toThrow('blocked')
    expect(local.getItem(PENDING_WIPE_KEY)).toBe('1')

    const resumed = await resumePendingWipe({ local, session, clearDatabase: async () => undefined })
    expect(resumed).toBe(true)
    expect(local.keys()).toEqual([])
  })

  it('does nothing on open when no wipe is pending', async () => {
    const local = new MemoryStorage(ACCOUNT_KEYS)
    const clearDatabase = vi.fn(async () => undefined)
    expect(await resumePendingWipe({ local, session: new MemoryStorage(), clearDatabase })).toBe(false)
    expect(clearDatabase).not.toHaveBeenCalled()
    expect(local.length).toBe(Object.keys(ACCOUNT_KEYS).length)
  })
})

describe('ownedByOther', () => {
  it('flags data of another account only', () => {
    expect(ownedByOther('u1', 'u2')).toBe(true)
    expect(ownedByOther('u1', 'u1')).toBe(false)
    expect(ownedByOther(null, 'u2')).toBe(false)
  })
})
