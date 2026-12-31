import { spawn } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const backendDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')

/**
 * The real server in its own process, with a throwaway data folder. `invite` is the code it made for the first account.
 * Every outgoing call of that process is replaced, so a test never leaves this machine: `fetchAnswer` answers them all
 * with one text, `onFetch({ url, method, headers, body })` gives `{ status, headers, body }` for each.
 */
export async function startServer({ fetchAnswer = '', onFetch = null, port: wantedPort = 0, env = {} } = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'asphalt-server-'))
  const probe = net.createServer()
  await new Promise((resolve) => probe.listen(wantedPort, '127.0.0.1', resolve))
  const { port } = probe.address()
  await new Promise((resolve) => probe.close(resolve))
  const outside = onFetch ? await fakeInternet(onFetch) : null
  const fakeFetch = outside
    ? `const real = globalThis.fetch; globalThis.fetch = (url, init = {}) => real('${outside.url}', { ...init, method: 'POST', headers: { ...Object.fromEntries(new Headers(init.headers)), 'x-real-url': String(url), 'x-real-method': init.method ?? 'GET' } })`
    : `globalThis.fetch = async () => new Response(${JSON.stringify(fetchAnswer)}, { headers: { 'content-type': 'text/event-stream' } })`
  const child = spawn(process.execPath, ['--import', `data:text/javascript,${encodeURIComponent(fakeFetch)}`, '--experimental-sqlite', 'src/server.js'], {
    cwd: backendDir,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir, ...env },
  })
  const closed = new Promise((resolve) => child.once('exit', resolve))
  let output = ''
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk) => (output += chunk))
  const baseUrl = `http://127.0.0.1:${port}`
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (await fetch(`${baseUrl}/health`).then((res) => res.ok, () => false)) break
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  return {
    port,
    baseUrl,
    log: () => output,
    invite: output.match(/invite code for the first account: (\S+)/)?.[1],
    running: () => child.exitCode === null,
    async stop() {
      child.kill()
      await closed
      outside?.close()
      fs.rmSync(dataDir, { recursive: true, force: true })
    },
  }
}

/** Stands in for every outside service, in the test's own process. */
async function fakeInternet(onFetch) {
  const server = http.createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const { 'x-real-url': url, 'x-real-method': method, ...headers } = req.headers
    const answer = await onFetch({ url, method, headers, body: Buffer.concat(chunks).toString('utf8') })
    res.writeHead(answer.status ?? 200, answer.headers ?? {})
    res.end(answer.body ?? '')
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => server.close() }
}
