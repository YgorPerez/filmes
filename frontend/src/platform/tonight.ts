// Hoje é este (#398): the Cartaz's Confirmar posts tonight's film (`filme`)
// to `/sessoes/<id>/hoje`, which records it as the logged-in Dono
// (`confirmTonight`): the Votos close and "Contar como foi" starts with
// it. Back to the Session's page with what happened. Only a Dono, and only
// a form of this site. Server only.

import { confirmTonight, type Engine, type ErrorOutput } from '@filmes/engine'
import type { ReplyRefusal } from '#/content/billboard-reply'
import { sessionPath } from '#/content/session-paths'
import { appEngine } from './engine'
import { logEngineError } from './engine-log'
import { appPoster, failureOf, formPoster, seeOther } from './form-post'

export async function tonightAction(
  request: Request,
  owner: { readonly person: string } | null,
  id: string,
  engine: Engine,
  origin: string | undefined,
): Promise<Response> {
  const poster = formPoster(request, owner, origin)
  if (poster instanceof Response) return poster
  const page = sessionPath(id)
  const film = (await request.formData()).get('filme')
  if (typeof film !== 'string' || !/^tt\d+$/u.test(film))
    return seeOther(`${page}?erro=hoje`)
  const done = await engine.run(confirmTonight({ session: id, film }), {
    owner: poster.person,
  })
  if (done.exitCode === 0) return seeOther(`${page}?feito=hoje`)
  return seeOther(`${page}?erro=${refusalOf(done)}`)
}

/** Why Confirmar was refused. */
function refusalOf(outcome: { output: ErrorOutput }): ReplyRefusal {
  const { code, reason } = outcome.output.error
  if (code === 'closed_session') return 'fechada'
  if (reason === 'not_attending') return 'hoje-presente'
  if (code === 'invalid_usage') return 'hoje'
  logEngineError(outcome)
  return failureOf(outcome)
}

/** The Confirmar's route for the app. */
export const serveTonight = (request: Request, id: string) => {
  const { owner, origin } = appPoster(request)
  return tonightAction(request, owner, id, appEngine(), origin)
}
