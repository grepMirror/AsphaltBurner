import { describe, expect, it } from 'vitest'
import { runLogout, type LogoutSteps } from './logoutFlow'

type Failing = Partial<Record<'save' | 'endSession' | 'wipe', Error>>

function steps(fail: Failing = {}) {
  const calls: string[] = []
  const async = (name: keyof Failing) => async () => {
    calls.push(name)
    if (fail[name]) throw fail[name]
  }
  const all: LogoutSteps = {
    pause: () => void calls.push('pause'),
    resume: () => void calls.push('resume'),
    save: async('save'),
    endSession: async('endSession'),
    wipe: async('wipe'),
    reload: () => void calls.push('reload'),
  }
  return { calls, all }
}

describe('runLogout', () => {
  it('saves first, then ends the session, wipes and reloads', async () => {
    const { calls, all } = steps()
    expect(await runLogout(all)).toEqual({ ok: true })
    expect(calls).toEqual(['pause', 'save', 'endSession', 'wipe', 'reload'])
  })

  it('does not wipe when the save fails, and resumes background sync', async () => {
    const { calls, all } = steps({ save: new Error('Failed to fetch') })
    expect(await runLogout(all)).toEqual({ ok: false, stage: 'save', error: 'Failed to fetch' })
    expect(calls).toEqual(['pause', 'save', 'resume'])
  })

  it('wipes without saving once the user forces it', async () => {
    const { calls, all } = steps({ save: new Error('never called') })
    expect(await runLogout(all, { force: true })).toEqual({ ok: true })
    expect(calls).toEqual(['pause', 'endSession', 'wipe', 'reload'])
  })

  it('still wipes when the server session cannot be revoked', async () => {
    const { calls, all } = steps({ endSession: new Error('offline') })
    expect(await runLogout(all)).toEqual({ ok: true })
    expect(calls).toEqual(['pause', 'save', 'endSession', 'wipe', 'reload'])
  })

  it('reloads after a failed wipe so the pending wipe finishes on the next open', async () => {
    const { calls, all } = steps({ wipe: new Error('blocked') })
    expect(await runLogout(all)).toEqual({ ok: false, stage: 'wipe', error: 'blocked' })
    expect(calls).toEqual(['pause', 'save', 'endSession', 'wipe', 'reload'])
  })
})
