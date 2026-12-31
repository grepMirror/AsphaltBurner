import { spawn } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { failureLimiter, ipKey } from '../src/rateLimit.js'

const backendDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'asphalt-auth-'))
const PASSWORD = 'test-runner-pass-1'
let child
let baseUrl
let session

async function freePort() {
  const probe = net.createServer()
  await new Promise((resolve) => probe.listen(0, '127.0.0.1', resolve))
  const { port } = probe.address()
  await new Promise((resolve) => probe.close(resolve))
  return port
}

async function post(route, body, { ip = '198.51.100.1', token } = {}) {
  const response = await fetch(`${baseUrl}${route}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': ip, ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  })
  return { status: response.status, body: await response.json() }
}

/** The real server, in its own process with a throwaway data folder. */
beforeAll(async () => {
  const port = await freePort()
  baseUrl = `http://127.0.0.1:${port}`
  child = spawn(process.execPath, ['--experimental-sqlite', 'src/server.js'], {
    cwd: backendDir,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir, BOOTSTRAP_INVITE: 'test-invite' },
    stdio: 'ignore',
  })
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (await fetch(`${baseUrl}/health`).then((res) => res.ok, () => false)) break
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  const created = await post('/auth/register', { invite: 'test-invite', username: 'runner', password: PASSWORD })
  expect(created.status).toBe(201)
  session = created.body.token
}, 20000)

afterAll(async () => {
  const closed = new Promise((resolve) => child.once('exit', resolve))
  child.kill()
  await closed
  fs.rmSync(dataDir, { recursive: true, force: true })
})

describe('sign-in answers', () => {
  it('are the same for a known and an unknown username', async () => {
    for (const password of ['wrong-password', undefined, null, 12345678, '']) {
      const known = await post('/auth/login', { username: 'runner', password }, { ip: '198.51.100.10' })
      const unknown = await post('/auth/login', { username: 'nobody', password }, { ip: '198.51.100.10' })
      expect(known).toEqual({ status: 401, body: { error: 'Bad credentials' } })
      expect(unknown).toEqual(known)
    }
  })

  it('take about as long for both', async () => {
    const time = async (username) => {
      const started = performance.now()
      for (let i = 0; i < 4; i += 1) await post('/auth/login', { username, password: 'wrong-password' }, { ip: '198.51.100.11' })
      return performance.now() - started
    }
    await time('runner')
    const known = await time('runner')
    const unknown = await time('nobody')
    // Without the dummy check an unknown username answers many times faster.
    expect(unknown).toBeGreaterThan(known / 3)
  })
})

describe('limits', () => {
  it('refuses an address after 20 failures, even with the right password, and leaves other addresses alone', async () => {
    const ip = '203.0.113.20'
    for (let i = 0; i < 20; i += 1) expect((await post('/auth/login', { username: `guess-${i}`, password: 'wrong-password' }, { ip })).status).toBe(401)
    expect((await post('/auth/login', { username: 'runner', password: PASSWORD }, { ip })).status).toBe(429)
    expect((await post('/auth/register', { invite: 'nope', username: 'someone', password: PASSWORD }, { ip })).status).toBe(429)
    expect((await post('/auth/login', { username: 'runner', password: PASSWORD }, { ip: '203.0.113.21' })).status).toBe(200)
  }, 20000)

  it('refuses a username after 50 failures from many addresses, whether or not it exists', async () => {
    const attack = async (username) => {
      const seen = []
      for (let i = 0; i < 51; i += 1) seen.push((await post('/auth/login', { username, password: 'wrong-password' }, { ip: `192.0.2.${i}` })).status)
      return seen
    }
    // A fresh account, so failures of the other tests do not count.
    const invite = await post('/api/me/invites', {}, { token: session })
    expect((await post('/auth/register', { invite: invite.body.code, username: 'target', password: PASSWORD })).status).toBe(201)
    const known = await attack('target')
    expect(known.slice(0, 50).every((status) => status === 401)).toBe(true)
    expect(known[50]).toBe(429)
    expect((await post('/auth/login', { username: 'runner', password: PASSWORD }, { ip: '203.0.113.22' })).status).toBe(200)
    // Each address already has one failure and gets one more, still under its own limit.
    expect(await attack('ghost')).toEqual(known)
  }, 60000)

  it('refuses password changes after 10 wrong current passwords', async () => {
    const change = (currentPassword) => post('/auth/password', { currentPassword, newPassword: 'another-pass-2' }, { token: session })
    for (let i = 0; i < 10; i += 1) expect((await change('wrong-password')).status).toBe(401)
    expect((await change(PASSWORD)).status).toBe(429)
  }, 20000)

  it('refuses sharing after 10 usernames that do not exist', async () => {
    const share = (username) => post('/api/me/shares', { username }, { token: session })
    for (let i = 0; i < 10; i += 1) expect((await share(`missing-${i}`)).status).toBe(404)
    expect((await share('target')).status).toBe(429)
  })
})

describe('failureLimiter', () => {
  it('forgets a key when its window ends, and drops the oldest key when full', async () => {
    const short = failureLimiter({ max: 1, windowMs: 20 })
    short.record('a')
    expect(short.refused('a')).toBe(true)
    await new Promise((resolve) => setTimeout(resolve, 40))
    expect(short.refused('a')).toBe(false)

    const small = failureLimiter({ max: 1, windowMs: 60000, maxKeys: 2 })
    for (const key of ['a', 'b', 'c']) small.record(key)
    expect(['a', 'b', 'c'].map(small.refused)).toEqual([false, true, true])
  })

  it('groups IPv6 addresses by /64 and keeps IPv4 addresses apart', () => {
    expect(ipKey('2001:db8:1:2::1')).toBe(ipKey('2001:0db8:1:2:aaaa:bbbb:cccc:dddd'))
    expect(ipKey('2001:db8:1:2::1')).not.toBe(ipKey('2001:db8:1:3::1'))
    expect(ipKey('::ffff:192.0.2.7')).toBe('192.0.2.7')
    expect(ipKey('192.0.2.7')).toBe('192.0.2.7')
  })
})
