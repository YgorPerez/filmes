import type { MutationFields } from '#/content/form-fields'
import { type Mutation, type Result, destination, rejected } from './form-post'
// Quem já viu? on the web (#543). For a Presente with fewer Notas than the
// minimum, the Link da Sessão shows the films most likely to reach its
// list (`seenCheck`), and she marks her own with a Nota each (#1542),
// posting to
// `/participar/vistos`; they are recorded at once, as she speaks for
// herself (like her Nunca mais). "Pronto" records them (`answerSeenCheck`)
// and the Session is redone with the Mantidos. The Cartaz has no grid
// (#1509): the swipe's Vi e gostei and Vi e não gostei say who saw what. The link's post takes the Session and the Presente from the
// link, never from the form. Server only.

import {
  answerSeenCheck,
  seenCheck,
  type Engine,
  type SeenCheckPerson,
  type SeenFilm,
} from '@filmes/engine'
import { seenCheckFilms } from '#/content/seen-check-form'
import {
  sessionLinkHome,
  sessionLinkSearch,
  type SessionLinkSearch,
} from '#/content/session-link-address'
import { appEngine, logEngineError } from './engine'
import { fromThisSite } from './same-site'
import { resolveSessionLink, type SessionLinkView } from './session-link'
import { serverEnv } from './server-env'

/** The Quem já viu? of Session `id`, by Presente; none when no one is
 * below the minimum, the Session is told, or the engine failed (logged). */
export async function sessionSeenCheck(
  id: string,
  engine: Engine,
): Promise<ReadonlyArray<SeenCheckPerson>> {
  const check = await engine.run(seenCheck(id))
  if (check.exitCode === 0) return check.output.people
  logEngineError(check)
  return []
}

/** The Quem já viu? of the Presente the link chose, or null without one,
 * or when she is not below the minimum. */
export async function linkSeenCheck(
  search: SessionLinkSearch,
  engine: Engine,
  database: string,
): Promise<SeenCheckPerson | null> {
  const link = await resolveSessionLink(search, engine, database, null)
  return link ? seenCheckOfLink(link, engine) : null
}

/** `linkSeenCheck` of a link already resolved (`resolveSessionLink`), so
 * the link's page resolves it once (#1041). */
async function seenCheckOfLink(
  link: Pick<SessionLinkView, 'session' | 'selected' | 'films'>,
  engine: Engine,
): Promise<SeenCheckPerson | null> {
  if (!link.selected) return null
  const person = link.selected.person
  const people = await sessionSeenCheck(link.session, engine)
  const own = people.find((p) => p.person === person)
  if (!own) return null
  // A film she already voted on, or her own Indicação, is not asked again:
  // her Voto said what she thinks of it (#967).
  const answered = new Set(
    link.films
      .filter((f) => f.mine !== null || f.nomination?.yours)
      .map((f) => f.id),
  )
  return withoutFilms(own, answered)
}

/** `person` without the films of `answered`: a saga cover keeps the films
 * of it still in her grid, and needs 2 of them (#1491). */
function withoutFilms(
  person: SeenCheckPerson,
  answered: ReadonlySet<string>,
): SeenCheckPerson {
  return {
    ...person,
    films: person.films.filter((f) => !answered.has(f.id)),
    sagas: person.sagas.flatMap((saga) => {
      const listed = saga.listed.filter((id) => !answered.has(id))
      return listed.length < 2 ? [] : [{ ...saga, listed }]
    }),
  }
}

const field = (form: MutationFields, name: string) => {
  const value = form.get(name)
  return typeof value === 'string' ? value : undefined
}

/** The marked films: a single one with its Nota only (#1542), a saga's
 * whole (#1491). */
const markedFilms = (form: MutationFields): SeenFilm[] => seenCheckFilms(form)

/** `POST /participar/vistos`: the Presente the link chose records what she
 * marked and the Session is redone; back to her film list with
 * `vistos=feito` and `saiu`, how many of them were on the list, or `vistos=erro` when it was not kept. A link that no
 * longer opens goes to `/participar`. Only a form of this site. */
export async function linkSeenCheckAction(
  request: Mutation,
  engine: Engine,
  database: string,
  origin: string | undefined,
): Promise<Result> {
  if (!fromThisSite(request, origin)) return rejected('Origem recusada', 403)
  const form = request.fields
  const search = sessionLinkSearch({
    sessao: field(form, 'sessao'),
    chave: field(form, 'chave'),
    presente: field(form, 'presente'),
  })
  const link = await resolveSessionLink(search, engine, database, null)
  const home = sessionLinkHome(search)
  if (!link?.selected || !home) return destination('/participar')
  const films = markedFilms(form)
  if (films.length === 0) return destination(`${home}&vistos=feito`)
  const done = await engine.run(
    answerSeenCheck({
      session: link.session,
      person: link.selected.person,
      films,
    }),
  )
  // What left the list (#1226): her marked films that were on it.
  const onList = new Set(link.films.map((f) => f.id))
  const left = films.filter((f) => onList.has(f.film)).length
  if (done.exitCode === 0)
    return destination(`${home}&vistos=feito&saiu=${left}`)
  if (done.output.error.code !== 'invalid_usage') logEngineError(done)
  return destination(`${home}&vistos=erro`)
}

// --- the app's -----------------------------------------------------------------

/** The Quem já viu? of the Presente the link chose, for the app. */
/** `seenCheckOfLink` for the app. */
export const appSeenCheckOfLink = (link: SessionLinkView) =>
  seenCheckOfLink(link, appEngine())

/** The route of a Presente's own marks on the link, for the app. */
export const serveLinkSeenCheck = (request: Mutation) => {
  const { AUTH_DATABASE_PATH, APP_ORIGIN } = serverEnv()
  return linkSeenCheckAction(
    request,
    appEngine(),
    AUTH_DATABASE_PATH,
    APP_ORIGIN,
  )
}
