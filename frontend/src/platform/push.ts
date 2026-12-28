import {
  deviceLabel,
  NOTIFICATION_KINDS,
  pushSubscriptions,
  setPushKinds,
  subscribePush,
  unsubscribePush,
  type Engine,
  type ErrorOutput,
  type PushSubscription,
  sessionByCode,
  type JoinCodeMatch,
  readSession,
  yamlToJson,
  guestImportAuthor,
  recordSeenBatch,
  redoForGuest,
  type SeenFilm,
  claimLinkState,
  createClaimLink,
  resolvePerson,
  revokeClaimLinks,
  type ClaimLinkState,
  accountDeletion,
  deleteMyAccount,
  restoreMyData,
  type Outcome,
  type RestoreReport,
} from '@filmes/engine'
import { forgetGoneHouseholds } from '../../server/subtitles/index'
import {
  confirmation,
  currentOwner,
  currentRightsHolder,
  type Owner,
  claimAddress,
  signed,
  authFromEnvironment,
} from './owners'
import { attemptLimit, type AttemptLimit } from './attempt-limit'
import { appEngine, logEngineError, appLinkEngine } from './engine'
import { serverEnv, fromThisSite, requestAccount } from './server-env'
import type { ClaimKeeperActionCommand } from '#/content/people-mutations'
import {
  type Result,
  authorize,
  identity,
  isResult,
  destination,
  rejected,
  failureOf,
  type Mutation,
} from './form-post'
import { type RestoreRefusal } from '#/content/taste-search'
import { checkedSagaFilms, sagaCards, sagaSheetChoice } from './people'
import type { JoinCodeCommand } from '#/content/session-link'
import {
  joinCodeRefusedPath,
  sessionLinkSearch,
  sessionLinkHome,
  sessionLinkPath,
  type SessionLinkSearch,
  guestImportPath,
  claimKeeperPath,
  type ClaimKeeperNotice,
  ACCOUNT_DELETED,
  ACCOUNT_DELETION_PAGE,
  CONSENT_DELETION_PAGE,
  type AccountDeletionError,
  MY_DATA_PAGE,
} from '#/content/paths'
import { signedSessionLink, resolveSessionLink } from './session-link'
import type { LinkSagaCommand } from '#/content/form-fields'
import type { SagaCard, SagaChoice } from '#/content/gallery-search'
import { setResponseHeader } from '@tanstack/react-start/server'
import { AniListLogin, aniListOptions } from './anilist'
import { Kitsu, kitsuOptions } from './kitsu'
import { Simkl, simklOptions } from './simkl'
import { Trakt, traktOptions } from './trakt'
import { randomUUID } from 'node:crypto'

// Meu gosto's "Avisos neste aparelho" (#582, map #457): the logged-in Pessoa's Inscrições de aviso
// [pushSubscription], read for the page and changed by the browser's `fetch` to `/avisos/inscricao` (JSON, this site
// only). She changes only her own: an endpoint of another Pessoa is `not_found` (#578). The device label comes from
// the request's user agent (`deviceLabel`). Server only.

/** One of her browsers, as Meu gosto lists it; the keys stay here. */
export type PushDeviceView = {
  endpoint: string
  device: string
  createdOn: string
  /** The Aviso kinds it takes; null, every kind. */
  kinds: string[] | null
}

/** Her browsers and the Aviso kinds there are, in the engine's order. */
export type PushSettingsView = {
  /** Whether the server can send Avisos at all: it has the VAPID key.
   * Without it, Meu gosto says so before any tap (#922). */
  ready: boolean
  kinds: string[]
  devices: PushDeviceView[]
}

/** The Falha (#2927) and the Pedido da Chave do Finder (#4022) are only an
 * admin's. */
const ADMIN_KINDS: ReadonlySet<string> = new Set(['failure', 'keyRequest'])
const kindsFor = (admin: boolean) =>
  NOTIFICATION_KINDS.map((kind) => kind.name).filter(
    (kind) => admin || !ADMIN_KINDS.has(kind),
  )

const viewOf = (
  list: ReadonlyArray<PushSubscription>,
  admin: boolean,
): PushSettingsView => ({
  ready: serverEnv().FILMES_VAPID_CHAVE !== undefined,
  kinds: kindsFor(admin),
  devices: list.map((s) => ({
    endpoint: s.endpoint,
    device: s.device,
    createdOn: s.created_on,
    kinds: s.kinds === null ? null : [...s.kinds],
  })),
})

/** Her browsers; null when the engine cannot run. */
export async function pushSettings(
  person: string,
  engine: Engine,
  admin = false,
): Promise<PushSettingsView | null> {
  const outcome = await engine.run(pushSubscriptions(person))
  if (outcome.exitCode === 0) return viewOf(outcome.output, admin)
  logEngineError(outcome)
  return null
}

type PushRequest =
  | {
      action: 'subscribe'
      subscription: NonNullable<ReturnType<typeof subscriptionOf>>
    }
  | { action: 'unsubscribe'; endpoint: string }
  | { action: 'kinds'; endpoint: string; kinds: string[] | null }

const isText = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0

const record = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null
    ? (value as Record<string, unknown>)
    : {}

/** The browser's subscription in a posted body, or null. */
const subscriptionOf = (value: unknown) => {
  const s = record(value)
  const keys = record(s.keys)
  return isText(s.endpoint) && isText(keys.p256dh) && isText(keys.auth)
    ? {
        endpoint: s.endpoint,
        keys: { p256dh: keys.p256dh, auth: keys.auth },
        ...(isText(s.timeZone) && { timeZone: s.timeZone }),
      }
    : null
}

const kindsOf = (value: unknown): string[] | null | undefined =>
  value === null
    ? null
    : Array.isArray(value) && value.every(isText)
      ? value
      : undefined

/** The body as one of the three changes, or null. */
function parse(body: unknown): PushRequest | null {
  const b = record(body)
  if (b.action === 'subscribe') {
    const subscription = subscriptionOf(b.subscription)
    return subscription && { action: 'subscribe', subscription }
  }
  if (!isText(b.endpoint)) return null
  if (b.action === 'unsubscribe')
    return { action: 'unsubscribe', endpoint: b.endpoint }
  const kinds = kindsOf(b.kinds)
  return b.action === 'kinds' && kinds !== undefined
    ? { action: 'kinds', endpoint: b.endpoint, kinds }
    : null
}

/** Runs her change; the outcome's value is not needed. */
function change(
  engine: Engine,
  person: string,
  body: PushRequest,
  userAgent: string,
) {
  const as = { owner: person }
  switch (body.action) {
    case 'subscribe':
      return engine.run(
        subscribePush(person, {
          ...body.subscription,
          device: deviceLabel(userAgent),
        }),
        as,
      )
    case 'unsubscribe':
      return engine.run(unsubscribePush(person, body.endpoint), as)
    case 'kinds':
      return engine.run(setPushKinds(person, body.endpoint, body.kinds), as)
  }
}

/** A JSON answer no cache keeps. */
const answer = (status: number, body: unknown) =>
  Response.json(body, {
    status,
    headers: { 'Cache-Control': 'private, no-store' },
  })

const STATUS: Partial<Record<string, number>> = {
  invalid_usage: 400,
  not_found: 404,
}

const refused = (outcome: { output: ErrorOutput }) => {
  const status = STATUS[outcome.output.error.code] ?? 503
  if (status === 503) logEngineError(outcome)
  return answer(status, { error: outcome.output.error.message })
}

/** A change of hers, answered with her browsers as they are now: 401
 * without a Dono, 403 from another site, 400 for a body it cannot read or
 * an unknown kind, 404 for an endpoint not hers. */
async function pushAction(
  request: Request,
  engine: Engine,
  owner: { person: string; admin: boolean } | null,
  origin: string | undefined,
): Promise<Response> {
  if (owner === null) return answer(401, { error: 'Entre de novo.' })
  if (request.headers.get('origin') !== origin)
    return answer(403, { error: 'Origem recusada' })
  const body = parse(await request.json().catch(() => null))
  if (body === null) return answer(400, { error: 'Pedido inválido' })
  const agent = request.headers.get('user-agent') ?? ''
  const done = await change(engine, owner.person, body, agent)
  if (done.exitCode !== 0) return refused(done)
  const now = await pushSettings(owner.person, engine, owner.admin)
  return now === null
    ? answer(503, { error: 'indisponível' })
    : answer(200, now)
}

// --- the app's -----------------------------------------------------------------

/** Her browsers, for Meu gosto. */
export const appPushSettings = (owner: { person: string; admin: boolean }) =>
  pushSettings(owner.person, appEngine(), owner.admin)

/** `/avisos/inscricao`, for the app. */
export const servePush = async (request: Request) =>
  pushAction(
    request,
    appEngine(),
    await currentOwner(request),
    serverEnv().APP_ORIGIN,
  )

// "Tenho um código" (#646): `POST /participar/codigo` with the Session's six characters. An open Session's code goes
// to its Link da Sessão, signed as the Dono's QR is; a told one, or none, back to the field, saying so. Five wrong
// codes from one address in a minute make it wait a minute. No login: the link it leads to needs none. Server only.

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

// The push opt-in of the Session link (#583, map #457): the Presente the link chose subscribes this browser for
// herself, or asks whether it already is hers, by `fetch` to `/participar/avisos` (JSON, this site only). The Session
// and the Presente come from the link, revalidated like every link write; the write is signed as the Session's Dono
// (ADR 0005). Server only.

type LinkPushRequest =
  | {
      action: 'subscribe'
      subscription: NonNullable<ReturnType<typeof subscriptionOf>>
    }
  | { action: 'status'; endpoint: string }

function joinCodeParse(body: Record<string, unknown>): LinkPushRequest | null {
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
  const asked = joinCodeParse(body)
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

// The Sagas on the Link da Sessão (#1490): the guest says on "Traga o seu gosto" which film series she saw whole. The
// covers and the films are read for the guest the link chose; "Pronto" posts to `/participar/sagas`, recorded by
// `recordSeenBatch` with the saga as the Fonte, signed by the Session's Dono (`guestImportAuthor`, ADR 0005), and the
// open Session is redone with her (`redoForGuest`), as after her import. The Session and the guest come from the
// link, never from the form. Server only.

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

// The keeper's side of the Link de reivindicação (#521): her page under the Pessoa's (`/pessoas/<slug>/entregar`) and
// its form, which makes a new link or revokes the live one. As the request's Conta: only a keeper of the Pessoa finds
// her. Server only.

/** What the keeper's page shows: the Pessoa's name and her link's state;
 * `'unknown'` when the Conta does not keep her, null when the engine
 * failed. */
export type ClaimKeeperPage = {
  name: string
  state: ClaimLinkState
  /** The address of the link just made, shown once. */
  address: string | null
}

export async function claimKeeperPage(
  person: string,
  engine: Engine,
  fresh: { chave?: string; origin?: string } = {},
): Promise<ClaimKeeperPage | 'unknown' | null> {
  const found = await engine.run(resolvePerson(person))
  if (found.exitCode !== 0) {
    if (found.output.error.code === 'unknown_person') return 'unknown'
    logEngineError(found)
    return null
  }
  const state = await engine.run(claimLinkState(found.output.slug))
  const { chave, origin } = fresh
  if (state.exitCode === 0)
    return {
      name: found.output.name,
      state: state.output,
      address: chave && origin ? claimAddress(chave, origin) : null,
    }
  logEngineError(state)
  return null
}

/** `POST /pessoas/<slug>/entregar`: `criar` makes a new link (the one
 * before stops working) and goes back with its address in the query, shown
 * once; `revogar` revokes the live one. Only a Dono, only a form of this
 * site. */
export async function claimKeeperAction(
  request: Pick<ClaimKeeperActionCommand, 'headers' | 'data'>,
  person: string,
  owner: Owner | null,
  engine: Engine,
  site: { origin: string | undefined; database: string },
): Promise<Result> {
  const poster = authorize(request, owner, site.origin)
  if (isResult(poster)) return poster
  const action = request.data.action
  const back = (query: Record<string, string>) =>
    destination(claimKeeperPath(person, query))
  if (action === 'revogar') {
    const done = await engine.run(revokeClaimLinks({ person }))
    return done.exitCode === 0
      ? back({ feito: 'revogado' satisfies ClaimKeeperNotice })
      : claimLinkKeeperRefused(done, back)
  }
  if (action !== 'criar') return back({ erro: 'pedido' })
  const made = await engine.run(createClaimLink({ person }))
  if (made.exitCode !== 0) return claimLinkKeeperRefused(made, back)
  const chave = signed(made.output.token, site.database)
  if (chave === null) return back({ erro: 'indisponivel' })
  return back({ feito: 'criado' satisfies ClaimKeeperNotice, chave })
}

function claimLinkKeeperRefused(
  outcome: Parameters<typeof failureOf>[0],
  back: (query: Record<string, string>) => Result,
) {
  if (outcome.output.error.code === 'unknown_person')
    return destination('/pessoas?erro=pessoa')
  if (outcome.output.error.code === 'invalid_usage')
    return back({ erro: 'dono' })
  logEngineError(outcome)
  return back({ erro: failureOf(outcome) })
}

/** The keeper's page for the app. */
export const appClaimKeeperPage = (person: string, chave?: string) =>
  claimKeeperPage(person, appEngine(), {
    chave,
    origin: serverEnv().APP_ORIGIN,
  })

/** The keeper's form route for the app. */
export const serveClaimKeeperAction = async (
  request: ClaimKeeperActionCommand,
  person: string,
) => {
  const { owner, origin } = await identity(request.http)
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const prompt = confirmation(request.http, {
    action: 'entregar',
    target: person,
    input: request.data,
  })
  if (prompt) return destination(prompt)
  return runClaimKeeperAction(request, person, poster, origin)
}

/** The keeper's form over the app's engine, its Google done. */
export const runClaimKeeperAction = (
  request: Pick<ClaimKeeperActionCommand, 'headers' | 'data'>,
  person: string,
  owner: Owner | null,
  origin: string | undefined,
) =>
  claimKeeperAction(request, person, owner, appEngine(), {
    origin,
    database: serverEnv().AUTH_DATABASE_PATH,
  })

// "Excluir minha conta" (#606): the confirmation page's data and its POST. The engine deletes her data
// (`deleteMyAccount`); then the app takes the rest out of auth.sqlite: her Trakt connection (the token revoked on
// Trakt first), every login and MCP grant of the Conta. The browser lands on the login page, logged out. Server only.

/** What the page shows before she types her handle; null when the engine
 * refuses (the git store, no Conta). */
export async function appAccountDeletion(owner: Owner) {
  const outcome = await appEngine().run(accountDeletion, {
    owner: owner.person,
  })
  return outcome.exitCode === 0 ? outcome.output : null
}

/** The page of Excluir minha conta, with `error`: the sign-up step's
 * (#2534) for a Conta that has not given it. */
const deletionPage = async (request: Request) => {
  const page = (await currentOwner(request))
    ? ACCOUNT_DELETION_PAGE
    : CONSENT_DELETION_PAGE
  return (error: AccountDeletionError) => destination(`${page}?erro=${error}`)
}

/** What goes for the Conta of `request`, with or without the sign-up step
 * (#2534); undefined with no Conta logged in, null when this server cannot
 * delete one. */
export async function consentAccountDeletion(request: Request) {
  const holder = await currentRightsHolder(request)
  return holder ? appAccountDeletion(holder) : undefined
}

/** Excluir minha conta's form. Her right (LGPD art. 18): it runs before
 * the sign-up step too (#2534). */
export async function serveAccountDeletion(request: Request, confirm: string) {
  const owner = await currentRightsHolder(request)
  const poster = authorize(request, owner, serverEnv().APP_ORIGIN)
  if (isResult(poster)) return poster
  // A slip of the handle is hers to fix before the trip to Google; the
  // engine checks it again.
  if (confirm !== poster.person) return (await deletionPage(request))('handle')
  const prompt = confirmation(request, {
    action: 'conta',
    target: poster.person,
    input: { confirm },
  })
  if (prompt) return destination(prompt)
  const { answer, cookie } = await runAccountDeletion(request, poster, confirm)
  if (cookie) setResponseHeader('Set-Cookie', cookie)
  return answer
}

const logLeftover = (error: unknown) =>
  console.error('account deletion: a step after it failed', error)

/** Deletes the Conta of `poster`, its Google done: where the browser goes,
 * and the cookie that logs it out. */
export async function runAccountDeletion(
  request: Request,
  poster: Owner,
  confirm: string,
): Promise<{ answer: Result; cookie?: string }> {
  const page = await deletionPage(request)
  const back = (error: AccountDeletionError) => ({ answer: page(error) })
  // The login found her Conta (`auth.ts`); the engine runs as it.
  const account = requestAccount()
  if (account === undefined) return back('indisponivel')

  const outcome = await appEngine().run(deleteMyAccount({ confirm }), {
    owner: poster.person,
  })
  if (outcome.exitCode !== 0) {
    const { code, reason } = outcome.output.error
    if (reason === 'wrong_handle') return back('handle')
    if (reason === 'git_store') return back('indisponivel')
    // The code only: the message can have a slug.
    console.error('account deletion: the engine refused it', code)
    return back(failureOf(outcome))
  }

  // The Conta is gone, so her logins go whatever else fails. `disconnect`
  // takes each service's tokens out of auth.sqlite before its first wait, ahead of
  // `eraseAccount`, which would drop them unrevoked.
  const trakt = traktOptions(serverEnv())
  const revoked = trakt && new Trakt(trakt).disconnect(poster)
  const simkl = simklOptions(serverEnv())
  const aniList = aniListOptions(serverEnv())
  const kitsu = kitsuOptions(serverEnv())
  const leaving = Promise.all([
    revoked,
    simkl && new Simkl(simkl).disconnect(poster),
    aniList && new AniListLogin(aniList).disconnect(poster),
    kitsu && new Kitsu(kitsu).disconnect(poster),
  ]).catch(logLeftover)
  const cookie = authFromEnvironment().eraseAccount({
    account,
    email: poster.email,
    people: outcome.output.people,
  })
  await leaving
  forgetGoneHouseholds(outcome.output.households)
  return { answer: destination(`/entrar?${ACCOUNT_DELETED}`), cookie }
}

// "Restaurar de um pacote" (#642, map #461): the ZIP of "Baixar meus dados" sent back. The upload is a dry run
// (`restoreMyData` with `dryRun`): the ZIP waits here, in the process, under a random token bound to her Conta, while
// Meu gosto shows what it would bring; the confirm restores that same ZIP and forgets it. A restart or half an hour
// forgets it too, and the confirm then says to send it again. Server only.

/** The engine's restore of a Conta. */
export type RestoreSource = (input: {
  account: string
  zip: Uint8Array
  dryRun: boolean
  author: { name: string; email: string }
}) => Promise<Outcome<RestoreReport>>

const restoreFromEngine =
  (engine: Engine): RestoreSource =>
  ({ account, zip, dryRun, author }) =>
    engine.run(restoreMyData({ account, zip, dryRun, author }))

const LIFETIME_MS = 30 * 60 * 1000

/** The uploads waiting for their confirm, by token. */
export class PendingRestores {
  readonly #uploads = new Map<
    string,
    { account: string; zip: Uint8Array; report: RestoreReport; at: number }
  >()

  constructor(
    private readonly now: () => number = Date.now,
    private readonly most = 20,
  ) {}

  /** Keeps the upload for `account`; gives its token. */
  keep(account: string, zip: Uint8Array, report: RestoreReport): string {
    this.#forgetOld()
    while (this.#uploads.size >= this.most) {
      const [oldest] = this.#uploads.keys()
      if (oldest === undefined) break
      this.#uploads.delete(oldest)
    }
    const token = randomUUID()
    this.#uploads.set(token, { account, zip, report, at: this.now() })
    return token
  }

  /** What the upload would bring, for its own Conta only. */
  preview(account: string, token: string): RestoreReport | null {
    return this.#find(account, token)?.report ?? null
  }

  /** The upload's ZIP, forgotten as it is taken. */
  take(account: string, token: string): Uint8Array | null {
    const found = this.#find(account, token)
    if (found === null) return null
    this.#uploads.delete(token)
    return found.zip
  }

  #find(account: string, token: string) {
    this.#forgetOld()
    const upload = this.#uploads.get(token)
    return upload?.account === account ? upload : null
  }

  #forgetOld() {
    const now = this.now()
    for (const [token, { at }] of this.#uploads)
      if (now - at > LIFETIME_MS) this.#uploads.delete(token)
  }
}

const SLIP = '#meus-dados'

const accountDeleteRefused = (reason: RestoreRefusal) =>
  destination(`${MY_DATA_PAGE}?restauro-erro=${reason}${SLIP}`)

/** The engine's refusal as the page says it. */
const reasonOf = (outcome: Exclude<Outcome<unknown>, { exitCode: 0 }>) => {
  const { reason } = outcome.output.error
  if (reason === 'not_my_data') return 'nao-e-pacote'
  if (reason === 'unknown_version') return 'versao'
  logEngineError(outcome)
  return failureOf(outcome)
}

/** The restore's POST: `acao=previa` with the file `pacote` previews it;
 * `acao=confirmar` with the token `restaurar` restores it. */
export async function restoreAction(
  request: Mutation,
  owner: Owner | null,
  account: string | undefined,
  source: RestoreSource,
  origin: string | undefined,
  pending: PendingRestores,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  if (account === undefined) return accountDeleteRefused('sem-conta')
  const form = request.fields
  const author = { name: poster.name, email: poster.email }
  if (form.get('acao') === 'confirmar') {
    const token = form.get('restaurar')
    const zip = typeof token === 'string' ? pending.take(account, token) : null
    if (zip === null) return accountDeleteRefused('expirou')
    const done = await source({ account, zip, dryRun: false, author })
    if (done.exitCode !== 0) return accountDeleteRefused(reasonOf(done))
    return destination(`${MY_DATA_PAGE}?restauro=feito${SLIP}`)
  }
  const file = form.get('pacote')
  if (!(file instanceof File) || file.size === 0)
    return accountDeleteRefused('sem-arquivo')
  const zip = new Uint8Array(await file.arrayBuffer())
  const preview = await source({ account, zip, dryRun: true, author })
  if (preview.exitCode !== 0) return accountDeleteRefused(reasonOf(preview))
  const token = pending.keep(account, zip, preview.output)
  return destination(`${MY_DATA_PAGE}?restaurar=${token}${SLIP}`)
}

let pending: PendingRestores | undefined
const appPending = () => (pending ??= new PendingRestores())

/** The restore's route for the app. */
export const serveRestore = async (request: Mutation) => {
  const { owner, origin } = await identity(request.http)
  return restoreAction(
    request,
    owner,
    requestAccount(),
    restoreFromEngine(appEngine()),
    origin,
    appPending(),
  )
}

/** The preview under `token`, for the logged-in Conta. */
export const appRestorePreview = (token: string): RestoreReport | null => {
  const account = requestAccount()
  return account === undefined ? null : appPending().preview(account, token)
}
