// The Como foi page [quickReaction] (#581, map #457): one Presente, with or
// without an account, gives her Nota for the Session's film in one tap,
// from a link signed for her (`/como-foi/<sessao>/<pessoa>?chave=…`, the
// Lembrete's or the "copiar link" of Contar como foi). The tap posts to
// `…/enviar`, which records only her reaction (`addReaction`, #579).
//
// The film is the one the Lembrete names: the Feedback's, or tonight's
// once a Dono confirmed it. Without one, a Dono is sent to Contar como
// foi and anyone else waits, with the way back to the Link da Sessão
// while it is open (#939). The commit is hers when she has an account,
// else the Session's Dono's, as every write of the link (ADR 0005).
// Server only.

import {
  addReaction,
  isOpen,
  readPeople,
  readSession,
  recordedFeedback,
  requestToday,
  sessionGuests,
  sessionVersions,
  shownFilms,
  tonightOf,
  yamlToJson,
  type Engine,
  type YamlMapping,
} from '@filmes/engine'
import {
  NOT_SEEN,
  quickReactionHome,
  quickReactionTastePath,
} from '#/content/quick-reaction-address'
import { feedbackPath, sessionPath } from '#/content/session-paths'
import { appEngine, appLinkEngine, logEngineError } from './engine'
import { importForGuest } from './guest-link'
import { seeOther } from './form-post'
import { fromThisSite } from './same-site'
import { serverEnv } from './server-env'
import { attendeeSlugs } from './session-fields'
import {
  cardsById,
  quickReactionKey,
  quickReactionSigned,
  signedSessionLinkPath,
} from './session-link'

/** What the Como foi page shows: a refused key; no film yet (`tell`, Contar
 * como foi, for a Dono; `link`, the Link da Sessão as her, while the
 * Session is open, #939); or the film, with her Nota once she gave it and,
 * for a Dono, the way to the Session; for a guest of the Session, open
 * or counted, the way to bring her Letterboxd or Trakt (`taste`, #1295,
 * #1356): her Nota here is what counts the night. */
export type QuickReactionView =
  | { state: 'expired' }
  | { state: 'noFilm'; tell: string | null; link: string | null }
  | {
      state: 'film'
      name: string
      film: { id: string; title: string; poster: string | null }
      rating: number | null
      session: string | null
      taste: string | null
    }

/** The link's address: the page and its search. */
export type QuickReactionSearch = {
  session: string
  person: string
  chave: string
}

const EXPIRED = { state: 'expired' } as const

/** The address of the Como foi page of `person` in `session`, signed
 * today; null without the site's origin. For the Lembrete's sender (#584)
 * and Contar como foi's "copiar link". */
export async function quickReactionLink(
  session: string,
  person: string,
  engine: Engine,
  database: string,
  origin: string | undefined,
): Promise<string | null> {
  if (!origin) return null
  const today = await engine.run(requestToday)
  if (today.exitCode !== 0) return null
  const chave = quickReactionKey(session, person, today.output, database)
  return chave === null
    ? null
    : new URL(quickReactionHome(session, person, chave), origin).href
}

/** The film the Session is about, as the Lembrete has it: the Feedback's
 * (null for "não vimos nada"), or tonight's once confirmed. */
function filmOf(front: YamlMapping): { id: string; title: string } | null {
  const tonight = tonightOf(front)
  if (tonight !== null)
    return tonight.confirmed ? { id: tonight.film, title: tonight.title } : null
  const chosen = yamlToJson(front.get('chosen') ?? null)
  if (typeof chosen !== 'string' || chosen === '') return null
  const shown = sessionVersions(front)
    .flatMap(shownFilms)
    .find((film) => film.id === chosen)
  return { id: chosen, title: shown?.title ?? chosen }
}

/** The link, checked: the Session, her place among its Presentes, whether
 * she is a Dono and the film; null for a refused key or a Session the
 * link no longer opens. */
async function resolve(
  { session, person, chave }: QuickReactionSearch,
  engine: Engine,
  database: string,
) {
  const today = await engine.run(requestToday)
  if (
    today.exitCode !== 0 ||
    !quickReactionSigned(session, person, chave, today.output, database)
  )
    return null
  const [read, people] = await Promise.all([
    engine.run(readSession(session)),
    engine.run(readPeople),
  ])
  if (read.exitCode !== 0 || people.exitCode !== 0) return null
  const front = read.output.frontmatter
  const attendees = attendeeSlugs(yamlToJson(front.get('attendees') ?? null))
  const her = people.output.find((p) => p.slug === person)
  if (!attendees.includes(person) || her === undefined) return null
  return {
    name: her.name,
    owner: her.owner,
    film: filmOf(front),
    open: isOpen(front),
    guest: sessionGuests(front).includes(person),
  }
}

/** The page of the link `search`. */
export async function quickReactionPage(
  search: QuickReactionSearch,
  engine: Engine,
  database: string,
): Promise<QuickReactionView> {
  const link = await resolve(search, engine, database)
  if (link === null) return EXPIRED
  const { name, owner, film, open, guest } = link
  if (film === null)
    return {
      state: 'noFilm',
      tell: owner ? feedbackPath(search.session) : null,
      link:
        open && !owner
          ? signedSessionLinkPath(search.session, search.person, database)
          : null,
    }
  const [told, cards] = await Promise.all([
    engine.run(recordedFeedback(search.session)),
    cardsById(engine, [film.id]),
  ])
  const card = cards.get(film.id)
  const mine =
    told.exitCode === 0
      ? told.output?.reactions.find((r) => r.person === search.person)
      : undefined
  return {
    state: 'film',
    name,
    film: {
      id: film.id,
      title: card?.title ?? film.title,
      poster: card?.poster ?? null,
    },
    rating: mine?.rating ?? null,
    session: owner ? sessionPath(search.session) : null,
    taste:
      guest && !owner
        ? quickReactionTastePath(search.session, search.person, search.chave)
        : null,
  }
}

const RATING = /^(?:[1-9]|10)$/u

/** `POST /como-foi/<sessao>/<pessoa>/enviar`: her Nota (`nota`, 1 to 10)
 * or "Não vi" (`nota=nao-vi`, nothing written), back to the page; with
 * `erro=1` when it was not kept. A refused key goes back to the page,
 * which says the link expired. Only a form of this site. */
export async function quickReactionAction(
  request: Request,
  session: string,
  person: string,
  engine: Engine,
  database: string,
  origin: string | undefined,
): Promise<Response> {
  if (!fromThisSite(request, origin))
    return new Response('Origem recusada', { status: 403 })
  const form = await request.formData()
  const field = (name: string) => {
    const value = form.get(name)
    return typeof value === 'string' ? value : ''
  }
  const chave = field('chave')
  const nota = field('nota')
  const back = quickReactionHome(session, person, chave)
  const link = await resolve({ session, person, chave }, engine, database)
  if (link === null) return seeOther(back)
  if (link.film === null) return seeOther(`${back}&erro=1`)
  if (nota === NOT_SEEN) return seeOther(`${back}&${NOT_SEEN}=1`)
  if (!RATING.test(nota)) return seeOther(`${back}&erro=1`)
  const done = await engine.run(
    addReaction({
      session,
      person,
      film: link.film.id,
      rating: Number(nota),
      ...(link.owner && { author: person }),
    }),
  )
  if (done.exitCode === 0) return seeOther(back)
  logEngineError(done)
  return seeOther(`${back}&erro=1`)
}

/** Whether the key `search` opens Como foi's Trazer gosto for her: a
 * guest of the Session (#1356); `expired` for a refused key. */
export async function quickReactionTaste(
  search: QuickReactionSearch,
  engine: Engine,
  database: string,
): Promise<'expired' | 'guest' | 'other'> {
  const link = await resolve(search, engine, database)
  if (link === null) return 'expired'
  return link.guest && !link.owner ? 'guest' : 'other'
}

/** `POST /como-foi/<sessao>/<pessoa>/gosto/enviar?chave=…`: a guest's
 * Letterboxd or Trakt after the night (#1356), as the link's import
 * (`importForGuest`), back to the Trazer gosto page; to Como foi when the
 * key or she no longer serves. Only a form of this site. */
export async function quickReactionImportAction(
  request: Request,
  session: string,
  person: string,
  engine: Engine,
  database: string,
  origin: string | undefined,
): Promise<Response> {
  if (!fromThisSite(request, origin))
    return new Response('Origem recusada', { status: 403 })
  const chave = new URL(request.url).searchParams.get('chave') ?? ''
  const search = { session, person, chave }
  const home = quickReactionHome(session, person, chave)
  if ((await quickReactionTaste(search, engine, database)) !== 'guest')
    return seeOther(home)
  return importForGuest(request, engine, {
    session,
    guest: person,
    page: quickReactionTastePath(session, person, chave),
    gone: home,
  })
}

// --- the app's -----------------------------------------------------------------

/** The Como foi page, for the app. */
export const appQuickReactionPage = (search: QuickReactionSearch) =>
  quickReactionPage(search, appEngine(), serverEnv().AUTH_DATABASE_PATH)

/** The Como foi link of `person` in `session`, for the app. */
export const appQuickReactionLink = (session: string, person: string) => {
  const { AUTH_DATABASE_PATH, APP_ORIGIN } = serverEnv()
  return quickReactionLink(
    session,
    person,
    appEngine(),
    AUTH_DATABASE_PATH,
    APP_ORIGIN,
  )
}

/** Como foi's Trazer gosto check, for the app. */
export const appQuickReactionTaste = (search: QuickReactionSearch) =>
  quickReactionTaste(search, appEngine(), serverEnv().AUTH_DATABASE_PATH)

/** Como foi's Trazer gosto post, for the app: on the link's engine, with no
 * Conta, as the link's import (`appLinkEngine`). */
export const serveQuickReactionImport = (
  request: Request,
  session: string,
  person: string,
) => {
  const { AUTH_DATABASE_PATH, APP_ORIGIN } = serverEnv()
  return quickReactionImportAction(
    request,
    session,
    person,
    appLinkEngine(),
    AUTH_DATABASE_PATH,
    APP_ORIGIN,
  )
}

/** The tap's route, for the app. */
export const serveQuickReaction = (
  request: Request,
  session: string,
  person: string,
) => {
  const { AUTH_DATABASE_PATH, APP_ORIGIN } = serverEnv()
  return quickReactionAction(
    request,
    session,
    person,
    appEngine(),
    AUTH_DATABASE_PATH,
    APP_ORIGIN,
  )
}
