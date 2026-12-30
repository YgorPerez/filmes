import { byteRange } from './player-range.ts'
// Opt-in #5575 experiment. Run with node, a fixture directory and the UMD core directory.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { chromium } from '@playwright/test'
import { runPilot } from './wasm-pilot.ts'

const [, , fixtures, core] = process.argv
const assets = new Map([
  ['/worker.js', readFileSync(new URL('./wasm-worker.js', import.meta.url))],
  ['/ffmpeg-core.js', readFileSync(join(core, 'ffmpeg-core.js'))],
  ['/ffmpeg-core.wasm', readFileSync(join(core, 'ffmpeg-core.wasm'))],
])

function cpuDelta(before, after) {
  let seconds = 0
  for (const [id, value] of after) seconds += value - (before.get(id) ?? 0)
  return seconds
}

async function compare(browser, height) {
  const control = height === 'control'
  const media = readFileSync(
    join(fixtures, control ? 'control.webm' : height + '.mkv'),
  )
  const requests = []
  const pages = new Set(['/', '/plain'])
  const server = createServer((req, res) => {
    const path = req.url
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    if (pages.has(path)) {
      return servePage(path, res)
    }
    const asset = assets.get(path)
    if (asset) {
      return serveAsset(path, res, asset)
    }
    if (path !== '/fixture') return res.writeHead(404).end()
    serveFixture(req, res)
  })

  function serveAsset(path, res, asset) {
    res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp')
    res.setHeader(
      'Content-Type',
      path.endsWith('.wasm') ? 'application/wasm' : 'text/javascript',
    )
    return res.end(asset)
  }

  function servePage(path, res) {
    if (path === '/') {
      res.setHeader('Cross-Origin-Opener-Policy', 'same-origin')
      res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp')
    }
    res.setHeader('Content-Type', 'text/html')
    return res.end('<video muted playsinline></video>')
  }

  function serveFixture(req, res) {
    const range = byteRange(media.length, req.headers.range)
    if (!range) return res.writeHead(416).end()
    const { status, start: first, end: last } = range
    requests.push([first, last])
    if (status === 206)
      res.setHeader('Content-Range', `bytes ${first}-${last}/${media.length}`)
    res.writeHead(status, {
      'Accept-Ranges': 'bytes',
      'Content-Type': control ? 'video/webm' : 'video/x-matroska',
      'Content-Length': last - first + 1,
    })
    res.end(media.subarray(first, last + 1))
  }
  server.listen(0, '127.0.0.1')
  const [, cdp] = await Promise.all([
    once(server, 'listening'),
    browser.newBrowserCDPSession(),
  ])
  const origin = 'http://127.0.0.1:' + server.address().port
  async function cpu() {
    const { processInfo } = await cdp.send('SystemInfo.getProcessInfo')
    return new Map(processInfo.map((p) => [p.id, p.cpuTime]))
  }

  // Sampling must bracket the attempt, including cancellation and fallback.
  async function measureCpu(attempt) {
    const before = await cpu()
    return attempt().then(async (result) => ({
      result,
      cpuSeconds: cpuDelta(before, await cpu()),
    }))
  }

  function verify(outcome, cancel) {
    if (control) assert.equal(outcome, true)
    if (cancel) assert.equal(outcome, 'cancelled')
  }

  async function verifyWorkers(page, support, workers) {
    if (!support.isolated || !support.wasm) assert.equal(workers, 0)
    await Promise.all(
      page
        .workers()
        .map((worker) => worker.waitForEvent('close', { timeout: 3000 })),
    )
    assert.equal(page.workers().length, 0)
  }

  async function sample(path, start, cancel = false) {
    const page = await browser.newPage()
    try {
      if (control && path === '/') {
        await page.addInitScript(() =>
          Reflect.deleteProperty(globalThis, 'WebAssembly'),
        )
      }
      await page.goto(origin + path)
      const support = await page.evaluate(() => ({
        isolated: crossOriginIsolated,
        wasm: typeof WebAssembly === 'object',
      }))
      let workers = 0
      page.on('worker', () => workers++)
      const outcome = await runPilot(support, async (mode) => {
        requests.length = 0
        const { result, cpuSeconds } = await measureCpu(() =>
          page.evaluate(
            async ({ mode, start, cancel }) => {
              const video = document.querySelector('video')
              const began = performance.now()
              let worker
              let blob
              let timer
              const stats = {}
              try {
                return await new Promise((resolve) => {
                  function finish(reason) {
                    resolve({
                      ...stats,
                      reason,
                      elapsedMs: performance.now() - began,
                      time: video.currentTime,
                      audioBytes: video.webkitAudioDecodedByteCount,
                      width: video.videoWidth,
                    })
                  }
                  timer = setTimeout(() => finish('timeout'), 25000)
                  video.onerror = () => finish('media-' + video.error.code)
                  function play(url) {
                    video.src = url
                    if (mode === 'html') video.currentTime = start
                    let first
                    function frame(_, info) {
                      first ??= info.mediaTime
                      if (
                        info.mediaTime > first &&
                        video.webkitAudioDecodedByteCount > 0
                      ) {
                        finish('motion-and-decoded-audio')
                      } else video.requestVideoFrameCallback(frame)
                    }
                    video.requestVideoFrameCallback(frame)
                    video.onended = () => finish('ended')
                    video.play().catch((error) => finish(error.name))
                  }
                  if (mode === 'html') return play('/fixture')
                  worker = new Worker('/worker.js')
                  worker.onerror = () => finish('worker-error')
                  worker.onmessage = ({ data }) => {
                    if (data.converting) {
                      if (cancel) finish('cancelled')
                      return
                    }
                    const { bytes, ...metrics } = data
                    Object.assign(stats, metrics, { output: bytes.length })
                    if (!bytes.length) return finish('no-output')
                    blob = URL.createObjectURL(
                      new Blob([bytes], { type: 'video/webm' }),
                    )
                    play(blob)
                  }
                  worker.postMessage(start)
                })
              } finally {
                clearTimeout(timer)
                worker?.terminate()
                video.pause()
                video.removeAttribute('src')
                video.load()
                if (blob) URL.revokeObjectURL(blob)
              }
            },
            { mode, start, cancel },
          ),
        )
        console.log(
          JSON.stringify({
            height,
            mode,
            start,
            size: media.length,
            requests,
            cpuSeconds,
            ...result,
          }),
        )
        if (mode === 'wasm') assert.deepEqual(requests, [[0, 2097151]])
        if (result.reason === 'cancelled') return 'cancelled'
        return result.reason === 'motion-and-decoded-audio'
      })
      verify(outcome, cancel)
      await verifyWorkers(page, support, workers)
    } finally {
      await page.close()
    }
  }

  try {
    if (control) {
      await sample('/plain', 0)
      await sample('/', 10)
      return
    }
    await sample('/plain', 0)
    await sample('/plain', 10)
    await sample('/', 0)
    await sample('/', 10)
    await sample('/', 0, true)
  } finally {
    await cdp.detach()
    server.close()
  }
}

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM })
try {
  console.log(browser.version())
  for (const height of ['control', 1080, 2160]) await compare(browser, height)
} finally {
  await browser.close()
}
