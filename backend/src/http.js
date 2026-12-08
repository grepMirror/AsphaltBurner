import { gzipSync } from 'node:zlib'

export function readBody(req) {
  return new Promise(async (resolve) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    resolve(Buffer.concat(chunks))
  })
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
