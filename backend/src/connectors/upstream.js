const REDIRECTS = [301, 302, 307, 308]
const MAX_REDIRECTS = 3

/**
 * A call to Garmin or COROS that carries a login. Redirects are followed only inside the service's own domain,
 * so the login never reaches another site.
 */
export async function fetchUpstream(connector, url, init = {}) {
  let target = new URL(url)
  for (let hops = 0; ; hops += 1) {
    const response = await fetch(target.href, { ...init, redirect: 'manual' })
    const location = response.headers.get('location')
    if (!REDIRECTS.includes(response.status) || !location) return response
    target = new URL(location, target)
    const inside = target.protocol === 'https:' && (target.hostname === connector.domain || target.hostname.endsWith(`.${connector.domain}`))
    if (!inside || hops >= MAX_REDIRECTS) throw new Error(`redirect to ${target.hostname} not followed`)
  }
}
