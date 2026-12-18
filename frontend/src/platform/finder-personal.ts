// The Entrada pessoal of the Android phone (#2102, map #2090): what a phone signed in with her own Conta reads under
// `/api/pessoal/<action>`: her Perfil, Histórico and Listas (#2110). The token comes from the MCP connector's OAuth server (`owners.ts`) through its device flow,
// with the `finder` scope only, so it never opens the MCP, and an MCP token never opens these. Only the bearer counts:
// no cookie, so no other site can make a browser ask. Each read runs as her Conta, as the web's, and the engine's
// `canSee` rules stay the engine's. A TV never holds such a token: it pairs with a Casa (ADR 0014).

import {
  history,
  listGet,
  listsOf,
  publicProfile,
  type Engine,
  type FilmListJson,
} from '@filmes/engine'
import type {
  PersonalHistory,
  PersonalList,
  PersonalListSummary,
  PersonalLists,
  PersonalProfile,
  PersonalWatch,
} from '@filmes/finder/personal'
import type { AuthInfo } from '@modelcontextprotocol/server'
import {
  attemptLimit,
  authFromEnvironment,
  FINDER_SCOPE,
  type AttemptLimit,
  type Owner,
} from './owners'

export type PersonalDeps = {
  /** The OAuth server's check: a live access token and its Conta. */
  verify: (token: string) => Promise<AuthInfo>
  engine: Engine
  /** Reads per Conta, in this process. */
  reads: AttemptLimit
  now?: () => number
}

const READS = { max: 120, windowMs: 60_000, waitMs: 60_000 }
/** The `next` of a history page (the day, the day it entered and the Fato's id), only compared by the engine. */
const CURSOR_MAX = 300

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

const watchOf = (item: {
  film: string
  title: string
  year: number | null
  kind: 'film' | 'show'
  day: string | null
  rating: number | null
  text: string | null
  spoiler: boolean
  rewatch: boolean
  visibility: 'public' | 'private'
  source: { kind: string }
}): PersonalWatch => ({
  film: item.film,
  title: item.title,
  year: item.year,
  kind: item.kind,
  day: item.day,
  rating: item.rating,
  text: item.text,
  spoiler: item.spoiler,
  rewatch: item.rewatch,
  private: item.visibility === 'private',
  source: item.source.kind,
})

type Signed = { account: string; owner: Owner }

async function readProfile(engine: Engine, { account, owner }: Signed) {
  const me = owner.person
  const done = await engine.run(publicProfile({ handle: me, viewer: me }), {
    owner: me,
    account,
  })
  if (done.exitCode !== 0) return reply({ error: 'unavailable' }, 503)
  const { output } = done
  const profile: PersonalProfile = {
    person: output.handle,
    name: output.name,
    memberSince: output.memberSince,
    public: output.public,
    showHistory: output.showHistory ?? true,
    counts: output.counts,
    favorites: output.favorites.map(({ film, title, year }) => ({
      film,
      title,
      year,
    })),
  }
  return reply(profile)
}

/** The `antes` of a history page, or null when it cannot be one. */
function cursorOf(url: URL) {
  const before = url.searchParams.get('antes')
  if (before === null) return undefined
  return before === '' || before.length > CURSOR_MAX ? null : before
}

async function readHistory(
  url: URL,
  engine: Engine,
  { account, owner }: Signed,
) {
  const before = cursorOf(url)
  if (before === null) return reply({ error: 'invalid_request' }, 400)
  const me = owner.person
  const done = await engine.run(
    history({ person: me, viewer: me, ...(before && { before }) }),
    { owner: me, account },
  )
  if (done.exitCode !== 0) return reply({ error: 'unavailable' }, 503)
  const page: PersonalHistory = {
    items: done.output.items.map(watchOf),
    total: done.output.total,
    next: done.output.next,
  }
  return reply(page)
}

/** A Lista's line in her Listas: no films, only how many. */
const listSummaryOf = (list: FilmListJson): PersonalListSummary => ({
  id: list.id,
  owner: list.owner,
  title: list.title,
  description: list.description,
  ranked: list.ranked,
  private: list.visibility === 'private',
  hidden: list.hidden !== undefined,
  editedOn: list.editedOn,
  films: list.items.length,
})

const listOf = (list: FilmListJson): PersonalList => ({
  ...listSummaryOf(list),
  items: list.items.map(({ film, title, year, note }) => ({
    film,
    title,
    year,
    note,
  })),
})

/** A Perfil's handle or a Lista's id from the query; null when it cannot be one. */
const queryOf = (url: URL, name: string, shape: RegExp) => {
  const value = url.searchParams.get(name)
  if (value === null) return undefined
  return shape.test(value) ? value : null
}

const HANDLE = /^[\w.-]{1,64}$/
const LIST_ID = /^[0-9a-f]{10}$/

/** A refusal of the engine: what she may not see is the same 404 as what does not exist. */
const refusalOf = (output: { error: { code: string } }) =>
  output.error.code === 'not_found'
    ? reply({ error: 'not_found' }, 404)
    : reply({ error: 'unavailable' }, 503)

/** Her Listas, or with `de` the ones of that Perfil she may see (`listsOf`, through `canSee`). */
async function readLists(url: URL, engine: Engine, { account, owner }: Signed) {
  const of = queryOf(url, 'de', HANDLE)
  if (of === null) return reply({ error: 'invalid_request' }, 400)
  const me = owner.person
  const handle = of ?? me
  const done = await engine.run(listsOf({ handle, viewer: me }), {
    owner: me,
    account,
  })
  if (done.exitCode !== 0) return refusalOf(done.output)
  const lists: PersonalLists = {
    person: handle,
    lists: done.output.lists.map(listSummaryOf),
  }
  return reply(lists)
}

/** One Lista she may see (`listGet`, through `canSee`), with its films. */
async function readList(url: URL, engine: Engine, { account, owner }: Signed) {
  const id = queryOf(url, 'id', LIST_ID)
  if (!id) return reply({ error: 'invalid_request' }, 400)
  const me = owner.person
  const done = await engine.run(listGet({ id, viewer: me }), {
    owner: me,
    account,
  })
  if (done.exitCode !== 0) return refusalOf(done.output)
  return reply(listOf(done.output))
}

const READERS = {
  perfil: (_url: URL, engine: Engine, signed: Signed) =>
    readProfile(engine, signed),
  historico: readHistory,
  listas: readLists,
  lista: readList,
} satisfies Record<
  string,
  (url: URL, engine: Engine, signed: Signed) => Promise<Response>
>

const isAction = (action: string): action is keyof typeof READERS =>
  Object.hasOwn(READERS, action)

/** One request of a phone with the Entrada pessoal. */
export async function personalRequest(
  request: Request,
  action: string,
  { verify, engine, reads, now = Date.now }: PersonalDeps,
) {
  if (!isAction(action)) return reply({ error: 'not_found' }, 404)
  if (request.method !== 'GET') return reply({ error: 'method' }, 405)
  const signed = await holder(request, verify)
  if (signed instanceof Response) return signed
  const time = now()
  if (reads.waiting(signed.account, time)) return reply({ error: 'busy' }, 429)
  reads.wrong(signed.account, time)
  return READERS[action](new URL(request.url), engine, signed)
}

const appReads = attemptLimit(READS)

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
