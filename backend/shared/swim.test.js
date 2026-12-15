import { describe, expect, it } from 'vitest'
import { bestSwimTimes, swimFigures } from './swim.js'

const length = (timerSec) => ({ timerSec, strokes: 10, stroke: 'freestyle' })

describe('swim records and figures', () => {
  it('keeps the fastest exact chain and drops a chain that a rest splits', () => {
    const laps = [
      { kind: 'active', distanceM: 100, lengths: 4, timerSec: 80, lengthItems: [length(20), length(20), length(22), length(18)] },
      { kind: 'rest', timerSec: 15, distanceM: 0 },
      { kind: 'active', distanceM: 100, lengths: 4, timerSec: 100, lengthItems: [length(25), length(25), length(25), length(25)] },
    ]
    const hits = bestSwimTimes({ laps, poolLengthM: 25 })
    expect(hits).toEqual([{ meters: 100, seconds: 80 }])
  })

  it('does not cut a longer rep down into a shorter record', () => {
    const laps = [{ kind: 'active', distanceM: 200, lengths: 1, timerSec: 160 }]
    expect(bestSwimTimes({ laps, poolLengthM: 25 }).map((hit) => hit.meters)).toEqual([200])
  })

  it('uses the stored SWOLF, then the laps, and pace from the distance when nothing else exists', () => {
    const laps = [{ kind: 'active', timerSec: 80, distanceM: 100, lengths: 4, strokes: 40, stroke: 'freestyle' }]
    expect(swimFigures({ metrics: { swim: { swolf: 86, pace100: 90 } }, laps, distanceM: 100, movingSec: 80 })).toEqual({ pace100: 90, swolf: 86 })
    expect(swimFigures({ laps, distanceM: 100, movingSec: 90 })).toEqual({ pace100: 80, swolf: 30 })
    expect(swimFigures({ distanceM: 1000, movingSec: 1200 })).toEqual({ pace100: 120, swolf: null })
  })
})
