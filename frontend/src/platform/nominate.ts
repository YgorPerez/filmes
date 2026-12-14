import type { NominateCommand } from '#/content/link-mutations'
import {
  identity,
  rejected,
  type Result,
  destination,
  authorize,
  isResult,
  failureOf,
} from './form-post'
import {
  nominateFilm,
  nominationCheck,
  type Engine,
  answerSeenCheck,
  seenCheck,
  type SeenCheckPerson,
  openSessions,
  readPeople,
  type ErrorOutput,
  type OpenSession,
} from '@filmes/engine'
import { fromThisSite, serverEnv } from './server-env'
import {
  YOUR_NOMINATION,
  type LinkNominateReply,
} from '#/content/catalog-search'
import {
  sessionLinkPath,
  sessionLinkSearch,
  sessionLinkHome,
  type SessionLinkSearch,
} from '#/content/session-link-address'
import { catalogSearch, type SearchAnswer, type Viewer } from './catalog-search'
import { appEngine, logEngineError } from './engine'
import {
  resolveSessionLink,
  type SessionLinkView,
  attendeeSlugs,
  sessionFilms,
} from './session-link'
import { oneAtATime } from './session-votes'
import type { LinkSeenCheckCommand } from '#/content/taste-inputs'
import { seenCheckFilms } from '#/content/rating-form'
import type { NominateFromGalleryCommand } from '#/content/catalog-mutations'
import {
  parseNominate,
  type NominateAnswer,
  type NominationSession,
} from '#/content/gallery-seen'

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

/** The film search of the page, for a link that still opens with a
 * Presente chosen; null with no search or no such link. */
async function nominateAnswer(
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
async function nominationRefusals(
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
async function nominateCheckAnswer(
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
async function nominateAction(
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

// Quem já viu? on the web (#543). For a Presente with fewer Notas than the
// minimum, the Link da Sessão shows the films most likely to reach its
// list (`seenCheck`), and she marks her own with a Nota each (#1542),
// posting to
// `/participar/vistos`; they are recorded at once, as she speaks for
// herself (like her Nunca mais). "Pronto" records them (`answerSeenCheck`)
// and the Session is redone with the Mantidos. The Cartaz has no grid
// (#1509): the swipe's Vi e gostei and Vi e não gostei say who saw what. The link's post takes the Session and the Presente from the
// link, never from the form. Server only.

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

/** `POST /participar/vistos`: the Presente the link chose records what she
 * marked and the Session is redone; back to her film list with
 * `vistos=feito` and `saiu`, how many of them were on the list, or `vistos=erro` when it was not kept. A link that no
 * longer opens goes to `/participar`. Only a form of this site. */
export async function linkSeenCheckAction(
  request: LinkSeenCheckCommand,
  engine: Engine,
  database: string,
  origin: string | undefined,
): Promise<Result> {
  if (!fromThisSite(request, origin)) return rejected('Origem recusada', 403)
  const form = request.data
  const search = sessionLinkSearch({
    sessao: form.session,
    chave: form.token,
    presente: form.person,
  })
  const link = await resolveSessionLink(search, engine, database, null)
  const home = sessionLinkHome(search)
  if (!link?.selected || !home) return destination('/participar')
  const films = seenCheckFilms(form)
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
export const serveLinkSeenCheck = (request: LinkSeenCheckCommand) => {
  const { AUTH_DATABASE_PATH, APP_ORIGIN } = serverEnv()
  return linkSeenCheckAction(
    request,
    appEngine(),
    AUTH_DATABASE_PATH,
    APP_ORIGIN,
  )
}

// The Galeria's Indicação (#567, map #452): a poster's menu lists the open
// Sessions where the logged-in Dono is a Presente, and nominating the film
// for one is #506's `nominateFilm`, as her. The answer says whether the
// film entered, was already on the list (it only gains the "indicado por"
// line), or why the engine refused it. One Session's Votos, nominations
// and redos run one at a time. Server only.

/** Her open Sessions as the engine gives them, or null when it fails. */
async function hersOpen(
  engine: Engine,
  person: string,
): Promise<OpenSession[] | null> {
  const open = await engine.run(openSessions, { owner: person })
  if (open.exitCode !== 0) {
    logEngineError(open)
    return null
  }
  return open.output.sessions.filter((s) =>
    new Set(attendeeSlugs(s.attendees)).has(person),
  )
}

/** The open Sessions where `person` is a Presente, the latest first, each
 * with the names of the others; none when the engine fails. */
async function nominationSessions(
  engine: Engine,
  person: string,
): Promise<NominationSession[]> {
  const [sessions, people] = await Promise.all([
    hersOpen(engine, person),
    engine.run(readPeople),
  ])
  const names = new Map(
    people.exitCode === 0 ? people.output.map((p) => [p.slug, p.name]) : [],
  )
  return (sessions ?? []).map((s) => ({
    id: s.id,
    date: s.date,
    others: attendeeSlugs(s.attendees)
      .filter((slug) => slug !== person)
      .map((slug) => names.get(slug) ?? slug),
  }))
}

function refusalOf(output: ErrorOutput): NominateAnswer {
  const { reason, message } = output.error
  if (reason === 'nomination_refused') return { refused: message }
  logEngineError({ output })
  return { error: failureOf({ output }) }
}

/** Nominates `film` for her open Session `session`. */
async function nominate(
  engine: Engine,
  person: string,
  { session, film }: { session: string; film: string },
): Promise<NominateAnswer> {
  const sessions = await hersOpen(engine, person)
  if (sessions === null) return { error: 'indisponivel' }
  const found = sessions.find((s) => s.id === session)
  if (!found) return { error: 'sessao' }
  const onList = sessionFilms(found.recommendation).some((f) => f.id === film)
  const done = await engine.run(nominateFilm({ session, person, film }), {
    owner: person,
  })
  if (done.exitCode !== 0) return refusalOf(done.output)
  return { nominated: onList ? 'na-lista' : 'entrou' }
}

/** Film → why it would not enter her open Session `session` (#1077), as
 * the Cartaz's sheet marks its search; empty for a Session she is not in. */
async function nominationCheckAsOwner(
  engine: Engine,
  person: string,
  session: string,
  films: readonly string[],
): Promise<Record<string, string>> {
  const sessions = await hersOpen(engine, person)
  if (!sessions?.some((s) => s.id === session)) return {}
  return nominationRefusals(engine, session, person, films, person)
}

/** `POST /galeria/indicar`: nominates the form's film for the form's
 * Session as the logged-in Dono, who signs the commit, and answers the
 * page's script in JSON. */
async function nominateFromGalleryAction(
  request: NominateFromGalleryCommand,
  owner: Viewer | null,
  engine: Engine,
  origin: string | undefined,
) {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const asked = parseNominate(request.data)
  const answer =
    asked === null
      ? ({ error: 'pedido' } as const)
      : await oneAtATime(asked.session, () =>
          nominate(engine, poster.person, asked),
        )
  return { value: answer }
}

/** The Indicação for the app, as the logged-in Dono. */
export const serveNominateFromGallery = async (
  request: NominateFromGalleryCommand,
) => {
  const { owner, origin } = await identity(request.http)
  return nominateFromGalleryAction(request, owner, appEngine(), origin)
}

/** Her open Sessions, for the app. */
export const appNominationSessions = (person: string) =>
  nominationSessions(appEngine(), person)

/** The sheet's check, for the app. */
export const appNominationCheck = (
  person: string,
  session: string,
  films: readonly string[],
) => nominationCheckAsOwner(appEngine(), person, session, films)
