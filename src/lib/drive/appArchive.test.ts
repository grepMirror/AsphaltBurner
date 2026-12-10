import { describe, expect, it } from 'vitest'
import { encodeArchive, readArchive } from './appArchive'
import type { Activity } from '../../types'

const ride = {
  id: 'garmin:5',
  name: 'Indoor ride',
  type: 'VirtualRide',
  sport: 'ride',
  date: '2026-12-04T09:00:00.000Z',
  movingSec: 3600,
  elapsedSec: 3600,
  distanceM: 30000,
  elevationM: 0,
  avgHr: 140,
  avgPower: 210,
  metrics: { ride: { maxPower: 480, normalizedPower: 225, workKj: 1080 } },
  track: [],
  stream: [
    { t: 1.26, d: 10.04, alt: null, hr: 150, cad: 90, speed: 8.456, power: 212.4 },
    { t: 2, d: 20, alt: null, hr: 151, cad: 91, speed: 8.5 },
  ],
  source: 'garmin',
} as Activity

/** A gzipped archive text, written the way an older build wrote it (any schema). */
async function gzipped(text: string): Promise<Blob> {
  return new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).blob()
}

describe('app archive', () => {
  it('keeps the watts of a stream point and the sport figures of an activity', async () => {
    const back = await readArchive(await encodeArchive({ activities: [ride], report: null }))
    const [activity] = back.activities
    expect(activity.avgPower).toBe(210)
    expect(activity.metrics?.ride).toEqual({ maxPower: 480, normalizedPower: 225, workKj: 1080 })
    expect(activity.stream[0].power).toBe(212)
    // A point without watts stays without the key, so runs and old rides keep the same size.
    expect(activity.stream[1]).not.toHaveProperty('power')
  })

  it('still writes schema 1', async () => {
    const blob = await encodeArchive({ activities: [ride], report: null }, '2026-12-10T10:00:00.000Z')
    const raw = JSON.parse(await new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).text()) as { schema: number }
    expect(raw.schema).toBe(1)
  })

  it('reads schema 2 and moves legacy flat swim figures into metrics.swim', async () => {
    const legacySwim = { id: 'coros:1', name: 'Pool', type: 'Swim', sport: 'swim', date: '2026-12-05T14:00:00.000Z', movingSec: 900, elapsedSec: 900, distanceM: 1000, elevationM: 0, avgHr: null, sessionPace100: 124, sessionSwolf: 44, track: [], stream: [], source: 'coros' }
    const back = await readArchive(await gzipped(JSON.stringify({ schema: 2, updatedAt: '', source: 'coros', activities: [legacySwim], report: null })))
    expect(back.activities[0].metrics?.swim).toEqual({ pace100: 124, swolf: 44 })
    expect(back.activities[0]).not.toHaveProperty('sessionPace100')
  })

  it('rejects a schema this build does not know', async () => {
    await expect(readArchive(await gzipped(JSON.stringify({ schema: 3, activities: [] })))).rejects.toThrow()
  })
})
