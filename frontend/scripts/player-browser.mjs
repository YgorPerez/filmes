import { byteRange } from './player-range.ts'
import { loadavg, freemem } from 'node:os'
import { createHash } from 'node:crypto'
import { fixture } from './player-pilot.ts'
import { once } from 'node:events'
import { createReadStream, readFileSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { chromium } from '@playwright/test'
import { play } from './player-page.mjs'

const [, , root, duration = '600', ...selected] = process.argv
const players = selected.length
  ? selected
  : ['finder', 'libmedia', 'playsvideo', 'shaka']
// Validate bytes before opening a page. Never feed arbitrary media to the lab.
for (const height of [1080, 2160]) {
  for (const suffix of ['.mkv', '-long.mkv']) {
    const path = '/' + height + suffix
    const hash = createHash('sha256')
    for await (const bytes of createReadStream(join(root, path)))
      hash.update(bytes)
    if (hash.digest('hex') !== fixture(path).sha256)
      throw new Error('fixture mismatch')
  }
}
// Only the scratch build contains these modules. Keep loading lazy so each
// trial still pays for its own player and caption imports.
const labPage = `<meta charset=utf-8><video></video><div style="position:relative;width:960px;height:540px"></div>
<script type="module">
  window.lab = {
    pilot: () => import('/player-pilot.js'),
    captions: () => import('/player-captions.js'),
    finder: () => import('/open-file.js'),
    playsvideo: () => import('/pv/engine.js'),
  }
</script>`

let requests
const server = createServer((req, res) => {
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin')
  res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp')
  const path = req.url
  if (path === '/') {
    res.setHeader('Content-Type', 'text/html')
    return res.end(labPage)
  }
  return serveFile(req, res)
})

const mime = new Map([
  ['.mkv', 'video/x-matroska'],
  ['.webm', 'video/webm'],
  ['.css', 'text/css'],
  ['.wasm', 'application/wasm'],
  ['.js', 'text/javascript'],
])

function resolveFile(path) {
  const media =
    /^\/(?:(1080|2160)(-long)?\.mkv|control\.webm|compatible\.mkv)$/.test(path)
  if (!media && !/^\/[\w/-]+(?:\.[\w-]+)*\.(js|wasm|css)$/.test(path)) return {}
  const file = join(root, media ? '' : 'public', path)
  return { file, media, info: statSync(file, { throwIfNoEntry: false }) }
}

function serveFile(req, res) {
  const target = resolveFile(req.url)
  if (!target.info?.size) return res.writeHead(404).end()
  const {
    file,
    media,
    info: { size },
  } = target
  const range = byteRange(size, req.headers.range)
  if (!range)
    return res.writeHead(416, { 'Content-Range': 'bytes */' + size }).end()
  recordRequest(media, range)
  sendFile(req, res, file, media, size, range)
}

function recordRequest(media, { status, start, end }) {
  if (media) requests.push([status, start, end])
}

function sendFile(req, res, file, media, size, { start, end, status }) {
  if (status === 206)
    res.setHeader('Content-Range', 'bytes ' + start + '-' + end + '/' + size)
  res.writeHead(status, {
    'Cache-Control': media ? 'no-store' : 'max-age=3600',
    'Accept-Ranges': 'bytes',
    'Content-Length': end - start + 1,
    'Content-Type': mime.get(extname(file)),
  })
  if (req.method === 'HEAD') return res.end()
  const stream = createReadStream(file, { start, end })
  res.on('close', () => stream.destroy())
  stream.pipe(res)
}
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const origin = 'http://127.0.0.1:' + server.address().port
const browser = await chromium.launch({
  channel: 'chrome',
  args: [
    '--mute-audio',
    '--autoplay-policy=no-user-gesture-required',
    '--disable-background-networking',
  ],
})
const cdp = await browser.newBrowserCDPSession()
const { gpu } = await cdp.send('SystemInfo.getInfo')
console.log(
  JSON.stringify({
    version: browser.version(),
    decode: gpu.featureStatus.video_decode,
    gpu: gpu.auxAttributes.glRenderer,
  }),
)
async function resources() {
  const { processInfo } = await cdp.send('SystemInfo.getProcessInfo')
  const rss = processInfo.reduce((sum, p) => sum + residentKiB(p.id), 0)
  return { rss, cpu: new Map(processInfo.map((p) => [p.id, p.cpuTime])) }
}
function residentKiB(id) {
  try {
    const status = readFileSync('/proc/' + id + '/status', 'utf8')
    const rss = /VmRSS:\s+(\d+)/.exec(status)
    return rss ? Number(rss[1]) : 0
  } catch (e) {
    if (e.code !== 'ENOENT') throw e // A process may exit after the CDP snapshot.
    return 0
  }
}
function cpuDelta(before, after) {
  return [...after.cpu].reduce(
    (sum, [id, time]) => sum + time - (before.cpu.get(id) ?? 0),
    0,
  )
}

async function trial(context, player, path, seconds, phase) {
  const page = await context.newPage()
  requests = []
  let workers = 0
  page.on('worker', () => workers++)
  page.on('pageerror', (e) => console.error('page', e.name))
  page.on('response', (r) => {
    if (!r.ok()) console.error('http', r.status())
  })
  if (phase === 'shutdown') {
    const height = fixture(path).height
    await page.setViewportSize({ width: (height * 16) / 9, height })
  }
  await page.goto(origin)
  page.on('console', (msg) => {
    if (/^sample [\d. ]+$/.test(msg.text()))
      console.error(player, phase, msg.text(), loadavg()[0])
  })
  const load = loadavg()[0]
  const freeMiB = Math.round(freemem() / 1048576)
  const before = await resources()
  let peak = before.rss
  const poll = setInterval(async () => {
    peak = Math.max(peak, (await resources()).rss)
  }, 500)
  try {
    const result = await page.evaluate(play, {
      player,
      path,
      seconds,
      shutdown: phase === 'shutdown',
      cancel: phase === 'cancel',
    })
    clearInterval(poll)
    const after = await resources()
    const cpu = cpuDelta(before, after)
    await sleep(1000)
    console.log(
      JSON.stringify({
        ...result,
        phase,
        load,
        freeMiB,
        endLoad: loadavg()[0],
        cpu: +cpu.toFixed(2),
        peak: Math.max(peak, after.rss),
        workers,
        left: page.workers().length,
        requests: requests.length,
        first: requests[0],
        last: requests.at(-1),
      }),
    )
  } finally {
    clearInterval(poll)
    await page.close()
  }
}
try {
  const probe = await browser.newPage()
  await probe.goto(origin)
  console.log(
    await probe.evaluate(() =>
      JSON.stringify({
        isolated: crossOriginIsolated,
        codecs: ['hvc1.1.6.L120.B0', 'ac-3', 'avc1.640028'].map((c) =>
          MediaSource.isTypeSupported('video/mp4; codecs="' + c + '"'),
        ),
      }),
    ),
  )
  await probe.close()
  if (duration === 'controls') {
    const context = await browser.newContext()
    await trial(context, 'html', '/control.webm', 6, 'fallback')
    for (const player of ['playsvideo', 'shaka']) {
      await trial(context, player, '/compatible.mkv', 6, 'compatible')
      await trial(context, player, '/1080-long.mkv', 3, 'diagnostic')
    }
    for (const height of [1080, 2160]) {
      await trial(
        context,
        'libmedia',
        '/' + height + '-long.mkv',
        3,
        'shutdown',
      )
    }
    await context.close()
  } else
    for (const height of [1080, 2160]) {
      const order = height === 1080 ? players : players.toReversed()
      const contexts = new Map()
      for (const player of order) {
        const context = await browser.newContext()
        contexts.set(player, context)
        await trial(
          context,
          player,
          '/' + height + '-long.mkv',
          Number(duration),
          'cold',
        )
      }
      for (const player of order.toReversed()) {
        const context = contexts.get(player)
        if (duration === '600') {
          await trial(context, player, '/' + height + '-long.mkv', 600, 'warm')
          await trial(context, player, '/' + height + '-long.mkv', 3, 'distant')
          await trial(context, player, '/' + height + '.mkv', 6, 'control')
          await trial(context, player, '/' + height + '-long.mkv', 0, 'cancel')
        }
        await context.close()
      }
    }
} finally {
  await browser.close()
  server.close()
}
