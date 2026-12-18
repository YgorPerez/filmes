// The Entrada pessoal of the Android phone (#2102, map #2090): what a phone signed in with her own Conta reads under
// `/api/pessoal/<action>`: Você, Amigos and Listas as the site's pages build them (#2155, ADR 0017), and the two
// everyday writes, Seguir and Curtir. The token comes from the MCP connector's OAuth server (`owners.ts`) through its device flow,
// with the `finder` scope only, so it never opens the MCP, and an MCP token never opens these. Only the bearer counts:
// no cookie, so no other site can make a browser ask. Each read runs as her Conta, as the web's, and the engine's
// `canSee` rules stay the engine's. A TV never holds such a token: it pairs with a Casa (ADR 0014).

import { follow, heart, unfollow, unheart, type Engine } from '@filmes/engine'
import type {
  FeedView,
  HistoryView,
  ListPageView,
  ListsView,
  ProfileFollow,
  ProfileView,
  WriteupsView,
} from '@filmes/finder/social-views'
import type { AuthInfo } from '@modelcontextprotocol/server'
import {
  authFromEnvironment,
  FINDER_SCOPE,
  requestLimit,
  type Owner,
  type RequestLimit,
} from './owners'
import { readPersonalStats, yearOf } from './finder-personal-stats'
import {
  feedPage,
  followState,
  historyPage,
  myLists,
  profilePage,
  publicList,
  writeupsPage,
} from './lists'

export type PersonalDeps = {
  /** The OAuth server's check: a live access token and its Conta. */
  verify: (token: string) => Promise<AuthInfo>
  engine: Engine
  /** Reads and writes per Conta, in this process. */
  reads: RequestLimit
  now?: () => number
}

const READS = { max: 120, windowMs: 60_000, waitMs: 60_000 }
/** The `next` of a page (the engine's key), only compared by the engine. */
const CURSOR_MAX = 300
/** A write's JSON body: a handle or a target and a switch. */
const BODY_MAX = 1_000

const reply = (body: unknown, status = 200) =>
  Response.json(body, {
    status,
    headers: { 'Cache-Control': 'private, no-store' },
  })

const bearerToken = (request: Request) =>
  /^Bearer ([\w.~+/-]+=*)$/i.exec(
    request.headers.get('authorization') ?? '',
  )?.[1]

/** Her Conta and Pessoa from what the OAuth server knows of a token, or the refusal. */
function holderOf(auth: AuthInfo | null) {
  const account = auth?.extra?.account
  const owner = auth?.extra?.owner as Owner | undefined
  if (!auth || typeof account !== 'string' || !owner)
    return reply({ error: 'unauthorized' }, 401)
  if (!auth.scopes.includes(FINDER_SCOPE))
    return reply({ error: 'insufficient_scope' }, 403)
  return { account, owner }
}

/** Her Conta and Pessoa from a `finder` token, or the refusal. */
async function holder(request: Request, verify: PersonalDeps['verify']) {
  const token = bearerToken(request)
  if (!token) return reply({ error: 'unauthorized' }, 401)
  return holderOf(await verify(token).catch(() => null))
}

type Signed = { account: string; owner: Owner }

/** The engine as her Conta: every run of the site's builders sees what she
 * sees on the site, and nothing of another Conta. */
const asHer = (engine: Engine, { account, owner }: Signed): Engine => ({
  run: (effect, options) =>
    engine.run(effect, { owner: owner.person, account, ...options }),
  dispose: engine.dispose,
})

/** A query value of the shape it must have: undefined when absent, null
 * when it cannot be one. */
const queryOf = (url: URL, name: string, shape: RegExp) => {
  const value = url.searchParams.get(name)
  if (value === null) return undefined
  return shape.test(value) ? value : null
}

const HANDLE = /^[\w.-]{1,64}$/
const LIST_ID = /^[0-9a-f]{10}$/
const CURSOR = new RegExp(`^[^\\0]{1,${CURSOR_MAX}}$`)

const invalid = () => reply({ error: 'invalid_request' }, 400)
const unavailable = () => reply({ error: 'unavailable' }, 503)

/** A page the site's builder made: what she may not see is the same 404 as
 * what does not exist. */
const page = <T>(built: T | 'unknown' | null) =>
  built === 'unknown'
    ? reply({ error: 'not_found' }, 404)
    : built === null
      ? unavailable()
      : reply(built)

/** A Perfil as `/u/<de>` shows it to her (hers without `de`; with
 * `como=seguidor`, hers as her followers see it), and whether she follows it. */
async function readProfile(url: URL, engine: Engine, signed: Signed) {
  const of = queryOf(url, 'de', HANDLE)
  if (of === null) return invalid()
  const me = signed.owner.person
  const handle = of ?? me
  const asFollower = url.searchParams.get('como') === 'seguidor'
  const her = asHer(engine, signed)
  const [built, follow] = await Promise.all([
    profilePage(
      her,
      handle,
      me,
      asFollower && handle === me ? 'follower' : 'self',
    ),
    followState(her, handle, signed.owner),
  ])
  if (built === 'unknown' || built === null) return page(built)
  return reply({
    ...(built satisfies ProfileView),
    follow,
  } satisfies ProfileFollow & ProfileView)
}

/** A page of a Histórico as the site's shows it: hers, or with `de` the one
 * of that Perfil she may see. */
async function readHistory(url: URL, engine: Engine, signed: Signed) {
  const of = queryOf(url, 'de', HANDLE)
  const before = queryOf(url, 'antes', CURSOR)
  if (of === null || before === null) return invalid()
  const me = signed.owner.person
  const built = await historyPage(asHer(engine, signed), of ?? me, me, before)
  return page<HistoryView>(built)
}

async function readStats(url: URL, engine: Engine, { account, owner }: Signed) {
  const year = yearOf(url)
  if (year === undefined) return invalid()
  const stats = await readPersonalStats(
    engine,
    { account, person: owner.person },
    year,
  )
  return stats ? reply(stats) : unavailable()
}

/** Her Listas, as "Suas Listas" on the site lists them. */
async function readLists(_url: URL, engine: Engine, signed: Signed) {
  const lists = await myLists(asHer(engine, signed), signed.owner)
  if (lists === null) return unavailable()
  return reply({ person: signed.owner.person, lists } satisfies ListsView)
}

/** One Lista of hers, or with `de` of that Perfil, as `/u/<de>/lista/<id>`
 * shows it to her. */
async function readList(url: URL, engine: Engine, signed: Signed) {
  const of = queryOf(url, 'de', HANDLE)
  const id = queryOf(url, 'id', LIST_ID)
  if (of === null || !id) return invalid()
  const me = signed.owner.person
  return page<ListPageView>(
    await publicList(asHer(engine, signed), of ?? me, id, me),
  )
}

/** Her Feed (Seguindo), as the site's: who she follows, Bloqueio and Oculto out. */
async function readFeed(url: URL, engine: Engine, signed: Signed) {
  const before = queryOf(url, 'antes', CURSOR)
  if (before === null) return invalid()
  const me = signed.owner.person
  return page<FeedView>(await feedPage(asHer(engine, signed), me, before))
}

/** The Resenhas tab of Amigos, as the site's. */
async function readWriteups(url: URL, engine: Engine, signed: Signed) {
  const cursor = queryOf(url, 'antes', CURSOR)
  if (cursor === null) return invalid()
  const me = signed.owner.person
  return page<WriteupsView>(
    await writeupsPage(asHer(engine, signed), me, cursor),
  )
}

const READERS = {
  perfil: readProfile,
  historico: readHistory,
  listas: readLists,
  lista: readList,
  feed: readFeed,
  resenhas: readWriteups,
  estatisticas: readStats,
} satisfies Record<
  string,
  (url: URL, engine: Engine, signed: Signed) => Promise<Response>
>

/** A write the engine refused: what she may not see is a 404, a request it
 * cannot take (her own Perfil, her own watch) a 400. */
function refused(output: { error: { code: string } }) {
  if (output.error.code === 'not_found')
    return reply({ error: 'not_found' }, 404)
  if (output.error.code === 'invalid_usage') return invalid()
  return unavailable()
}

type Body = Record<string, unknown>

/** Seguir and Deixar de seguir on a Perfil, as the Perfil's button. */
async function writeFollow(body: Body, engine: Engine, signed: Signed) {
  const { handle, on } = body
  if (typeof handle !== 'string' || !HANDLE.test(handle)) return invalid()
  if (typeof on !== 'boolean') return invalid()
  const { name, email } = signed.owner
  const input = { handle, author: { name, email } }
  const done = await asHer(engine, signed).run(
    on ? follow(input) : unfollow(input),
  )
  return done.exitCode === 0 ? reply({ following: on }) : refused(done.output)
}

/** A Curtida on an item, or taking it back, as the item's page does. */
async function writeHeart(body: Body, engine: Engine, signed: Signed) {
  const { target, on } = body
  if (typeof target !== 'string' || target.length > 200) return invalid()
  if (typeof on !== 'boolean') return invalid()
  const { name, email } = signed.owner
  const input = { target, author: { name, email } }
  const done = await asHer(engine, signed).run(
    on ? heart(input) : unheart(input),
  )
  return done.exitCode === 0 ? reply({ hearted: on }) : refused(done.output)
}

const WRITERS = {
  seguir: writeFollow,
  curtir: writeHeart,
} satisfies Record<
  string,
  (body: Body, engine: Engine, signed: Signed) => Promise<Response>
>

/** The JSON object of a write, or null. */
async function bodyOf(request: Request): Promise<Body | null> {
  const text = await request.text().catch(() => '')
  if (text.length > BODY_MAX) return null
  try {
    const value: unknown = JSON.parse(text)
    return value instanceof Object && !Array.isArray(value)
      ? (value as Body)
      : null
  } catch {
    return null
  }
}

type Read = (typeof READERS)[keyof typeof READERS]
type Write = (typeof WRITERS)[keyof typeof WRITERS]

/** What answers `action` with this verb: a read on GET, a write on POST. */
function handlerOf(
  action: string,
  method: string,
): { read: Read } | { write: Write } | Response {
  const read = Object.hasOwn(READERS, action)
    ? READERS[action as keyof typeof READERS]
    : undefined
  const write = Object.hasOwn(WRITERS, action)
    ? WRITERS[action as keyof typeof WRITERS]
    : undefined
  if (!read && !write) return reply({ error: 'not_found' }, 404)
  if (method === 'GET' && read) return { read }
  if (method === 'POST' && write) return { write }
  return reply({ error: 'method' }, 405)
}

/** One request of a phone with the Entrada pessoal. */
export async function personalRequest(
  request: Request,
  action: string,
  { verify, engine, reads, now = Date.now }: PersonalDeps,
) {
  const handler = handlerOf(action, request.method)
  if (handler instanceof Response) return handler
  const signed = await holder(request, verify)
  if (signed instanceof Response) return signed
  const time = now()
  if (reads.waiting(signed.account, time)) return reply({ error: 'busy' }, 429)
  reads.count(signed.account, time)
  if ('read' in handler)
    return handler.read(new URL(request.url), engine, signed)
  const body = await bodyOf(request)
  return body ? handler.write(body, engine, signed) : invalid()
}

const appReads = requestLimit(READS)

/** `personalRequest` with the app's OAuth server and engine, which the caller gives (`mcp-endpoint.ts`). */
export function servePersonal(
  request: Request,
  action: string,
  engine: Engine,
) {
  const oauth = authFromEnvironment().oauth
  if (!oauth) return reply({ error: 'unavailable' }, 503)
  return personalRequest(request, action, {
    verify: (token) => oauth.verifyAccessToken(token),
    engine,
    reads: appReads,
  })
}
