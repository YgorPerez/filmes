import type { LinkSagaCommand } from '#/content/taste-inputs'
import { type Result, destination, rejected } from './form-post'
// The Sagas on the Link da Sessão (#1490): the guest says on "Traga o seu
// gosto" which film series she saw whole. The covers and the films are
// read for the guest the link chose; "Pronto" posts to
// `/participar/sagas`, recorded by `recordSeenBatch` with the saga as the
// Fonte, signed by the Session's Dono (`guestImportAuthor`, ADR 0005), and
// the open Session is redone with her (`redoForGuest`), as after her
// import. The Session and the guest come from the link, never from the
// form. Server only.

import {
  guestImportAuthor,
  recordSeenBatch,
  redoForGuest,
  type Engine,
  type SeenFilm,
} from '@filmes/engine'
import { guestImportPath } from '#/content/guest-link'
import type { SagaCard, SagaChoice } from '#/content/sagas'
import {
  sessionLinkHome,
  sessionLinkPath,
  sessionLinkSearch,
  type SessionLinkSearch,
} from '#/content/session-link-address'
import { appLinkEngine, logEngineError } from './engine'
import { checkedSagaFilms, sagaCards, sagaSheetChoice } from './sagas'
import { fromThisSite } from './same-site'
import { serverEnv } from './server-env'
import { resolveSessionLink } from './session-link'

/** The guest the link chose, on a link that still opens; else null. */
async function linkGuest(
  search: SessionLinkSearch,
  engine: Engine,
  database: string,
) {
  const link = await resolveSessionLink(search, engine, database, null)
  return link?.selected?.guest
    ? { session: link.session, guest: link.selected.person }
    : null
}

/** The best-known sagas, or those whose name has `query`, each with its
 * best-known film's poster; null for a link that takes no guest, or when
 * the engine failed (logged). */
export async function linkSagaCards(
  search: SessionLinkSearch,
  query: string | null,
  engine: Engine,
  database: string,
): Promise<SagaCard[] | null> {
  if (!(await linkGuest(search, engine, database))) return null
  return sagaCards(engine, query)
}

/** One saga's films for the guest, with what she has seen; null as
 * `linkSagaCards`, or for a QID that is no saga. */
export async function linkSagaFilms(
  search: SessionLinkSearch,
  saga: string,
  engine: Engine,
  database: string,
): Promise<SagaChoice | null> {
  const link = await linkGuest(search, engine, database)
  if (!link) return null
  return sagaSheetChoice(engine, saga, link.guest)
}

/** Records the guest's saga, signed by the Session's Dono, and redoes the
 * open Session; the films recorded, or null when it did not run (logged
 * when it is no fault of the form). */
async function recordSaga(
  engine: Engine,
  link: { session: string; guest: string },
  saga: string,
  films: SeenFilm[],
): Promise<number | null> {
  const request = { session: link.session, person: link.guest }
  const author = await engine.run(guestImportAuthor(request))
  if (author.exitCode !== 0) {
    logEngineError(author)
    return null
  }
  const done = await engine.run(
    recordSeenBatch({
      person: link.guest,
      films,
      saga,
      author: author.output,
    }),
  )
  if (done.exitCode !== 0) {
    if (done.output.error.code !== 'invalid_usage') logEngineError(done)
    return null
  }
  const redone = await engine.run(redoForGuest(request))
  if (redone.exitCode !== 0) logEngineError(redone)
  return films.length
}

/** `POST /participar/sagas?sessao=…&chave=…&presente=…`: the films she
 * kept checked in a saga, each with its Nota, then the Session redone;
 * back to her films with `trouxe=saga`, or to the step with
 * `erro=indisponivel` when it was not kept. Only a guest of the open Session,
 * only a form of this site. */
export async function linkSagaAction(
  request: LinkSagaCommand,
  engine: Engine,
  database: string,
  origin: string | undefined,
): Promise<Result> {
  if (!fromThisSite(request, origin)) return rejected('Origem recusada', 403)
  const query = request.search
  const search = sessionLinkSearch(Object.fromEntries(query))
  const link = await linkGuest(search, engine, database)
  if (!link || !search.chave)
    return destination(sessionLinkHome(search) ?? '/participar')
  const form = request.data
  const saga = form.saga
  const films = checkedSagaFilms(form)
  const home = sessionLinkPath(link.session, search.chave, link.guest)
  if (typeof saga !== 'string' || films.length === 0) return destination(home)
  const done = await recordSaga(engine, link, saga, films)
  if (done === null) {
    const start = query.get('inicio') === '1'
    const step = guestImportPath(link.session, search.chave, link.guest, {
      start,
    })
    return destination(`${step}&erro=indisponivel`)
  }
  const rated = films.filter((f) => f.rating !== undefined).length
  return destination(`${home}&trouxe=saga&filmes=${done}&notas=${rated}`)
}

// --- the app's -----------------------------------------------------------------

const database = () => serverEnv().AUTH_DATABASE_PATH

/** `linkSagaCards` for the app. */
export const appLinkSagaCards = (
  search: SessionLinkSearch,
  query: string | null,
) => linkSagaCards(search, query, appLinkEngine(), database())

/** `linkSagaFilms` for the app. */
export const appLinkSagaFilms = (search: SessionLinkSearch, saga: string) =>
  linkSagaFilms(search, saga, appLinkEngine(), database())

/** The saga's "Pronto" route, for the app. */
export const serveLinkSaga = (request: LinkSagaCommand) =>
  linkSagaAction(request, appLinkEngine(), database(), serverEnv().APP_ORIGIN)
