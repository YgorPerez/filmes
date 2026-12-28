import { request } from 'node:http'
import type { ExpectedShowtime } from '../../server/cinemark-map'

class ReaderUnavailable extends Error {}

export function temporaryFailure(error: unknown) {
  if (!(error instanceof Error)) return null
  if (error instanceof ReaderUnavailable) return 'reader unavailable'
  if (error.name === 'TimeoutError' || error.name === 'AbortError')
    return error.name
  const code = 'code' in error ? error.code : undefined
  return code === 'ECONNREFUSED' ||
    code === 'ECONNRESET' ||
    code === 'ETIMEDOUT'
    ? code
    : null
}

type Reader = (
  expected: ExpectedShowtime,
  deadline: AbortSignal,
) => Promise<unknown>

const offline = process.env.FILMES_GRAVACOES
  ? (globalThis as { offlineCinemark?: Reader }).offlineCinemark
  : undefined

// Only the internal socket shared with the isolated reader. No app headers,
// cookies, account or search parameters accompany a public showtime.
function ask(expected: ExpectedShowtime, signal: AbortSignal) {
  return new Promise<unknown>((resolve, reject) => {
    const req = request(
      { socketPath: '/run/cinemark/reader.sock', method: 'POST', signal },
      (res) => {
        let body = ''
        res.setEncoding('utf8')
        res.on('error', reject)
        res.on('data', (chunk: string) => {
          body += chunk
          if (body.length > 512_000) res.destroy(new RangeError())
        })
        res.on('end', () => {
          if (res.statusCode !== 200) {
            console.warn('Cinema reader status', res.statusCode)
            // Redeploy the isolated reader for distinct temporary errors.
            // Older readers use 502 for both timeouts and invalid maps.
            if (res.statusCode === 429 || res.statusCode === 503)
              reject(new ReaderUnavailable())
            else resolve(null)
            return
          }
          try {
            resolve(JSON.parse(body))
          } catch (error) {
            reject(error)
          }
        })
      },
    )
    req.on('error', reject)
    req.end(JSON.stringify(expected))
  })
}

export const cinemark = process.env.FILMES_GRAVACOES
  ? offline
  : process.env.FILMES_CINEMARK === '1'
    ? ask
    : undefined
