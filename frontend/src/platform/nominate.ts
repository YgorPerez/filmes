// The Indicação on the Link da Sessão (#506): any Presente, the Dono too
// (by her login, from her Cartaz), searches the Catálogo and nominates a
// film. The engine redoes the Session with it after the films of the
// screen (`nominateFilm`), or refuses it with the reason, which the page
// shows. One Session's Votos, nominations and redos run one at a time.
//
// Every post revalidates the link (`resolveSessionLink`) and takes the
// Session and the Presente from it, never from the form, and only takes a
// form of this site. Server only.

import { nominateFilm, type Engine } from '@filmes/engine'
import { field } from '#/content/form-fields'
import { nominatePath } from '#/content/nominate-address'
import {
  sessionLinkPath,
  sessionLinkSearch,
} from '#/content/session-link-address'
import { catalogSearch, type SearchAnswer } from './catalog-search'
import { appEngine, logEngineError } from './engine'
import { appPoster, seeOther } from './form-post'
import { fromThisSite } from './same-site'
import { serverEnv } from './server-env'
import { resolveSessionLink } from './session-link'
import { oneAtATime } from './session-votes'

/** The film search of the page, for a link that still opens with a
 * Presente chosen; null with no search or no such link. */
export async function nominateAnswer(
  search: Record<string, unknown> & { buscar?: string | undefined },
  engine: Engine,
  database: string,
  viewer: string | null,
): Promise<SearchAnswer | null> {
  if (search.buscar === undefined) return null
  const link = await resolveSessionLink(
    sessionLinkSearch(search),
    engine,
    database,
    viewer,
  )
  if (!link?.selected) return null
  return catalogSearch(engine.run, search.buscar, 'films')
}

/** `POST /participar/indicar/enviar`: nominates the form's `filme` for
 * the chosen Presente, and goes to the link's film list; back to the page
 * with `recusa` (the engine's reason) when the film does not pass, or
 * `erro=1` when it failed. A link that no longer opens goes to
 * `/participar`. */
export async function nominateAction(
  request: Request,
  engine: Engine,
  database: string,
  origin: string | undefined,
  viewer: string | null,
): Promise<Response> {
  if (!fromThisSite(request, origin))
    return new Response('Origem recusada', { status: 403 })
  const form = await request.formData()
  const search = sessionLinkSearch({
    sessao: field(form, 'sessao'),
    chave: field(form, 'chave'),
    presente: field(form, 'presente'),
  })
  const film = field(form, 'filme')
  return oneAtATime(search.sessao ?? '', async () => {
    const link = await resolveSessionLink(search, engine, database, viewer)
    if (!link?.selected || !search.chave) return seeOther('/participar')
    const { person } = link.selected
    const page = nominatePath(link.session, search.chave, person)
    if (!film || !/^tt\d+$/.test(film)) return seeOther(`${page}&erro=1`)
    const done = await engine.run(
      nominateFilm({ session: link.session, person, film }),
    )
    if (done.exitCode === 0)
      return seeOther(sessionLinkPath(link.session, search.chave, person))
    const { reason, message } = done.output.error
    if (reason === 'nomination_refused')
      return seeOther(`${page}&${new URLSearchParams({ recusa: message })}`)
    logEngineError(done)
    return seeOther(`${page}&erro=1`)
  })
}

/** The page's film search, for the app. */
export const appNominateAnswer = (
  search: Record<string, unknown> & { buscar?: string | undefined },
  viewer: string | null,
) => nominateAnswer(search, appEngine(), serverEnv().AUTH_DATABASE_PATH, viewer)

/** The Indicação's route, for the app. */
export const serveNominate = async (request: Request) => {
  const { owner, origin } = await appPoster(request)
  return nominateAction(
    request,
    appEngine(),
    serverEnv().AUTH_DATABASE_PATH,
    origin,
    owner?.person ?? null,
  )
}
