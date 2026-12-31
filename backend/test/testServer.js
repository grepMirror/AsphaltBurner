import { spawn } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const backendDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')

/**
 * The real server in its own process, with a throwaway data folder and the invite `test-invite`.
 * `fetchAnswer` replaces every outgoing call of that process, so a test never leaves this machine.
 */
export async function startServer({ fetchAnswer = '' } = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'asphalt-server-'))
  const probe = net.createServer()
  await new Promise((resolve) => probe.listen(0, '127.0.0.1', resolve))
  const { port } = probe.address()
  await new Promise((resolve) => probe.close(resolve))
  const fakeFetch = `globalThis.fetch = async () => new Response(${JSON.stringify(fetchAnswer)}, { headers: { 'content-type': 'text/event-stream' } })`
  const child = spawn(process.execPath, ['--import', `data:text/javascript,${encodeURIComponent(fakeFetch)}`, '--experimental-sqlite', 'src/server.js'], {
    cwd: backendDir,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir, BOOTSTRAP_INVITE: 'test-invite' },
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
    running: () => child.exitCode === null,
    async stop() {
      child.kill()
      await closed
      fs.rmSync(dataDir, { recursive: true, force: true })
    },
  }
}
