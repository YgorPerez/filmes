import type { NominateCommand } from '#/content/link-input'
import { identity, rejected } from './form-post'
// The Indicação on the Link da Sessão (#506): any Presente, the Dono too
// (by her login, from her Cartaz), searches the Catálogo and nominates a
// film. The engine redoes the Session with it after the films of the
// screen (`nominateFilm`), or refuses it with the reason, which the page
// shows. Before that, the search marks the films that would not enter
// and why (`nominationCheck`, #1077). One Session's Votos, nominations and
// redos run one at a time. The page's script posts asking for JSON and
// stays on the page with the refusal; the plain form follows redirects.
//
// Every post revalidates the link (`resolveSessionLink`) and takes the
// Session and the Presente from it, never from the form, and only takes a
// form of this site. Server only.

import { nominateFilm, nominationCheck, type Engine } from '@filmes/engine'
import { fromThisSite } from './same-site'
import {
  YOUR_NOMINATION,
  type LinkNominateReply,
} from '#/content/nominate-address'
import {
  sessionLinkPath,
  sessionLinkSearch,
} from '#/content/session-link-address'
import { catalogSearch, type SearchAnswer } from './catalog-search'
import { appEngine, logEngineError } from './engine'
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

/** Film → why it would not enter if `person` nominated it for
 * `session` (#1077): "Veto de Iara a terror". Empty when the engine
 * fails: the nomination itself still says. */
export async function nominationRefusals(
  engine: Engine,
  session: string,
  person: string,
  films: readonly string[],
  owner?: string,
): Promise<Record<string, string>> {
  if (films.length === 0) return {}
  const checked = await engine.run(
    nominationCheck({ session, person, films }),
    owner === undefined ? undefined : { owner },
  )
  if (checked.exitCode !== 0) {
    logEngineError(checked)
    return {}
  }
  return Object.fromEntries(checked.output.refusals.map((r) => [r.id, r.why]))
}

/** The page's check of the films its search found, for a link that still
 * opens with a Presente chosen. */
export async function nominateCheckAnswer(
  search: Record<string, unknown>,
  films: readonly string[],
  engine: Engine,
  database: string,
  viewer: string | null,
): Promise<Record<string, string>> {
  const link = await resolveSessionLink(
    sessionLinkSearch(search),
    engine,
    database,
    viewer,
  )
  if (!link?.selected) return {}
  const refusals = await nominationRefusals(
    engine,
    link.session,
    link.selected.person,
    films,
  )
  // Her own Indicação is already in: it offers no Indicar (#1298).
  const asked = new Set(films)
  const yours = link.films.filter((f) => f.nomination?.yours && asked.has(f.id))
  return {
    ...refusals,
    ...Object.fromEntries(yours.map((f) => [f.id, YOUR_NOMINATION])),
  }
}

/** `POST /participar/indicar/enviar`: nominates the form's `filme` for
 * the chosen Presente, and goes to the link's film list; back to the page
 * with `recusa` (the engine's reason) when the film does not pass, or
 * `erro=1` when it failed. A link that no longer opens goes to
 * `/participar`. */
export async function nominateAction(
  request: NominateCommand,
  engine: Engine,
  database: string,
  origin: string | undefined,
  viewer: string | null,
) {
  if (!fromThisSite(request, origin)) return rejected('Origem recusada', 403)
  const { session, token, person, film: chosen } = request.data
  const search = sessionLinkSearch({
    sessao: session?.trim() || undefined,
    chave: token?.trim() || undefined,
    presente: person?.trim() || undefined,
  })
  const film = chosen?.trim()
  const answer = (value: LinkNominateReply) => ({ value })
  return oneAtATime(search.sessao ?? '', async () => {
    const link = await resolveSessionLink(search, engine, database, viewer)
    if (!link?.selected || !search.chave) return answer({ next: '/participar' })
    const { person } = link.selected
    if (!film || !/^tt\d+$/.test(film)) return answer({ error: true })
    const done = await engine.run(
      nominateFilm({ session: link.session, person, film }),
    )
    // The film list says it went in (#935).
    if (done.exitCode === 0) {
      const next = `${sessionLinkPath(link.session, search.chave, person)}&indicado=${film}`
      return answer({ next })
    }
    const { reason, message } = done.output.error
    if (reason === 'nomination_refused') return answer({ refused: message })
    logEngineError(done)
    return answer({ error: true })
  })
}

/** The page's film search, for the app. */
export const appNominateAnswer = (
  search: Record<string, unknown> & { buscar?: string | undefined },
  viewer: string | null,
) => nominateAnswer(search, appEngine(), serverEnv().AUTH_DATABASE_PATH, viewer)

/** The page's check, for the app. */
export const appNominateCheck = (
  search: Record<string, unknown>,
  films: readonly string[],
  viewer: string | null,
) =>
  nominateCheckAnswer(
    search,
    films,
    appEngine(),
    serverEnv().AUTH_DATABASE_PATH,
    viewer,
  )

/** The Indicação's route, for the app. */
export const serveNominate = async (request: NominateCommand) => {
  const { owner, origin } = await identity(request.http)
  return nominateAction(
    request,
    appEngine(),
    serverEnv().AUTH_DATABASE_PATH,
    origin,
    owner?.person ?? null,
  )
}
