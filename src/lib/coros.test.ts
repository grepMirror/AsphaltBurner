import { describe, expect, it } from 'vitest'
import { parseFitUrls } from '../../backend/shared/corosText.js'
import { parseActivityDetail, parseRecords } from './coros'
import { mergeActivities } from './drive/appArchive'
import type { Activity } from '../types'

describe('COROS MCP parsers', () => {
  it('parses double-encoded Sport Records text from COROS MCP', () => {
    const raw = JSON.stringify(
      [
        'Sport Records — 2026-11-25 to 2026-12-08 (2 records)',
        '========================',
        '',
        '1. Outdoor Run — 2026-12-07',
        '   Location: Nantes Course',
        '   Start Coordinates: 47.243000, -1.533000',
        '   Time Window: startTimestamp=1796671600 | endTimestamp=1796673406',
        '   Duration: 30:06 | Distance: 4.14 km',
        '   Average Pace: 7:16 /km | Avg HR: 150 bpm | Calories: 249 kcal',
        '   LabelId: 482290849131037174 | SportType: 100',
        '',
        '2. Outdoor Run — 2026-12-05',
        '   Location: Nantes Course',
        '   Time Window: startTimestamp=1796461621 | endTimestamp=1796464083',
        '   Duration: 1:01:02 | Distance: 10.09 km',
        '   Average Pace: 6:03 /km | Avg HR: 170 bpm | Calories: 613 kcal',
        '   LabelId: 482234658872918218 | SportType: 100',
      ].join('\n'),
    )

    const hits = parseRecords(raw)
    expect(hits).toHaveLength(2)
    expect(hits[0]).toMatchObject({
      labelId: '482290849131037174',
      sportType: 100,
      day: '2026-12-07',
      name: 'Nantes Course',
      movingSec: 30 * 60 + 6,
      distanceM: 4140,
      avgHr: 150,
    })
    expect(hits[0].startIso).toBe(new Date(1796671600 * 1000).toISOString())
    expect(hits[1].movingSec).toBe(3662)
  })

  it('extracts FIT download URLs from COROS MCP response', () => {
    const urls = parseFitUrls(
      'Activity FIT file download URL(s):\n1. 481061877791621226.fit\n   https://s3eu.coros.com/fit/479299148051398656/481061877791621226.fit',
    )
    expect(urls).toEqual(['https://s3eu.coros.com/fit/479299148051398656/481061877791621226.fit'])
  })

  it('parses elapsedSec from startTimestamp/endTimestamp when pauses occur', () => {
    const raw = [
      '1. Outdoor Run — 2026-12-03',
      '   Location: Nantes Course',
      '   Time Window: startTimestamp=1796287139 | endTimestamp=1796289998',
      '   Duration: 34:10 | Distance: 5.02 km',
      '   LabelId: 482187934460576049 | SportType: 100',
    ].join('\n')
    const [hit] = parseRecords(raw)
    expect(hit.movingSec).toBe(34 * 60 + 10)
    expect(hit.elapsedSec).toBe(1796289998 - 1796287139)
  })

  it('parses COROS getActivityDetail output including elevation gain', () => {
    const raw = JSON.stringify(
      [
        '🏃 Outdoor Run Activity Details',
        '========================================',
        '',
        'Workout Time: 30:06',
        'Distance: 4.14 km',
        'Total Time: 35:10',
        'Average Heart Rate: 150 bpm',
        'Elevation Gain / Loss: 14 m / 16 m',
      ].join('\n'),
    )
    expect(parseActivityDetail(raw)).toEqual({
      movingSec: 30 * 60 + 6,
      elapsedSec: 35 * 60 + 10,
      distanceM: 4140,
      elevationM: 14,
      avgHr: 150,
    })
  })

  it('replaces an incomplete COROS activity when a richer one is merged', () => {
    const skeleton: Activity = {
      id: 'coros:123',
      name: 'Nantes Course',
      type: 'Run',
      sport: 'run',
      date: '2026-08-17T08:01:53.000Z',
      movingSec: 903,
      elapsedSec: 903,
      distanceM: 2110,
      elevationM: 0,
      avgHr: 145,
      track: [],
      stream: [],
      source: 'coros',
    }
    const rich: Activity = {
      ...skeleton,
      elevationM: 14,
      track: [[47.24, -1.53], [47.25, -1.52]],
      stream: [{ t: 0, d: 0, alt: 20, hr: 140, cad: 85, speed: 2.3 }],
    }
    const [merged] = mergeActivities([skeleton], [rich])
    expect(merged.stream).toHaveLength(1)
    expect(merged.elevationM).toBe(14)
    expect(merged.track).toHaveLength(2)
  })
})
