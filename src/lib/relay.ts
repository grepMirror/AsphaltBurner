import { BACKEND_URL } from './backend'
import { loadToken } from './server/session'

/** The backend's answer when the session is missing or over. Not 401: that is what Garmin and COROS say about their own logins. */
const SIGN_IN_NEEDED = 428

export class RelaySignedOut extends Error {}

/** A Garmin or COROS call through the backend. It needs a session, sent apart from the service's own login. */
export async function relayFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers)
  headers.set('x-session-token', loadToken() ?? '')
  const response = await fetch(`${BACKEND_URL}/connectors${path}`, { ...init, headers })
  if (response.status === SIGN_IN_NEEDED) throw new RelaySignedOut()
  return response
}
