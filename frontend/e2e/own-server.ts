// A server a test starts for itself, beside its file's.
import { once } from 'node:events'
import { spawn, type ChildProcess } from 'node:child_process'
import { createServer, type AddressInfo } from 'node:net'
import { expect } from './server-test'
import { appEnv } from './servers'

/** A run that is killed takes these servers along too (`run.ts`). */
export const GUARD = ['--import', './e2e/end-with-parent.ts']

const started: ChildProcess[] = []
/** The process ends with the test too (`endOwnServers`). */
export const endsWithTest = (run: ChildProcess) => void started.push(run)
export function endOwnServers() {
  for (const server of started.splice(0)) server.kill('SIGKILL')
}

async function freePort() {
  const probe = createServer().listen(0, 'localhost')
  await once(probe, 'listening')
  const { port } = probe.address() as AddressInfo
  probe.close()
  await once(probe, 'close')
  return port
}

/** Another server over the data of `file`'s, until `endOwnServers`. */
export async function startServer(file: string, ...nodeOptions: string[]) {
  const port = await freePort()
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    ...appEnv(file),
    PORT: String(port),
  }
  // With either, the server skips the graceful stop production has.
  delete env.CI
  delete env.TEST
  const args = [...GUARD, ...nodeOptions, '.output/server/index.mjs']
  const server = spawn(process.execPath, args, {
    env,
    stdio: ['pipe', 'pipe', 'pipe'],
  })
  started.push(server)
  server.stdout.resume()
  server.stderr.resume()
  const answers = () =>
    fetch(`http://localhost:${port}/entrar`).then(
      (response) => response.status,
      () => 0,
    )
  await expect.poll(answers, { timeout: 20_000 }).toBe(200)
  return { server, port, answers }
}
