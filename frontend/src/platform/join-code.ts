import type { JoinCodeCommand } from '#/content/link-input'
import { type Result, destination, rejected } from './form-post'
// "Tenho um código" (#646): `POST /participar/codigo` with the Session's
// six characters. An open Session's code goes to its Link da Sessão,
// signed as the Dono's QR is; a told one, or none, back to the field,
// saying so. Five wrong codes from one address in a minute make it wait a
// minute. No login: the link it leads to needs none. Server only.

import { sessionByCode, type Engine, type JoinCodeMatch } from '@filmes/engine'
import { joinCodeRefusedPath } from '#/content/join-code'
import { appEngine, logEngineError } from './engine'
import { attemptLimit, type AttemptLimit } from './attempt-limit'
import { fromThisSite } from './same-site'
import { serverEnv } from './server-env'
import { signedSessionLink } from './session-link'

const MINUTE = 60_000

/** The brake of the app's process. */
const APP_LIMIT = attemptLimit({ max: 5, windowMs: MINUTE, waitMs: MINUTE })

/** Who is typing: the address nginx saw, the last of `X-Forwarded-For`
 * (it appends the client's to what she sent; behind Cloudflare, the
 * visitor's, from `CF-Connecting-IP`: `nginx/cloudflare-ips.conf`). */
function clientOf(request: JoinCodeCommand): string {
  const forwarded = request.headers.get('x-forwarded-for')
  return forwarded?.split(',').at(-1)?.trim() || 'direct'
}

export async function joinCodeAction(
  request: JoinCodeCommand,
  engine: Engine,
  database: string,
  origin: string | undefined,
  limit: AttemptLimit,
  now: number,
): Promise<Result> {
  if (!fromThisSite(request, origin)) return rejected('Origem recusada', 403)
  const client = clientOf(request)
  const waiting = () => {
    const left = limit.waitLeft(client, now)
    return left > 0
      ? destination(joinCodeRefusedPath('espera', Math.ceil(left / 1000)))
      : null
  }
  const before = waiting()
  if (before) return before
  const typed = request.data.code?.trim() ?? ''
  const found = await engine.run(sessionByCode(typed))
  if (found.exitCode !== 0) logEngineError(found)
  const match: JoinCodeMatch =
    found.exitCode === 0 ? found.output : { status: 'unknown' }
  const link =
    match.status === 'open'
      ? signedSessionLink(match.session, database, origin)
      : null
  if (link !== null) {
    const { pathname, search } = new URL(link)
    return destination(`${pathname}${search}`)
  }
  limit.wrong(client, now)
  // The wrong code that starts the wait says so at once (#1425), not a
  // sixth try later.
  return (
    waiting() ??
    destination(
      joinCodeRefusedPath(match.status === 'told' ? 'contada' : 'inexistente'),
    )
  )
}

/** The route's handler, for the app. */
export const serveJoinCode = (request: JoinCodeCommand) => {
  const { AUTH_DATABASE_PATH, APP_ORIGIN } = serverEnv()
  return joinCodeAction(
    request,
    appEngine(),
    AUTH_DATABASE_PATH,
    APP_ORIGIN,
    APP_LIMIT,
    Date.now(),
  )
}
