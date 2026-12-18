import {
  tvSessionRead,
  tvSessions,
  type Engine,
  type Outcome,
} from '@filmes/engine'
import type { SessionView } from '@filmes/finder/session-view'
import { serverEnv } from './server-env'
import { joinCodeFor, signedSessionLink } from './session-link'
import { sessionView } from './session-view'

// The Sessões of a Casa on its TV and phone (#2156): `POST /api/tv/sessoes`
// lists the open ones, `POST /api/tv/sessao-ler` returns one as the Sessão's
// view model, the same the web's Cartaz reads, for the Casa (no Evidence).
// A device that sends the `revision` it has gets `{same: true}` while
// nothing changed: it asks again every few seconds while the Sessão is on
// its screen.

/** The Link da Sessão and its Código, which the TV shows as a QR. */
async function inviteOf(engine: Engine, session: string) {
  const { APP_ORIGIN, AUTH_DATABASE_PATH } = serverEnv()
  const url = signedSessionLink(session, AUTH_DATABASE_PATH, APP_ORIGIN)
  if (!url) return null
  const code = await joinCodeFor(session, engine)
  return code ? { url, code } : null
}

/** `sessao-ler`: the Sessão `session` for the device `token`. */
export async function deviceSessionRead(
  engine: Engine,
  token: string,
  session: string,
  revision?: string,
): Promise<Outcome<SessionView | { same: true }>> {
  const read = await engine.run(tvSessionRead(token, session))
  if (read.exitCode !== 0) return read
  const { billboard, waiting, date, mine } = read.output
  const open = billboard.open && !billboard.tonight?.confirmed
  const view = await sessionView(
    engine,
    {
      billboard,
      waiting,
      date,
      invite: open ? await inviteOf(engine, session) : null,
      canConfirm: mine,
    },
    { kind: 'casa' },
  )
  return {
    exitCode: 0,
    output: view.revision === revision ? { same: true } : view,
  }
}

/** `sessoes`: the open Sessões of the device's Casa. */
export const deviceSessions = (engine: Engine, token: string) =>
  engine.run(tvSessions(token))
