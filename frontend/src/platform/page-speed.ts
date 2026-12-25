import { keepPageSpeed } from '@filmes/engine'
import { invalid, reply, unavailable } from './app-reply'
import { appEngine, logEngineError } from './engine'
import { bodyOf } from './operations'
import { clientNetworkHash } from './owners'
import { fromThisSite, serverEnv } from './server-env'

// `/api/velocidade` (#3484), where the site says how fast the page a browser loaded was (`ui/page-speed.ts`). It never
// looks at who is logged in, and the engine keeps only counts (`packages/engine/src/speed/`). What it refuses is in the
// server's log by its status; Nginx writes no line of it, which would have the address (`nginx/filmes.conf`).

const ADDRESS = '/api/velocidade'

/** The four facts take some 70 bytes. */
const MAX_BYTES = 200

const HOUR = 3_600_000

/** A page a minute, for a whole hour. */
const MAX_PER_HOUR = 60

/** What each source sent this hour, by the hash of its network, in memory
 * only: an hour after the first of them, all are forgotten at once, also when
 * nobody else sends. */
const sources = new Map<string, number>()

function overLimit(source: string) {
  if (sources.size === 0) setTimeout(() => sources.clear(), HOUR).unref?.()
  const sent = (sources.get(source) ?? 0) + 1
  sources.set(source, sent)
  return sent > MAX_PER_HOUR
}

async function servePageSpeed(request: Request) {
  if (!fromThisSite(request, serverEnv().APP_ORIGIN)) return reply({}, 403)
  if (overLimit(clientNetworkHash(request)))
    return reply({ error: 'busy' }, 429)
  const kept = await appEngine().run(
    keepPageSpeed(await bodyOf(request, MAX_BYTES)),
  )
  if (kept.exitCode === 0) return new Response(null, { status: 204 })
  if (kept.output.error.code === 'invalid_usage') return invalid()
  logEngineError(kept)
  return unavailable()
}

/** The same as one of the server's own routes: null for any other address. */
export const handlePageSpeed = (request: Request) =>
  new URL(request.url).pathname === ADDRESS && request.method === 'POST'
    ? servePageSpeed(request)
    : null
