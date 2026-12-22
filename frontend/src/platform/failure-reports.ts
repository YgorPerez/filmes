// The Relatórios de falha on the server (#2923): `/api/falhas`, where every client sends them, and what Operações
// reads. The engine builds what is kept (`packages/engine/src/failures/`); this edge says who was watching, and never
// takes the Conta from the body. Server only.
import {
  failureReport,
  failureReports,
  keepFailureReport,
} from '@filmes/engine'
import { torrentOfFile } from '../../server/playback-file'
import { invalid, reply, unavailable } from './app-reply'
import { appEngine, logEngineError } from './engine'
import { identity } from './form-post'
import { casaWatchers } from './households'
import { object } from './is-object'
import { fromThisSite, serverEnv } from './server-env'

/** A report is small: 40 steps and a file's name. */
const MAX_BYTES = 32_768

/** Whether a client may send on its own what failed. Asked again as each
 * report arrives. */
const automatic = () => serverEnv().FILMES_FAILURE_REPORTS === 'on'

async function bodyOf(request: Request) {
  if (Number(request.headers.get('content-length')) > MAX_BYTES) return null
  const text = await request.text()
  if (Buffer.byteLength(text) > MAX_BYTES) return null
  try {
    const body: unknown = JSON.parse(text)
    return object(body) ? body : null
  } catch {
    return null
  }
}

/** The torrent the file's opaque id stands for: a browser never sees it. */
function withTorrent(report: unknown) {
  if (!object(report) || !object(report.file)) return report
  const { id } = report.file
  const torrent = typeof id === 'string' ? torrentOfFile(id) : undefined
  return torrent ? { ...report, file: { ...report.file, ...torrent } } : report
}

/** `GET`: whether an automatic report may leave. `POST`: one report, with
 * who was watching (`watchers`) beside it (`report`). */
export async function serveFailureReports(request: Request) {
  if (request.method === 'GET') return reply({ automatic: automatic() })
  const { owner, origin } = await identity(request)
  // A device's token has no reader here yet (#2930): without one, its
  // report would be kept as a stranger's.
  if (request.headers.has('authorization'))
    return reply({ error: 'unauthorized' }, 401)
  if (!fromThisSite(request, origin)) return reply({}, 403)
  if (!automatic()) return reply({ error: 'reports_off' }, 403)
  const body = await bodyOf(request)
  if (!body) return invalid()
  const said = Array.isArray(body.watchers)
    ? body.watchers
        .slice(0, 20)
        .filter(
          (w): w is string =>
            typeof w === 'string' && /^[a-z\d-]{1,100}$/.test(w),
        )
    : []
  const kept = await appEngine().run(
    keepFailureReport({
      // On her own login, whoever else she names only matters if a child.
      watchers: owner
        ? [owner.person, ...said]
        : await casaWatchers(request, said),
      report: withTorrent(body.report),
    }),
    owner ? { owner: owner.person } : undefined,
  )
  if (kept.exitCode === 0) return new Response(null, { status: 204 })
  if (kept.output.error.code === 'invalid_usage') return invalid()
  logEngineError(kept)
  return unavailable()
}

/** The newest reports for Operações; null when the engine could not say. */
export async function appFailureReports() {
  const read = await appEngine().run(failureReports)
  if (read.exitCode === 0) return read.output
  logEngineError(read)
  return null
}

/** One report for Operações; null when there is none by that number. */
export async function appFailureReport(id: number) {
  const read = await appEngine().run(failureReport(id))
  if (read.exitCode === 0) return read.output
  logEngineError(read)
  return null
}
