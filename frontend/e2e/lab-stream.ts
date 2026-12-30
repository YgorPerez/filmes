import { once } from 'node:events'
import { createReadStream, statSync } from 'node:fs'
import { createServer, type ServerResponse } from 'node:http'
import { performance } from 'node:perf_hooks'
import { promisify } from 'node:util'
import { setTimeout as delay } from 'node:timers/promises'

type Media = 'vod' | 'segment'

/** Offsets count bytes in this response, including when starting at a seek.
 * Attempts count successful GET requests per media kind, starting at one. */
type Step = {
  afterBytes: number
  stallMs?: number
  bytesPerSecond?: number
  disconnect?: boolean
}

type LabStream = {
  vod: { path: string; contentType: string }
  live: { init: string; segments: string[]; seconds: number; window: number }
  script?: (media: Media, attempt: number) => Step[]
  now?: () => number
  wait?: (ms: number, signal: AbortSignal) => Promise<void>
}

function playlist(
  first: number,
  { seconds, window, segments }: LabStream['live'],
) {
  const lines = [
    '#EXTM3U',
    '#EXT-X-VERSION:7',
    `#EXT-X-TARGETDURATION:${Math.ceil(seconds)}`,
    `#EXT-X-MEDIA-SEQUENCE:${first}`,
    `#EXT-X-DISCONTINUITY-SEQUENCE:${Math.floor(first / segments.length)}`,
    '#EXT-X-MAP:URI="init.mp4"',
  ]
  for (let i = first; i < first + window; i++) {
    // The decode timestamps restart whenever the offline clip repeats.
    if (i > first && i % segments.length === 0)
      lines.push('#EXT-X-DISCONTINUITY')
    lines.push(`#EXTINF:${seconds},`, `${i}.m4s`)
  }
  return lines.join('\n') + '\n'
}

function byteRange(size: number, range?: string) {
  if (!range) return { start: 0, end: size - 1 }
  const match = /^bytes=(\d*)-(\d*)$/i.exec(range)
  if (!match) return
  const [, from, to] = match
  const start = from ? Number(from) : Math.max(0, size - Number(to))
  const end = from && to ? Math.min(size - 1, Number(to)) : size - 1
  if (start <= end) return { start, end }
}

const sleep = (ms: number, signal: AbortSignal) =>
  delay<void>(ms, undefined, { signal })

async function transfer(
  response: ServerResponse,
  source: AsyncIterable<Buffer>,
  steps: Step[],
  signal: AbortSignal,
  wait = sleep,
) {
  const write = promisify(
    (chunk: Buffer, done: (error?: Error | null) => void) =>
      response.write(chunk, done),
  )
  let sent = 0
  let rate = 0
  let index = 0
  for await (const chunk of source) {
    let offset = 0
    while (offset < chunk.length) {
      const step = steps[index]
      if (step && !Number.isSafeInteger(step.afterBytes))
        throw new RangeError('Invalid script offset')
      if (step && step.afterBytes <= sent) {
        index++
        if (step.stallMs) await wait(step.stallMs, signal)
        if (step.disconnect) {
          console.info('Lab stream scripted disconnect')
          response.destroy()
          return
        }
        rate = step.bytesPerSecond ?? rate
        if (rate < 0 || !Number.isFinite(rate))
          throw new RangeError('Invalid bandwidth')
        continue
      }
      // Bound the first-byte delay to one pacing interval even for slow links.
      const length = Math.min(
        chunk.length - offset,
        step ? step.afterBytes - sent : Infinity,
        rate ? Math.max(1, Math.ceil(rate / 10)) : Infinity,
      )
      if (rate) await wait((1000 * length) / rate, signal)
      await write(chunk.subarray(offset, offset + length))
      offset += length
      sent += length
    }
  }
  response.end()
}

function file(path: string, contentType: string) {
  const { size } = statSync(path)
  if (!size) throw new RangeError('Empty lab asset')
  return { path, contentType, size }
}

function fail(response: ServerResponse, status: number) {
  response.writeHead(status).end()
}

/** Serve a prefilled live window and a seekable file from the local library. */
export async function startLabStream(options: LabStream) {
  const { live, now = () => performance.now() } = options
  if (
    !live.segments.length ||
    !Number.isInteger(live.window) ||
    live.window < 3 ||
    !Number.isFinite(live.seconds) ||
    live.seconds <= 0
  )
    throw new RangeError('Invalid live window')
  const vod = file(options.vod.path, options.vod.contentType)
  const init = file(live.init, 'video/mp4')
  const segments = live.segments.map((path) => file(path, 'video/iso.segment'))
  const attempts = { vod: 0, segment: 0 }
  const started = now()
  const server = createServer((request, response) => {
    response.setHeader('Access-Control-Allow-Origin', '*')
    response.setHeader(
      'Access-Control-Expose-Headers',
      'Content-Range, Accept-Ranges',
    )
    response.setHeader('Cache-Control', 'no-store')
    if (request.method !== 'GET' && request.method !== 'HEAD')
      return fail(response, 405)
    const head = request.method === 'HEAD'
    const path = request.url?.split('?')[0] ?? ''
    const first = Math.floor((now() - started) / (1000 * live.seconds))
    if (path === '/live.m3u8') {
      response.setHeader('Content-Type', 'application/vnd.apple.mpegurl')
      response.end(playlist(first, live))
      return
    }
    const sequence = Number(/^\/(\d+)\.m4s$/.exec(path)?.[1])
    const isVod = path === '/vod'
    const isInit = path === '/init.mp4'
    // Retain the previous window for in-flight playlist requests.
    if (!isVod && !isInit) {
      if (!Number.isSafeInteger(sequence) || sequence >= first + live.window)
        return fail(response, 404)
      if (sequence < first - live.window) return fail(response, 410)
    }
    const asset = isVod
      ? vod
      : isInit
        ? init
        : segments[sequence % segments.length]
    const range = request.headers.range
    const part = byteRange(asset.size, range)
    response.setHeader('Accept-Ranges', 'bytes')
    if (!part) {
      response.setHeader('Content-Range', `bytes */${asset.size}`)
      return fail(response, 416)
    }
    const { start, end } = part
    if (range)
      response.setHeader('Content-Range', `bytes ${start}-${end}/${asset.size}`)
    response.writeHead(range ? 206 : 200, {
      'Content-Type': asset.contentType,
      'Content-Length': end - start + 1,
    })
    if (head) {
      response.end()
      return
    }
    const media = isVod ? 'vod' : 'segment'
    const steps = isInit
      ? []
      : (options.script?.(media, ++attempts[media]) ?? [])
    const controller = new AbortController()
    response.on('close', () => {
      if (!response.writableFinished) controller.abort()
    })
    response.flushHeaders()
    const { signal } = controller
    void transfer(
      response,
      createReadStream(asset.path, { ...part, signal }),
      steps,
      signal,
      options.wait,
    ).catch((error: unknown) => {
      const reason = error instanceof Error ? error.name : 'unknown'
      console.info('Lab stream ended', reason)
      response.destroy()
    })
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string')
    throw new Error('Missing lab port')
  const origin = `http://127.0.0.1:${address.port}`
  return {
    vod: origin + '/vod',
    live: origin + '/live.m3u8',
    async close() {
      const closed = once(server, 'close')
      server.close()
      server.closeAllConnections()
      await closed
    },
  }
}
