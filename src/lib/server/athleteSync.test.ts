import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Activity } from '../../types'
import type { Profile } from '../profiles'
import * as api from './api'
import { syncWithServer } from './sync'

vi.mock('./api', () => ({
  fetchMeta: vi.fn(),
  fetchProfile: vi.fn(),
  putProfile: vi.fn(),
  fetchActivities: vi.fn(),
  putActivities: vi.fn(),
}))

// The profile document needs the browser storage; the merge itself is covered in profileDoc.ts.
vi.mock('../drive/profileDoc', () => ({
  buildDoc: vi.fn(() => ({
    schema: 1,
    updatedAt: '',
    settings: { name: 'athlete', maxHr: 190, restHr: 50, method: 'karvonen', zones: [], settingsAt: '' },
    plans: [],
    sessions: [],
    blocks: { custom: [], tags: {} },
    tombstones: { plans: {}, sessions: {} },
  })),
  mergeDocs: vi.fn((local: unknown) => local),
  sameDoc: vi.fn(() => true),
  applyDoc: vi.fn(),
}))

const meta = { profileVersion: 1, profileUpdatedAt: '', activitiesWatermark: '', activitiesCount: 0 }
const ownRow = { id: 'run-1', updatedAt: '2026-12-01T10:00:00.000Z' } as unknown as Activity

function run(readOnlyActivities: boolean) {
  return syncWithServer({
    profileId: 'profile-1',
    profile: {} as Profile,
    bundle: { activities: [ownRow], report: null },
    replaceLocalActivities: vi.fn(async () => undefined),
    onBookSettings: vi.fn(),
    readOnlyActivities,
  })
}

describe('athlete mode sync', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(api.fetchMeta).mockResolvedValue(meta)
    vi.mocked(api.fetchProfile).mockResolvedValue({ doc: null, meta })
    vi.mocked(api.putProfile).mockResolvedValue({ doc: null as never, meta })
    vi.mocked(api.fetchActivities).mockResolvedValue({ items: [], meta })
    vi.mocked(api.putActivities).mockResolvedValue({ written: 1, meta })
  })

  it('never pushes the athlete activities, even when the local copy has rows the server lacks', async () => {
    await run(true)
    expect(api.putActivities).not.toHaveBeenCalled()
  })

  it('still pushes local activities for the signed-in account (control)', async () => {
    await run(false)
    expect(api.putActivities).toHaveBeenCalled()
  })
})
