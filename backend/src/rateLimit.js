import net from 'node:net'

/** The client address. Caddy appends the address it saw, so the last entry is the client. The socket is the fallback for direct access. */
export function clientIp(req) {
  const forwarded = req.headers['x-forwarded-for']
  const ip = (typeof forwarded === 'string' && forwarded.split(',').pop().trim()) || req.socket.remoteAddress || 'unknown'
  return ipKey(ip)
}

/** One IPv6 customer usually holds a whole /64, so its addresses share one key. IPv4 is kept as is. */
export function ipKey(ip) {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip)
  if (mapped) return mapped[1]
  if (!net.isIPv6(ip)) return ip
  const [head, tail] = ip.toLowerCase().split('%')[0].split('::')
  const left = head ? head.split(':') : []
  const right = tail ? tail.split(':') : []
  const groups = tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right]
  return `${groups.slice(0, 4).map((group) => group.replace(/^0+(?=.)/, '')).join(':')}::/64`
}

/**
 * Counts failures per key (an IP, a username, an account id) in memory. A key with `max` failures is refused until its
 * window ends. A restart clears the counts. When `maxKeys` is reached the oldest keys go first.
 */
export function failureLimiter({ max, windowMs, maxKeys = 10000 }) {
  const entries = new Map()
  const live = (key) => {
    const entry = entries.get(key)
    if (!entry) return null
    if (Date.now() - entry.since <= windowMs) return entry
    entries.delete(key)
    return null
  }
  return {
    refused: (key) => (live(key)?.count ?? 0) >= max,
    record(key) {
      const entry = live(key)
      if (entry) {
        entry.count += 1
        return
      }
      if (entries.size >= maxKeys) entries.delete(entries.keys().next().value)
      entries.set(key, { count: 1, since: Date.now() })
    },
  }
}
