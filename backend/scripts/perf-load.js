/**
 * Load test against a running backend.
 * Usage: BASE=http://127.0.0.1:3011 node scripts/perf-load.js tokens.json [concurrency]
 * tokens.json from perf-seed stdout "tokens" array.
 */
import fs from 'node:fs'

const base = (process.env.BASE || 'http://127.0.0.1:3011').replace(/\/$/, '')
const file = process.argv[2]
const concurrency = Number(process.argv[3] || 2)
if (!file) {
  console.error('usage: node scripts/perf-load.js tokens.json [concurrency]')
  process.exit(1)
}
const tokens = JSON.parse(fs.readFileSync(file, 'utf8'))
const list = Array.isArray(tokens) ? tokens : tokens.tokens

async function timed(name, fn) {
  const start = performance.now()
  try {
    const value = await fn()
    return { name, ms: performance.now() - start, ok: true, value }
  } catch (error) {
    return { name, ms: performance.now() - start, ok: false, error: error.message }
  }
}

async function exercise(entry) {
  const headers = { authorization: `Bearer ${entry.token}` }
  const meta = await timed('meta', async () => {
    const response = await fetch(`${base}/api/me/meta`, { headers })
    if (!response.ok) throw new Error(`meta ${response.status}`)
    return response.json()
  })
  const listPage = await timed('list', async () => {
    const response = await fetch(`${base}/api/me/activities?limit=50`, { headers })
    if (!response.ok) throw new Error(`list ${response.status}`)
    return response.json()
  })
  const full = await timed('full_batch', async () => {
    const response = await fetch(`${base}/api/me/activities?full=1&limit=25`, { headers })
    if (!response.ok) throw new Error(`full ${response.status}`)
    return response.json()
  })
  return { user: entry.username, meta, listPage, full }
}

async function runPool(items, size, worker) {
  const out = []
  let i = 0
  async function next() {
    while (i < items.length) {
      const idx = i
      i += 1
      out[idx] = await worker(items[idx])
    }
  }
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, () => next()))
  return out
}

const started = Date.now()
const results = await runPool(list, concurrency, exercise)
const summary = {
  concurrency,
  elapsedMs: Date.now() - started,
  results: results.map((row) => ({
    user: row.user,
    metaMs: row.meta.ms,
    listMs: row.listPage.ms,
    fullMs: row.full.ms,
    ok: row.meta.ok && row.listPage.ok && row.full.ok,
  })),
}
console.log(JSON.stringify(summary, null, 2))
