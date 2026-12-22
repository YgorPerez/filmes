// The built server ends by itself on SIGTERM and SIGINT (#2886), whatever
// holds it. Each test starts a server of its own beside the file's.
import { once } from 'node:events'
import { spawn, type ChildProcess } from 'node:child_process'
import { connect, createServer, type AddressInfo } from 'node:net'
import { expect, test } from './server-test'
import { appEnv } from './servers'

/** The deploy's `docker stop` waits 30 s; the server promises 7. */
const EXITS_WITHIN_MS = 10_000

/** A thread that never ends, as a database worker in a long job. */
const BUSY_WORKER =
  'data:text/javascript,import{Worker}from"node:worker_threads";new(Worker)("for(;;);",{eval:true})'

/** A run that is killed takes these servers along too (`run.ts`). */
const GUARD = ['--import', './e2e/end-with-parent.ts']

const started: ChildProcess[] = []
test.afterEach(() => {
  for (const server of started.splice(0)) server.kill('SIGKILL')
})

async function freePort() {
  const probe = createServer().listen(0, 'localhost')
  await once(probe, 'listening')
  const { port } = probe.address() as AddressInfo
  probe.close()
  await once(probe, 'close')
  return port
}

async function start(...nodeOptions: string[]) {
  const port = await freePort()
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    ...appEnv('server-exit.e2e.ts'),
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

async function exitCode(server: ChildProcess, signal: 'SIGTERM' | 'SIGINT') {
  const ended = once(server, 'exit', {
    signal: AbortSignal.timeout(EXITS_WITHIN_MS),
  })
  server.kill(signal)
  const [code] = await ended
  return code as number | null
}

test('it exits on SIGTERM and on SIGINT', async () => {
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    const { server } = await start()
    expect(await exitCode(server, signal)).toBe(0)
  }
})

test('it answers and exits after whoever read its output is gone', async () => {
  const { server, answers } = await start()
  server.stdout!.destroy()
  server.stderr!.destroy()
  // Each request writes a line to the closed pipe.
  expect(await answers()).toBe(200)
  expect(await answers()).toBe(200)
  expect(await exitCode(server, 'SIGTERM')).toBe(0)
})

test('it ends the request in progress, then exits', async () => {
  const { server, port } = await start()
  const socket = connect(port, 'localhost')
  let answer = ''
  socket.on('data', (data) => (answer += data))
  socket.write(
    'POST /mcp HTTP/1.1\r\nHost: localhost\r\nContent-Type: application/json\r\nContent-Length: 2\r\n\r\n{',
  )
  // A second request on another socket, answered after the first one's head.
  await fetch(`http://localhost:${port}/entrar`)
  const exit = exitCode(server, 'SIGTERM')
  await once(server.stderr!, 'data')
  socket.write('}')
  expect(await exit).toBe(0)
  expect(answer).toMatch(/^HTTP\/1\.1 \d{3} /u)
})

test('it exits with a WebSocket open', async () => {
  const { server, port } = await start()
  const socket = new WebSocket(`ws://localhost:${port}/api/tv/ao-vivo`)
  await once(socket, 'open')
  expect(await exitCode(server, 'SIGTERM')).toBe(0)
})

test('it exits with a worker thread at work', async () => {
  const { server } = await start('--import', BUSY_WORKER)
  expect(await exitCode(server, 'SIGTERM')).toBe(0)
})

test('what the run starts ends when the run is killed', async () => {
  // Between the test and the child, a process that is killed as a run is.
  const run = spawn(
    process.execPath,
    [
      '-e',
      `const child = require('node:child_process').spawn(
        process.execPath,
        [...${JSON.stringify(GUARD)}, '-e', 'setInterval(() => {}, 1000)'],
        { stdio: ['pipe', 'ignore', 'inherit'] },
      )
      process.stdout.write(String(child.pid))`,
    ],
    { stdio: ['ignore', 'pipe', 'inherit'] },
  )
  started.push(run)
  const [line] = await once(run.stdout, 'data')
  const child = Number(String(line))
  const alive = () => {
    try {
      return process.kill(child, 0)
    } catch {
      return false
    }
  }
  expect(alive()).toBe(true)
  run.kill('SIGKILL')
  await expect.poll(alive).toBe(false)
})
