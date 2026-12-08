import { describe, expect, it } from 'vitest'
import { parseFitUrls, parseRecords } from './coros'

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
})
