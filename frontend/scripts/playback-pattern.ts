// Serve only the generated pattern, from memory, on loopback (#5567).
import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

function pattern() {
  const file = join(tmpdir(), 'finder-pattern-' + randomUUID() + '.mp4')
  try {
    execFileSync(
      'ffmpeg',
      [
        '-v',
        'error',
        '-f',
        'lavfi',
        '-i',
        'testsrc=size=1280x720:rate=12',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=440:sample_rate=48000',
        '-t',
        '615',
        '-threads',
        '3',
        '-c:v',
        'libx264',
        '-preset',
        'ultrafast',
        '-pix_fmt',
        'yuv420p',
        '-crf',
        '29',
        '-g',
        '24',
        '-c:a',
        'aac',
        '-metadata:s:a:0',
        'language=eng',
        '-movflags',
        '+faststart',
        file,
      ],
      { windowsHide: true },
    )
    return readFileSync(file)
  } finally {
    rmSync(file, { force: true })
  }
}

const clip = pattern()
function lastByte(value: string) {
  return Math.min(Number(value || clip.length - 1), clip.length - 1)
}

function requestedBytes(header?: string) {
  if (!header) return { start: 0, end: clip.length - 1, range: false }
  const range = /^bytes=(\d+)-(\d*)$/.exec(header)
  if (!range) return
  const start = Number(range[1])
  const end = lastByte(range[2])
  if (start <= end) return { start, end, range: true }
}

function headers(start: number, end: number, range: boolean) {
  return {
    'Content-Type': 'video/mp4',
    'Content-Length': end - start + 1,
    'Accept-Ranges': 'bytes',
    'Access-Control-Allow-Origin': '*',
    'Cache-Control': 'no-store',
    ...(range
      ? { 'Content-Range': 'bytes ' + start + '-' + end + '/' + clip.length }
      : {}),
  }
}

const server = createServer((request, response) => {
  if (request.url !== '/control.mp4') {
    response.writeHead(404).end()
    return
  }
  const bytes = requestedBytes(request.headers.range)
  if (!bytes) {
    response.writeHead(416, { 'Content-Range': 'bytes */' + clip.length }).end()
    return
  }
  const { start, end, range } = bytes
  response.writeHead(range ? 206 : 200, headers(start, end, range))
  response.end(clip.subarray(start, end + 1))
})
server.listen(0, '127.0.0.1', () => {
  const address = server.address()
  if (address && typeof address !== 'string')
    console.log(
      'E2E_CONTROL_PORT',
      address.port,
      'SHA256',
      createHash('sha256').update(clip).digest('hex'),
    )
})
setTimeout(() => server.close(), 3_600_000).unref()
