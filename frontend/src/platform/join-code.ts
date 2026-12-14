import type { JoinCodeCommand } from '#/content/link-mutations'
import { type Result, destination, rejected } from './form-post'
import {
  sessionByCode,
  type Engine,
  type JoinCodeMatch,
  deviceLabel,
  pushSubscriptions,
  readSession,
  subscribePush,
  yamlToJson,
  guestImportAuthor,
  recordSeenBatch,
  redoForGuest,
  type SeenFilm,
} from '@filmes/engine'
import {
  joinCodeRefusedPath,
  sessionLinkSearch,
  sessionLinkHome,
  sessionLinkPath,
  type SessionLinkSearch,
  guestImportPath,
} from '#/content/session-link-address'
import { appEngine, logEngineError, appLinkEngine } from './engine'
import { attemptLimit, type AttemptLimit } from './auth'
import { fromThisSite, serverEnv } from './server-env'
import { signedSessionLink, resolveSessionLink } from './session-link'
import { answer, isText, record, subscriptionOf } from './push'
import type { LinkSagaCommand } from '#/content/taste-inputs'
import type { SagaCard, SagaChoice } from '#/content/sagas'
import { checkedSagaFilms, sagaCards, sagaSheetChoice } from './people'

// "Tenho um código" (#646): `POST /participar/codigo` with the Session's
// six characters. An open Session's code goes to its Link da Sessão,
// signed as the Dono's QR is; a told one, or none, back to the field,
// saying so. Five wrong codes from one address in a minute make it wait a
// minute. No login: the link it leads to needs none. Server only.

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

// The push opt-in of the Session link (#583, map #457): the Presente the
// link chose subscribes this browser for herself, or asks whether it
// already is hers, by `fetch` to `/participar/avisos` (JSON, this site
// only). The Session and the Presente come from the link, revalidated like
// every link write; the write is signed as the Session's Dono (ADR 0005).
// Server only.

type LinkPushRequest =
  | {
      action: 'subscribe'
      subscription: { endpoint: string; keys: { p256dh: string; auth: string } }
    }
  | { action: 'status'; endpoint: string }

function parse(body: Record<string, unknown>): LinkPushRequest | null {
  if (body.action === 'subscribe') {
    const subscription = subscriptionOf(body.subscription)
    return subscription && { action: 'subscribe', subscription }
  }
  return body.action === 'status' && isText(body.endpoint)
    ? { action: 'status', endpoint: body.endpoint }
    : null
}

/** Who opened the Session, who signs the link's writes. */
export async function sessionOwner(
  engine: Engine,
  session: string,
): Promise<string | undefined> {
  const read = await engine.run(readSession(session))
  if (read.exitCode !== 0) return undefined
  const owner = yamlToJson(read.output.frontmatter.get('owner') ?? null)
  return typeof owner === 'string' ? owner : undefined
}

/** Whether `endpoint` is one of her browsers; null when it cannot be read. */
async function subscribed(
  engine: Engine,
  person: string,
  endpoint: string,
): Promise<boolean | null> {
  const list = await engine.run(pushSubscriptions(person))
  if (list.exitCode === 0)
    return list.output.some((s) => s.endpoint === endpoint)
  logEngineError(list)
  return null
}

/** `POST /participar/avisos`: `subscribe` stores this browser for the
 * chosen Presente, `status` says whether it already is hers; both answer
 * `{ subscribed }`. 403 from another site, 400 for a body it cannot read,
 * 404 for a link that does not open or a Presente it did not choose. */
export async function linkPushAction(
  request: Request,
  engine: Engine,
  database: string,
  origin: string | undefined,
): Promise<Response> {
  if (request.headers.get('origin') !== origin)
    return answer(403, { error: 'Origem recusada' })
  const body = record(await request.json().catch(() => null))
  const asked = parse(body)
  if (asked === null) return answer(400, { error: 'Pedido inválido' })
  const link = await resolveSessionLink(
    sessionLinkSearch(body),
    engine,
    database,
    null,
  )
  if (!link?.selected) return answer(404, { error: 'Link inválido' })
  const person = link.selected.person
  if (asked.action === 'status') {
    const found = await subscribed(engine, person, asked.endpoint)
    return found === null
      ? answer(503, { error: 'indisponível' })
      : answer(200, { subscribed: found })
  }
  const author = await sessionOwner(engine, link.session)
  const agent = request.headers.get('user-agent') ?? ''
  const done = await engine.run(
    subscribePush(
      person,
      { ...asked.subscription, device: deviceLabel(agent) },
      author === undefined ? {} : { author },
    ),
  )
  if (done.exitCode === 0) return answer(200, { subscribed: true })
  logEngineError(done)
  return answer(503, { error: 'indisponível' })
}

/** `/participar/avisos`, for the app. */
export const serveLinkPush = (request: Request) => {
  const { AUTH_DATABASE_PATH, APP_ORIGIN } = serverEnv()
  return linkPushAction(request, appEngine(), AUTH_DATABASE_PATH, APP_ORIGIN)
}

// The Sagas on the Link da Sessão (#1490): the guest says on "Traga o seu
// gosto" which film series she saw whole. The covers and the films are
// read for the guest the link chose; "Pronto" posts to
// `/participar/sagas`, recorded by `recordSeenBatch` with the saga as the
// Fonte, signed by the Session's Dono (`guestImportAuthor`, ADR 0005), and
// the open Session is redone with her (`redoForGuest`), as after her
// import. The Session and the guest come from the link, never from the
// form. Server only.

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
