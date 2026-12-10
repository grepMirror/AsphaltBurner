import { describe, expect, it } from 'vitest'
import { addDays, isDay, localDayOf, mondayOf, startOfDayMs, windowOf } from '../src/mcp/time.js'

describe('local days in the athlete time zone', () => {
  it('turns a UTC timestamp into the local day, across midnight', () => {
    // 23:30 UTC on Mar 28 is 00:30 on Mar 29 in Paris (still CET, +1).
    expect(localDayOf('2026-03-28T23:30:00.000Z', 'Europe/Paris')).toBe('2026-03-29')
    expect(localDayOf('2026-03-28T22:30:00.000Z', 'Europe/Paris')).toBe('2026-03-28')
  })

  it('finds local midnight on both sides of the daylight-saving change', () => {
    // Paris switches to CEST on Sunday 29 March 2026: midnight is 23:00 UTC before, 22:00 UTC after.
    expect(new Date(startOfDayMs('2026-03-29', 'Europe/Paris')).toISOString()).toBe('2026-03-28T23:00:00.000Z')
    expect(new Date(startOfDayMs('2026-03-30', 'Europe/Paris')).toISOString()).toBe('2026-03-29T22:00:00.000Z')
  })

  it('makes inclusive day windows, with an exclusive end', () => {
    const window = windowOf('2026-12-01', '2026-12-07', 'Europe/Paris')
    expect(window.fromIso).toBe('2026-11-30T23:00:00.000Z')
    expect(window.toIso).toBe('2026-12-07T23:00:00.000Z')
  })

  it('finds the Monday of a week and adds days across month ends', () => {
    expect(mondayOf('2026-12-10')).toBe('2026-12-07')
    expect(mondayOf('2026-12-07')).toBe('2026-12-07')
    expect(mondayOf('2026-12-13')).toBe('2026-12-07')
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28')
  })

  it('accepts real calendar days only', () => {
    expect(isDay('2026-02-28')).toBe(true)
    expect(isDay('2026-02-29')).toBe(false)
    expect(isDay('2026-1-5')).toBe(false)
    expect(isDay(undefined)).toBe(false)
  })
})
