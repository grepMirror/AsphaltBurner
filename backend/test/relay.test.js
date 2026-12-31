import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest'
import { startServer } from './testServer.js'

let server
let session
/** Calls that left the server, and the redirect each address answers with. */
let calls = []
const redirects = {
  'https://mcp.coros.com/inside': 'https://mcpeu.coros.com/new',
  'https://mcp.coros.com/outside': 'https://evil.example/coros.com',
  'https://mcp.coros.com/lookalike': 'https://evilcoros.com/x',
  'https://mcp.coros.com/plain': 'http://mcp.coros.com/x',
  'https://mcp.coros.com/loop': '/loop',
  'https://personal.connectapi.garmin.com/outside': 'https://mcp.coros.com/x',
  'https://files.coros.com/away.fit': 'http://169.254.169.254/secret',
}

beforeAll(async () => {
  server = await startServer({
    onFetch: ({ url, method, headers, body }) => {
      calls.push({ url, method, headers, body })
      return redirects[url] ? { status: 307, headers: { location: redirects[url] } } : { status: 200, body: 'answer' }
    },
  })
  const response = await fetch(`${server.baseUrl}/auth/register`, { method: 'POST', body: JSON.stringify({ invite: server.invite, username: 'runner', password: 'a long password' }) })
  session = (await response.json()).token
}, 20000)
beforeEach(() => (calls = []))
afterAll(() => server.stop())

const relay = (path, { token = session, method = 'GET', body } = {}) =>
  fetch(`${server.baseUrl}/connectors${path}`, { method, body, headers: { authorization: 'Bearer watch-login', ...(token ? { 'x-session-token': token } : {}) } })

it('refuses everyone who is not signed in, without calling Garmin or COROS', async () => {
  for (const token of ['', 'made-up', 'watch-login'])
    for (const path of ['/garmin/activities', '/coros/mcp', '/coros/_download'])
      expect((await relay(path, { token, method: 'POST', body: '{"url":"https://files.coros.com/run.fit"}' })).status).toBe(428)
  expect(calls).toEqual([])
})

it('passes a signed-in user’s call on, without the AsphaltBurner session', async () => {
  expect(await (await relay('/garmin/activities')).text()).toBe('answer')
  expect(calls[0].headers.authorization).toBe('Bearer watch-login')
  expect(JSON.stringify(calls)).not.toContain(session)
})

it('works from the browser: the session header is allowed', async () => {
  const preflight = await fetch(`${server.baseUrl}/connectors/coros/mcp`, { method: 'OPTIONS' })
  expect(preflight.headers.get('access-control-allow-headers')).toContain('x-session-token')
})

it('follows a redirect inside COROS with the login and the body', async () => {
  expect((await relay('/coros/inside', { method: 'POST', body: 'x' })).status).toBe(200)
  expect(calls[1]).toMatchObject({ url: 'https://mcpeu.coros.com/new', method: 'POST', body: 'x', headers: { authorization: 'Bearer watch-login' } })
})

it('never follows a redirect to another site', async () => {
  for (const path of ['/coros/outside', '/coros/lookalike', '/coros/plain', '/garmin/outside']) {
    calls = []
    expect((await relay(path)).status).toBe(502)
    expect(calls).toHaveLength(1)
  }
  calls = []
  expect((await relay('/coros/_download', { method: 'POST', body: '{"url":"https://files.coros.com/away.fit"}' })).status).toBe(502)
  expect(calls).toHaveLength(1)
  calls = []
  expect((await relay('/coros/loop')).status).toBe(502)
  expect(calls).toHaveLength(4)
})
