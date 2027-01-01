// The site of the phone's timings (#4418) on this machine, on 127.0.0.1:
//   node servers.mjs          both sites, the clips and the pictures; Ctrl+C ends them
//   node servers.mjs --check  asks each one for a page, a clip and a picture
// Needs only Node. Everything in it is the tests' invented data.
import { spawn } from 'node:child_process'
import { generateKeyPairSync } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'

const HERE = import.meta.dirname
const FRONTEND = join(HERE, 'site/frontend')
const PORTS = { flows: 18180, lists: 18181, clips: 18182, pictures: 18183 }
const INNER = { flows: 18190, lists: 18191 }

async function check() {
  let bad = 0
  for (const { name, url, holds } of [
    {
      name: 'site dos fluxos',
      url: `http://127.0.0.1:${PORTS.flows}/saude`,
      holds: (text) => !text.includes('aquecendo'),
    },
    {
      name: 'site da lista',
      url: `http://127.0.0.1:${PORTS.lists}/saude`,
      holds: (text) => !text.includes('aquecendo'),
    },
    {
      name: 'login do site',
      url: `http://127.0.0.1:${PORTS.flows}/entrar`,
      holds: (text) => text.includes('Entrar'),
    },
    {
      name: 'clipe',
      url: `http://127.0.0.1:${PORTS.clips}/fixture.webm`,
      holds: (text) => text.length > 1000,
    },
    {
      name: 'imagem',
      url: `http://127.0.0.1:${PORTS.pictures}/t/p/w342/tt9000101.jpg`,
      holds: (text) => text.length > 1000,
    },
  ]) {
    const said = await fetch(url).then(
      async (answer) =>
        answer.ok && holds(await answer.text())
          ? 'ok'
          : `status ${answer.status}`,
      (error) => error.cause?.code ?? error.message,
    )
    if (said !== 'ok') bad++
    console.log(
      `${said === 'ok' ? 'ok    ' : 'FALHOU'} ${name} ${url}${said === 'ok' ? '' : ` (${said})`}`,
    )
  }
  return bad
}
if (process.argv.includes('--check')) {
  // Not right after the `fetch`: Node 24 on Windows fails an assertion there.
  const code = (await check()) ? 1 : 0
  await sleep(500)
  process.exit(code)
}

const children = []
let ending = false
function end(code) {
  if (ending) return
  ending = true
  for (const child of children) child.kill()
  process.exit(code)
}
process.on('SIGINT', () => end(0)).on('SIGTERM', () => end(0))

/** A Node process of the site, ended with this one. */
function start(name, args, env) {
  const child = spawn(
    process.execPath,
    [
      '--import',
      pathToFileURL(join(HERE, 'bind-local.mjs')).href,
      '--import',
      './e2e/end-with-parent.ts',
      ...args,
    ],
    {
      cwd: FRONTEND,
      env: { ...clean, ...env },
      stdio: ['pipe', 'ignore', 'pipe'],
      windowsHide: true,
    },
  )
  child.stderr.on('data', (data) => process.stderr.write(`[${name}] ${data}`))
  child.on('exit', (code) => {
    if (!ending) console.error(`[${name}] parou (${code})`)
    end(1)
  })
  children.push(child)
}
// Nothing of this machine's own settings reaches the site.
const clean = Object.fromEntries(
  Object.entries(process.env).filter(
    ([name]) => !/^(FILMES_|GOOGLE_|E2E_|CI$|TEST$|NODE_OPTIONS$)/iu.test(name),
  ),
)
const clips = `http://localhost:${PORTS.clips}`
const vapid = generateKeyPairSync('ec', { namedCurve: 'P-256' })
  .privateKey.export({ format: 'der', type: 'pkcs8' })
  .toString('base64')

start('clips', ['e2e/fake-google.ts'], { PORT: String(PORTS.clips) })
for (const name of ['flows', 'lists']) {
  const data = join(HERE, 'data', name)
  const engine = join(data, 'engine')
  start(
    name,
    [
      '--import',
      './e2e/cinema-listings.ts',
      ...(name === 'flows' ? ['--import', './e2e/live-clock.ts'] : []),
      '.output/server/index.mjs',
    ],
    {
      ...JSON.parse(readFileSync(join(HERE, 'site-env.json'), 'utf8')),
      APP_ORIGIN: `http://localhost:${INNER[name]}`,
      GOOGLE_STUB_ORIGIN: clips,
      FILMES_OPENSUBTITLES_URL: `${clips}/opensubtitles-v3/`,
      FILMES_DEBRID_URL: `${clips}/debrid/`,
      FILMES_DEEPL_URL: `${clips}/deepl/`,
      AUTH_DATABASE_PATH: join(data, 'auth.sqlite'),
      DATA_REPO_PATH: join(engine, 'data'),
      FILMES_CONFIG: join(engine, 'config'),
      FILMES_DATABASE: join(engine, 'filmes.sqlite'),
      FILMES_AVALIACOES: join(engine, 'evaluations'),
      FILMES_GRAVACOES: join(engine, 'recordings'),
      FILMES_VAPID_CHAVE: vapid,
      PORT: String(INNER[name]),
      HOST: '127.0.0.1',
    },
  )
  const { compressedSite } = await import(
    pathToFileURL(join(FRONTEND, 'e2e/compressed-site.ts')).href
  )
  await compressedSite(`http://localhost:${INNER[name]}`, PORTS[name])
}

createServer((request, response) => {
  const [, width, id] =
    /\/t\/p\/w(\d+)\/(\w+)\.jpg$/u.exec(request.url ?? '') ?? []
  const file = [Number(width), 500, 342]
    .map((one) => join(HERE, 'pictures', `${id}-${one}.jpg`))
    .find((one) => existsSync(one))
  if (!id || !file) return response.writeHead(404).end()
  response
    .writeHead(200, {
      'content-type': 'image/jpeg',
      'access-control-allow-origin': '*',
      'cache-control': 'public, max-age=31536000',
    })
    .end(readFileSync(file))
}).listen(PORTS.pictures, '127.0.0.1')

for (let tries = 0; tries < 120; tries++) {
  const warm = await Promise.all(
    [PORTS.flows, PORTS.lists].map((port) =>
      fetch(`http://127.0.0.1:${port}/saude`).then(
        async (answer) =>
          answer.ok && !(await answer.text()).includes('aquecendo'),
        () => false,
      ),
    ),
  )
  if (warm.every(Boolean)) break
  await sleep(500)
}
if (await check()) end(1)
console.log('Pronto. Deixe esta janela aberta; Ctrl+C encerra tudo.')
