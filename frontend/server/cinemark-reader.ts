import { createServer, type IncomingMessage } from 'node:http'
import { rmSync } from 'node:fs'
import { readMap } from './cinemark-browser.ts'
import type { ExpectedShowtime } from './cinemark-map.ts'

async function showtime(request: IncomingMessage) {
  let body = ''
  request.setEncoding('utf8')
  for await (const part of request) {
    body += part
    if (body.length > 4096) throw new RangeError()
  }
  return JSON.parse(body) as ExpectedShowtime
}

const reasons = new Set([
  'identity',
  'timeout',
  'redirect',
  'navigation',
  'invalid showtime',
  'screen',
  'geometry',
  'orientation',
  'columns',
  'row',
  'duplicate',
  'toggle',
  'legend',
  'already numbered',
  'ambiguous page',
  'ambiguous symbol',
  'hidden cell',
  'unlabeled row',
  'date',
  'unsafe address',
  'socket',
])

export function failureReason(error: unknown) {
  if (!(error instanceof Error)) return 'unknown'
  if (reasons.has(error.message)) return error.message
  if (error.name === 'TimeoutError') return 'timeout'
  if (error.name === 'AbortError') return 'aborted'
  if (error instanceof RangeError || error instanceof SyntaxError)
    return 'invalid request'
  return 'unknown'
}

// A private socket mounted only into the app and this container. There is
// no listener on the network and no queue behind the active browsers.
export function createReader(
  read: (item: ExpectedShowtime) => ReturnType<typeof readMap>,
) {
  let active = 0
  const server = createServer(
    { requestTimeout: 3000, headersTimeout: 3000 },
    async (req, res) => {
      if (req.method !== 'POST' || req.url !== '/') {
        res.writeHead(400).end()
        return
      }
      if (active >= 2) {
        res.writeHead(429).end()
        return
      }
      active++
      try {
        const result = await read(await showtime(req))
        res
          .writeHead(200, { 'Content-Type': 'application/json' })
          .end(JSON.stringify(result))
      } catch (error) {
        const reason = failureReason(error)
        console.warn('Cinema read failed', reason)
        const temporary = ['timeout', 'aborted', 'socket'].includes(reason)
        res.writeHead(temporary ? 503 : 502).end()
      } finally {
        active--
      }
    },
  )
  server.maxConnections = 8
  return server
}

if (import.meta.main) {
  const socket = '/run/cinemark/reader.sock'
  rmSync(socket, { force: true })
  createReader(readMap).listen(socket)
}
