// The built server ends by itself on SIGTERM and SIGINT (#2886), whatever
// holds it. Each test starts a server of its own beside the file's.
import { once } from 'node:events'
import { spawn, type ChildProcess } from 'node:child_process'
import { connect } from 'node:net'
import { endOwnServers, endsWithTest, GUARD, startServer } from './own-server'
import { expect, test } from './server-test'
import { appEnv } from './servers'

/** The deploy's `docker stop` waits 30 s; the server promises 7. */
const EXITS_WITHIN_MS = 10_000

/** A thread that never ends, as a database worker in a long job. */
const BUSY_WORKER =
  'data:text/javascript,import{Worker}from"node:worker_threads";new(Worker)("for(;;);",{eval:true})'

const start = (...nodeOptions: string[]) =>
  startServer('server-exit.e2e.ts', ...nodeOptions)
test.afterEach(endOwnServers)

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
  endsWithTest(run)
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

test('it does not start with a wrong variable, and names it without its value (#3492)', async () => {
  const server = spawn(
    process.execPath,
    [...GUARD, '.output/server/index.mjs'],
    {
      env: {
        ...process.env,
        ...appEnv('server-exit.e2e.ts'),
        PORT: '0',
        FILMES_VAPID_CHAVE: 'not-a-key',
      },
      stdio: ['pipe', 'pipe', 'pipe'],
    },
  )
  endsWithTest(server)
  let said = ''
  for (const output of [server.stdout, server.stderr])
    output.on('data', (data) => (said += data))
  const [code] = await once(server, 'close', {
    signal: AbortSignal.timeout(EXITS_WITHIN_MS),
  })
  expect(code).toBe(1)
  expect(said).toContain('FILMES_VAPID_CHAVE is not a P-256 private key')
  expect(said).not.toContain('not-a-key')
  expect(said).not.toContain('Listening')
})
