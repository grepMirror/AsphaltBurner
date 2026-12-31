import net from 'node:net'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { startServer } from './testServer.js'

const COROS_ANSWER = 'Start Coordinates: 12.345678, -9.876543 Avg HR: 151 bpm {"access_token":"fake-test-token"}'
let server

beforeAll(async () => {
  server = await startServer({ fetchAnswer: COROS_ANSWER })
}, 20000)
afterAll(() => server.stop())

/** Sends raw bytes. With `cut`, drops the connection without waiting for an answer. */
function raw(text, { cut = false } = {}) {
  return new Promise((resolve) => {
    let answer = ''
    const socket = net.connect(server.port, '127.0.0.1', () => {
      socket.write(text)
      if (cut) setTimeout(() => socket.destroy(), 100)
    })
    socket.on('data', (chunk) => (answer += chunk))
    socket.on('error', () => {})
    socket.on('close', () => resolve(answer))
  })
}

it('logs a COROS call without what COROS answered', async () => {
  const account = await fetch(`${server.baseUrl}/auth/register`, { method: 'POST', body: JSON.stringify({ invite: server.invite, username: 'reader', password: 'a long password' }) })
  const headers = { 'x-session-token': (await account.json()).token }
  const response = await fetch(`${server.baseUrl}/connectors/coros/mcp`, { method: 'POST', body: '{}', headers })
  expect(await response.text()).toBe(COROS_ANSWER)
  await expect.poll(server.log).toMatch(/\[coros\] POST https:\/\/mcp\.coros\.com\/mcp -> 200 \(text\/event-stream, \d+ bytes\)/)
  for (const secret of ['12.345678', '151 bpm', 'fake-test-token']) expect(server.log()).not.toContain(secret)
})

it('answers malformed JSON with 400 and never repeats the input', async () => {
  for (const body of ['{"username":"runner","password":SECRETpw99}', 'SECRETpw99']) {
    const response = await fetch(`${server.baseUrl}/auth/login`, { method: 'POST', body })
    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ error: 'Invalid JSON' })
  }
  await new Promise((resolve) => setTimeout(resolve, 100))
  expect(server.log()).not.toContain('SECRET')
})

it('keeps running after cut-off uploads and a path that is not a URL', async () => {
  for (const route of ['/auth/login', '/auth/register', '/connectors/coros/mcp', '/mcp']) {
    await raw(`POST ${route} HTTP/1.1\r\nHost: x\r\nContent-Length: 1000\r\n\r\n{`, { cut: true })
  }
  expect(await raw('GET // HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n')).toMatch(/^HTTP\/1\.1 400 /)
  await new Promise((resolve) => setTimeout(resolve, 300))
  expect(server.running()).toBe(true)
  expect((await fetch(`${server.baseUrl}/health`)).status).toBe(200)
})

it('makes its own random first invite, whatever the environment says', async () => {
  const code = 'configured-code'
  const other = await startServer({ env: { BOOTSTRAP_INVITE: code } })
  try {
    const register = (invite) => fetch(`${other.baseUrl}/auth/register`, { method: 'POST', body: JSON.stringify({ invite, username: 'runner', password: 'a long password' }) })
    expect((await register(code)).status).toBe(400)
    expect(other.invite).toMatch(/^invite-[0-9a-f]{32}$/)
    expect(other.invite).not.toBe(server.invite)
    expect((await register(other.invite)).status).toBe(201)
    expect((await register(other.invite)).status).toBe(400)
  } finally {
    await other.stop()
  }
}, 20000)
