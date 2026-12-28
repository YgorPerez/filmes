import { request } from 'node:http'
import type { ExpectedShowtime } from '../../server/cinemark-map'

type Reader = (
  expected: ExpectedShowtime,
  deadline: AbortSignal,
) => Promise<unknown>

const offline = process.env.FILMES_GRAVACOES
  ? (globalThis as { offlineCinemark?: Reader }).offlineCinemark
  : undefined

// Only the internal socket shared with the isolated reader. No app headers,
// cookies, account or search parameters accompany a public showtime.
function ask(expected: ExpectedShowtime, deadline: AbortSignal) {
  return new Promise<unknown>((resolve, reject) => {
    const signal = AbortSignal.any([deadline, AbortSignal.timeout(16_000)])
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
            resolve(null)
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
