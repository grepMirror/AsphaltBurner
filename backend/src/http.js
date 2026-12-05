export function readBody(req) {
  return new Promise(async (resolve) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    resolve(Buffer.concat(chunks))
  })
}

export function sendJson(res, status, body, cors) {
  res.writeHead(status, { ...cors, 'content-type': 'application/json' })
  res.end(JSON.stringify(body))
}

export function sendRaw(res, status, body, type, cors) {
  res.writeHead(status, { ...cors, 'content-type': type })
  res.end(body)
}
