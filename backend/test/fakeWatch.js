/** A Garmin and a COROS for tests. They check the login of every call, and COROS ends a refresh token once it is used. */
export function fakeWatch() {
  const state = {
    garminKey: 'garmin-key-1',
    garminTokens: new Set(),
    corosRefresh: 'coros-refresh-1',
    corosAccess: 'coros-access-1',
    corosQuota: false,
    /** Set to a status to make every call fail with it. */
    down: 0,
    fileUrl: 'https://files.coros.com/run.fit',
    renewals: { garmin: 0, coros: 0 },
    calls: [],
  }
  const json = (body, status = 200, headers = {}) => ({ status, headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) })

  function garmin(path, headers) {
    if (path.endsWith('/personal-api-key/token')) {
      if (headers.authorization !== `ApiKey ${state.garminKey}`) return { status: 401 }
      state.renewals.garmin += 1
      const token = `eyJ-garmin-${state.renewals.garmin}`
      state.garminTokens.add(token)
      return { body: token }
    }
    if (!state.garminTokens.has(headers.authorization?.replace('Bearer ', ''))) return { status: 401 }
    if (path.startsWith('/download-service/files/activity/')) return { body: 'garmin-file' }
    if (!path.includes('start=0&')) return json([])
    return json([{ activityId: 77, activityName: 'Morning run', startTimeLocal: '2026-12-30 08:00:00', activityType: { typeKey: 'running' }, distance: 5000, duration: 1500 }])
  }

  function coros(path, headers, body) {
    if (path.startsWith('/.well-known/')) return json({ token_endpoint: 'https://mcpeu.coros.com/oauth/token', authorization_endpoint: 'x', registration_endpoint: 'x' })
    if (path === '/oauth/token') {
      if (new URLSearchParams(body).get('refresh_token') !== state.corosRefresh) return json({ error: 'invalid_grant' }, 400)
      state.renewals.coros += 1
      state.corosRefresh = `coros-refresh-${state.renewals.coros + 1}`
      state.corosAccess = `coros-access-${state.renewals.coros + 1}`
      return json({ access_token: state.corosAccess, refresh_token: state.corosRefresh, expires_in: 3600 })
    }
    if (headers.authorization !== `Bearer ${state.corosAccess}`) return { status: 401 }
    const message = JSON.parse(body)
    if (message.method === 'initialize') return json({ result: { protocolVersion: '2025-03-26' } }, 200, { 'mcp-session-id': 's1' })
    if (message.method !== 'tools/call') return { status: 202 }
    if (state.corosQuota) return json({ result: { isError: true, content: [{ text: 'Daily limit exceeded' }] } })
    const text = message.params.name === 'queryActivityFitFileDownloadUrls' ? `File: ${state.fileUrl}` : `${message.params.name} ${JSON.stringify(message.params.arguments)}\n1. Outdoor Run — 2026-12-29\n   Duration: 30:00 | Distance: 6.00 km\n   LabelId: 55 | SportType: 100`
    return { headers: { 'content-type': 'text/event-stream' }, body: `data: ${JSON.stringify({ result: { content: [{ type: 'text', text }] } })}\n\n` }
  }

  async function onFetch({ url, method, headers, body }) {
    const { host, pathname, search } = new URL(url)
    state.calls.push(`${method} ${host}${pathname}`)
    // Long enough for calls made together to overlap.
    await new Promise((resolve) => setTimeout(resolve, 20))
    if (state.down) return { status: state.down }
    if (host === 'personal.connectapi.garmin.com') return garmin(pathname + search, headers)
    if (host === 'files.coros.com') return { body: 'coros-file' }
    if (host === 'mcpeu.coros.com') return coros(pathname, headers, body)
    return { status: 599 }
  }

  return { state, onFetch }
}

export const garminLogin = { apiKey: 'garmin-key-1', token: null, tokenExpiresAt: 0, lastSync: null, newestDay: '2026-12-01', oldestDay: '2026-01-01', historyComplete: true }
export const corosLogin = {
  clientId: 'client-1', accessToken: 'coros-access-1', refreshToken: 'coros-refresh-1', tokenExpiresAt: 0,
  host: 'https://mcpeu.coros.com', lastSync: null, newestDay: null, oldestDay: null, historyComplete: false,
}
