import { describe, expect, it } from 'vitest'
import { SPORTS, SPORT_COLOR, SPORT_LABEL, formatPaceOrSpeed, normalizeSport } from './format'
import { sessionText } from './sessionText'
import type { Activity } from '../types'

const strength = (patch: Partial<Activity> = {}) =>
  ({
    id: 'garmin:9',
    name: 'Upper body',
    type: 'StrengthTraining',
    sport: 'strength',
    date: '2026-12-03T17:30:00Z',
    movingSec: 2700,
    elapsedSec: 3000,
    distanceM: 0,
    elevationM: 0,
    avgHr: 118,
    track: [],
    stream: [],
    source: 'garmin',
    ...patch,
  }) as Activity

describe('strength sport', () => {
  it('is a sport of its own, with a label and a colour', () => {
    expect(SPORTS).toContain('strength')
    expect(SPORT_LABEL.strength).toBe('Strength')
    expect(SPORT_COLOR.strength).toMatch(/^#[0-9a-f]{6}$/i)
    expect(normalizeSport('strength')).toBe('strength')
    expect(normalizeSport('unknown')).toBe('other')
  })

  it('has no pace, even with a distance on the record', () => {
    expect(formatPaceOrSpeed(strength())).toBe('—')
    expect(formatPaceOrSpeed(strength({ distanceM: 500 }))).toBe('—')
  })

  it('writes the totals in the header and no lap lines when the file had no sets', () => {
    const text = sessionText(strength({ metrics: { strength: { totalSets: 12, totalReps: 96, totalVolumeKg: 4800 } } }), 2)
    const lines = text.split('\n')
    expect(lines[0]).toBe('Session 2: Upper body')
    expect(lines[2]).toContain('**Sport:** Strength training')
    expect(lines[2]).toContain('**Sets:** 12')
    expect(lines[2]).toContain('**Reps:** 96')
    expect(lines[2]).toContain('**Volume:** 4800 kg')
    expect(lines).toHaveLength(3)
    expect(text).not.toContain('km')
  })

  it('lists each working set and leaves rest sets out', () => {
    const text = sessionText(
      strength({
        metrics: {
          strength: {
            totalSets: 2,
            totalReps: 14,
            totalVolumeKg: 855,
            sets: [
              { index: 0, exercise: 'bench_press', category: 'bench_press', kind: 'active', reps: 8, weightKg: 60, durationSec: 40, startSec: 0 },
              { index: 1, exercise: 'Exercise', category: null, kind: 'rest', reps: null, weightKg: null, durationSec: 90, startSec: 40 },
              { index: 2, exercise: 'bench_press', category: 'bench_press', kind: 'active', reps: 6, weightKg: 62.5, durationSec: 35, startSec: 130 },
            ],
          },
        },
      }),
    )
    expect(text).toContain('- #1 [bench_press] 8 reps | 60 kg | 0:40')
    expect(text).toContain('- #2 [bench_press] 6 reps | 62.5 kg | 0:35')
    expect(text).not.toContain('[Exercise]')
  })
})
