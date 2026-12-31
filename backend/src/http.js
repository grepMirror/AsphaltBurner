import { gzipSync } from 'node:zlib'

/** The whole request body. Rejects when the client stops half way, so callers must await it inside a try. */
export async function readBody(req) {
  const chunks = []
  for await (const chunk of req) chunks.push(chunk)
  return Buffer.concat(chunks)
}

/** The JSON body, or {} when empty. The parser's own message quotes the input (a password, say), so it is never passed on. */
export async function readJson(req) {
  const text = (await readBody(req)).toString('utf8')
  try {
    return JSON.parse(text || '{}')
  } catch {
    throw Object.assign(new Error('Invalid JSON'), { status: 400 })
  }
}

export function sendJson(res, status, body, cors) {
  const payload = Buffer.from(JSON.stringify(body), 'utf8')
  const accept = String(res.req?.headers?.['accept-encoding'] || '')
  if (payload.length >= 1024 && /\bgzip\b/i.test(accept)) {
    const compressed = gzipSync(payload, { level: 4 })
    res.writeHead(status, {
      ...cors,
      'content-type': 'application/json',
      'content-encoding': 'gzip',
      vary: 'accept-encoding',
    })
    res.end(compressed)
    return
  }
  res.writeHead(status, { ...cors, 'content-type': 'application/json' })
  res.end(payload)
}

export function sendRaw(res, status, body, type, cors) {
  res.writeHead(status, { ...cors, 'content-type': type })
  res.end(body)
}
