// Linux loopback regression. Run with node frontend/nginx/admission.ts.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { readFileSync, writeFileSync } from 'node:fs'
import { createServer, get, type IncomingMessage } from 'node:http'
import { createServer as listener, type Server } from 'node:net'
import { join } from 'node:path'
import { text } from 'node:stream/consumers'
import { tempFolder } from '../../packages/engine/test/temp-folder.ts'

export const vhost = readFileSync(
  new URL('./filmes.conf', import.meta.url),
  'utf8',
)
export const click = { 'Sec-Fetch-User': '?1', 'Sec-Fetch-Mode': 'navigate' }

// Keep the deployed maps, zones and HTTPS locations, replacing host paths
// and the blue/green include so all traffic stays on loopback.
function configuration(source: string, port: number, upstream: number) {
  const policy = source.slice(
    source.indexOf('map $http_cookie'),
    source.indexOf('server {'),
  )
  const start = source.indexOf(
    '  location / {',
    source.indexOf('listen 443 ssl;'),
  )
  const locations = source
    .slice(start, source.indexOf('\n}', start))
    .replaceAll(
      'include /etc/nginx/filmes/filmes-app.conf;',
      `set $filmes_version test; proxy_pass http://127.0.0.1:${upstream};`,
    )
  return `
daemon off; worker_processes 2; pid nginx.pid; error_log stderr warn;
events { worker_connections 128; }
http {
    access_log off;
    client_body_temp_path body; proxy_temp_path proxy;
    fastcgi_temp_path fast; uwsgi_temp_path uw; scgi_temp_path sc;
    ${policy.replaceAll('/var/cache/nginx/filmes', 'cache')}
    server {
        listen 127.0.0.1:${port};
        ${locations.replaceAll('/opt/filmes', 'public')}
    }
}
`
}

async function listen(server: Server) {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert(address && typeof address !== 'string')
  return address.port
}

function client(port: number, origin: Server, release: () => void) {
  let address = 2
  const held: Promise<number>[] = []
  async function response(path: string, headers: Record<string, string> = {}) {
    const localAddress = '127.0.0.' + address++
    const request = get({
      host: '127.0.0.1',
      port,
      localAddress,
      path,
      headers,
      agent: false,
      signal: AbortSignal.timeout(6000),
    })
    const [message] = (await once(request, 'response')) as [IncomingMessage]
    const body = await text(message)
    return { status: message.statusCode, fields: message.headersDistinct, body }
  }
  async function read(path: string, headers: Record<string, string> = {}) {
    const { status, fields } = await response(path, headers)
    assert(status === 200 || status === 429)
    assert.deepEqual(fields['retry-after'], status === 429 ? ['5'] : undefined)
    return status
  }
  async function hold(path: string, headers: Record<string, string> = {}) {
    const arrival = once(origin, 'request', {
      signal: AbortSignal.timeout(4000),
    })
    held.push(read(path, headers))
    const [request] = (await arrival) as [IncomingMessage]
    assert.equal(request.url, path)
  }
  async function finish() {
    release()
    for (const status of await Promise.all(held)) assert.equal(status, 200)
  }
  return { port, response, read, hold, finish }
}

// Each step observes the slots or rate budget left by the previous one.
export function repeatSequentially(count: number, step: () => Promise<void>) {
  return inSequence(Array.from({ length: count }), step)
}

export function inSequence<T>(
  items: readonly T[],
  step: (item: T) => Promise<void>,
) {
  let pending = Promise.resolve()
  for (const item of items) pending = pending.then(() => step(item))
  return pending
}

type Client = ReturnType<typeof client>

export async function withNginx(
  source: string,
  check: (server: Client) => Promise<void>,
) {
  const gate = Promise.withResolvers<void>()
  await using origin = createServer((request, reply) => {
    if (request.url?.endsWith('/hold')) {
      void gate.promise.then(() => reply.end())
    } else if (request.url?.endsWith('/limited')) {
      reply.writeHead(429, { 'Retry-After': '60' }).end('Origin limit')
    } else reply.end()
  })
  const upstream = await listen(origin)
  await using socket = listener()
  const port = await listen(socket)
  // As on a binary upgrade, inherit the listening socket at fd 3 to avoid
  // port and startup races. Node exposes the descriptor only on the handle.
  const { fd } = (socket as Server & { _handle: { fd: number } })._handle
  using cleanup = new DisposableStack()
  const folder = tempFolder('admission', (dispose) => cleanup.defer(dispose))
  writeFileSync(
    join(folder, 'test.conf'),
    configuration(source, port, upstream),
  )
  // Nginx cannot load end-with-parent.ts. Have Linux signal the foreground
  // master on runner death, and check for death before setpriv armed TERM.
  const nginx = spawn(
    'setpriv',
    [
      '--pdeathsig',
      'TERM',
      'sh',
      '-c',
      '[ "$PPID" = "$0" ] && exec "$@"',
      String(process.pid),
      process.env.NGINX_BIN ?? 'nginx',
      '-p',
      folder,
      '-c',
      'test.conf',
      '-e',
      'stderr',
    ],
    {
      windowsHide: true,
      env: { ...process.env, NGINX: '3;' },
      stdio: ['ignore', 'inherit', 'inherit', fd],
    },
  )
  socket.close()
  await once(nginx, 'spawn')
  const exit = once(nginx, 'exit')
  const server = client(port, origin, gate.resolve)
  try {
    await check(server)
    await server.finish()
  } finally {
    gate.resolve()
    nginx.kill('SIGQUIT')
    const [code] = await exit
    assert.equal(code, 0)
  }
}

async function manualRetry({ hold, response }: Client) {
  await hold('/nome/hold')
  const page = await response('/filme/private-title?q=private-query')
  assert.equal(page.status, 429)
  assert.deepEqual(page.fields['retry-after'], ['5'])
  assert.equal(page.fields['content-type']?.[0].split(';')[0], 'text/html')
  assert.match(page.body, /5 segundos/)
  assert.doesNotMatch(page.body, /private-|<script|refresh|src=|https?:\/\//i)
  await Promise.all(
    ['/filme/limited', '/api/limited'].map(async (path) => {
      const { status, fields, body } = await response(path, click)
      assert.equal(status, 429)
      assert.deepEqual(fields['retry-after'], ['60'])
      assert.equal(body, 'Origin limit')
    }),
  )
}

async function thirdVisitor({ hold, read }: Client) {
  await hold('/nome/hold', click)
  await hold('/serie/hold', click)
  assert.equal(await read('/filme/a', click), 200)
}

async function sharedLimits({ hold, read, finish }: Client) {
  await hold('/nome/hold')
  assert.equal(await read('/pais/a', { 'Sec-Fetch-User': '?1' }), 429)
  await repeatSequentially(3, () => hold('/filme/hold', click))
  assert.equal(await read('/serie/a', click), 429)
  assert.equal(
    await read('/nome/a', { Cookie: '__Host-session=' + 'a'.repeat(43) }),
    200,
  )
  const paths = ['/api/a', '/api/video/a', '/assets/a', '/saude']
  const statuses = await Promise.all(paths.map((path) => read(path)))
  for (const status of statuses) assert.equal(status, 200)
  await finish()
  assert.equal(await read('/filme/b', click), 200)
}

async function rapidClicks({ read }: Client) {
  const start = performance.now()
  await repeatSequentially(6, async () => {
    assert.equal(await read('/filme/a', click), 200)
  })
  assert(performance.now() - start >= 1950)
}

async function mixedOverload({ read }: Client) {
  // Fill both bursts sequentially so concurrency cannot mask the rate limit.
  const start = performance.now()
  await repeatSequentially(4, async () => {
    assert.equal(await read('/nome/a', click), 200)
    assert.equal(await read('/nome/a'), 200)
  })
  let accepted = 0
  await repeatSequentially(3, async () => {
    const results = await Promise.all(
      Array.from({ length: 12 }, (_, j) =>
        read('/serie/a', j % 2 ? undefined : click),
      ),
    )
    assert(results.includes(429))
    accepted += results.filter((status) => status === 200).length
    assert(accepted <= (2 * (performance.now() - start + 50)) / 1000)
  })
  assert(accepted >= 6)
}

assert.equal(
  typeof import.meta.main,
  'boolean',
  'Node must support import.meta.main',
)
if (import.meta.main)
  await inSequence(
    [manualRetry, thirdVisitor, sharedLimits, rapidClicks, mixedOverload],
    async (check) => {
      await withNginx(vhost, check)
      console.log('Passed', check.name)
    },
  )
