import { spawn } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, expect, it } from 'vitest'

const backendDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'asphalt-log-'))
const ANSWER = 'Start Coordinates: 12.345678, -9.876543 Avg HR: 151 bpm {"access_token":"fake-test-token"}'
// Replaces the call to COROS inside the server process, so the test never leaves this machine.
const FAKE_FETCH = `globalThis.fetch = async () => new Response(${JSON.stringify(ANSWER)}, { headers: { 'content-type': 'text/event-stream' } })`
let child
let baseUrl
let output = ''

beforeAll(async () => {
  const probe = net.createServer()
  await new Promise((resolve) => probe.listen(0, '127.0.0.1', resolve))
  const { port } = probe.address()
  await new Promise((resolve) => probe.close(resolve))
  baseUrl = `http://127.0.0.1:${port}`
  child = spawn(process.execPath, ['--import', `data:text/javascript,${encodeURIComponent(FAKE_FETCH)}`, '--experimental-sqlite', 'src/server.js'], {
    cwd: backendDir,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir, BOOTSTRAP_INVITE: 'test-invite' },
  })
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk) => (output += chunk))
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (await fetch(`${baseUrl}/health`).then((res) => res.ok, () => false)) break
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
}, 20000)

afterAll(async () => {
  const closed = new Promise((resolve) => child.once('exit', resolve))
  child.kill()
  await closed
  fs.rmSync(dataDir, { recursive: true, force: true })
})

it('logs a COROS call without what COROS answered', async () => {
  const response = await fetch(`${baseUrl}/connectors/coros/mcp`, { method: 'POST', body: '{}' })
  expect(await response.text()).toBe(ANSWER)
  await expect.poll(() => output).toMatch(/\[coros\] POST https:\/\/mcp\.coros\.com\/mcp -> 200 \(text\/event-stream, \d+ bytes\)/)
  for (const secret of ['12.345678', '151 bpm', 'fake-test-token']) expect(output).not.toContain(secret)
})
