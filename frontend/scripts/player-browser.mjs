import { loadavg, freemem } from 'node:os'
import { createHash } from 'node:crypto'
import { fixture } from './player-pilot.ts'
import { once } from 'node:events'
import { createReadStream, readFileSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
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
let requests
const server = createServer((req, res) => {
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin')
  res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp')
  const path = req.url
  if (path === '/') {
    res.setHeader('Content-Type', 'text/html')
    return res.end(
      '<meta charset=utf-8><video></video><div style="position:relative;width:960px;height:540px"></div>',
    )
  }
  const media =
    /^\/(?:(1080|2160)(-long)?\.mkv|control\.webm|compatible\.mkv)$/.test(path)
  if (!media && !/^\/[\w/-]+(?:\.[\w-]+)*\.(js|wasm|css)$/.test(path))
    return res.writeHead(404).end()
  const file = join(root, media ? '' : 'public', path)
  const size = statSync(file, { throwIfNoEntry: false })?.size
  if (!size) return res.writeHead(404).end()
  const match = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '')
  const start = Number(match?.[1] ?? 0)
  const end = Math.min(Number(match?.[2] || size - 1), size - 1)
  if (start > end)
    return res.writeHead(416, { 'Content-Range': 'bytes */' + size }).end()
  if (match)
    res.setHeader('Content-Range', 'bytes ' + start + '-' + end + '/' + size)
  if (media) requests.push([match ? 206 : 200, start, end])
  res.writeHead(match ? 206 : 200, {
    'Cache-Control': media ? 'no-store' : 'max-age=3600',
    'Accept-Ranges': 'bytes',
    'Content-Length': end - start + 1,
    'Content-Type': media
      ? path.endsWith('mkv')
        ? 'video/x-matroska'
        : 'video/webm'
      : path.endsWith('css')
        ? 'text/css'
        : path.endsWith('wasm')
          ? 'application/wasm'
          : 'text/javascript',
  })
  if (req.method === 'HEAD') return res.end()
  const stream = createReadStream(file, { start, end })
  res.on('close', () => stream.destroy())
  stream.pipe(res)
})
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
  let rss = 0
  for (const p of processInfo) {
    try {
      rss += Number(
        /VmRSS:\s+(\d+)/.exec(
          readFileSync('/proc/' + p.id + '/status', 'utf8'),
        )?.[1] ?? 0,
      )
    } catch (e) {
      if (e.code !== 'ENOENT') throw e // A process may exit after the CDP snapshot.
    }
  }
  return { rss, cpu: new Map(processInfo.map((p) => [p.id, p.cpuTime])) }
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
    const cpu = [...after.cpu].reduce(
      (sum, [id, time]) => sum + time - (before.cpu.get(id) ?? 0),
      0,
    )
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
