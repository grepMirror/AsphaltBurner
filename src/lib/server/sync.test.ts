import { describe, expect, it } from 'vitest'
import { unsavedActivities } from './sync'

describe('unsavedActivities', () => {
  it('keeps rows the server misses or holds an older copy of', () => {
    const local = [
      { id: 'zip-only' },
      { id: 'same', updatedAt: '2026-12-01T10:00:00.000Z' },
      { id: 'newer-here', updatedAt: '2026-12-02T10:00:00.000Z' },
      { id: 'unstamped-on-server' },
    ]
    const remote = [
      { id: 'same', updatedAt: '2026-12-01T10:00:00.000Z' },
      { id: 'newer-here', updatedAt: '2026-12-01T10:00:00.000Z' },
      { id: 'unstamped-on-server', updatedAt: '2026-11-01T10:00:00.000Z' },
    ]
    expect(unsavedActivities(local, remote).map((row) => row.id)).toEqual(['zip-only', 'newer-here'])
  })
})
