// The Entrada pessoal of the Android phone (#2102, map #2090): what a phone signed in with her own Conta reads and
// does under `/api/pessoal/<action>`. Você, Amigos and Listas (#2155) are the site's own view models
// (`finder-social.ts`), and her Estatísticas their compact summary. The token comes from the MCP connector's OAuth
// server (`owners.ts`) through its device flow, with the `finder` scope only, so it never opens the MCP, and an MCP
// token never opens these. Only the bearer counts: no cookie, so no other site can make a browser ask. Each read and
// action runs as her Conta, as the web's, and the engine's `canSee` rules stay the engine's. A TV never holds such a
// token: it pairs with a Casa (ADR 0014).
//
// The other bearer is the Casa's (#3680, ADR 0021): a device in the profile of someone of the Casa, named by
// `x-finder-profile` and with the proof of her PIN when she has one, reads and writes what is hers. Nobody signed in
// there, so what takes her own sign-in is closed (`OPEN_TO_CASA`).

import { PAGE_PROFILE } from '@filmes/finder/web-profile'
import { BORROWED_PROFILE } from '#/content/profile-reasons'
import { deviceProfile, withinLimit } from './device-profile'
import { statsKindOf } from '@filmes/finder/stats-kind'
import { asHolder, cursorsOf } from './finder-cursors'
import {
  episodeKey,
  changeEpisodes,
  trackingChoices,
  trackEpisode,
} from './episode-marks'
import {
  correctEpisode,
  dismissPlayback,
  subtitleAppearanceSet,
  type Engine,
} from '@filmes/engine'
import type { AuthInfo } from '@modelcontextprotocol/server'
import {
  authFromEnvironment,
  FINDER_SCOPE,
  requestLimit,
  type Owner,
  type RequestLimit,
} from './owners'
import {
  approveOwnProfile,
  failureReportSettings,
  ownToWatch,
  validFilmId,
} from './households'
import { playbackReport } from './playback-report'
import { valueOrCode } from './engine-log'
import { personalShowProgress } from './title-page'
import { phoneHouseholdShare } from './finder-household-share'
import { invalid, reply, unavailable } from './app-reply'
import {
  readHouseholdPeriod,
  readPersonalStats,
  yearOf,
} from './finder-personal-stats'
import { readStatsPart, visibleTo } from './finder-stats'
import {
  isSocialAction,
  socialAction,
  SOCIAL_READERS,
  type SocialCaller,
} from './finder-social'
import {
  isSessionAction,
  sessionAction,
  SESSION_READERS,
} from './finder-sessions'
import { importBody } from './finder-upload'
import { accountZip, personCsv } from '../../server/account-zip'
import { serverEnv } from './server-env'

import { finderImport } from './finder-import'
import { readServicesSoon } from './service-pages'
import { phoneServiceAct, phoneServices } from './finder-services'
import { applyEdit } from './personal-edits'

export type PersonalDeps = {
  editLock?: string
  /** The OAuth server's check: a live access token and its Conta. */
  verify: (token: string) => Promise<AuthInfo>
  engine: Engine
  /** Reads per Conta, in this process. */
  reads: RequestLimit
  /** She opened the app, by any read of it. */
  opened?: (person: string) => void
  /** Actions per Conta, in this process; apart from the reads. */
  writes?: RequestLimit
  /** Seals the `next` of the Amigos pages (the Session link's key, `signingKey`). */
  cursorKey: Uint8Array
  /** A one-use link that signs a browser into her Conta on a page of the site (`Auth.siteLink`, #2173), or null for
   * a path it refuses. */
  siteLink?: (
    holder: { account: string; email: string },
    path: unknown,
  ) => string | null
  /** Site links per Conta, in this process. */
  siteLinks?: RequestLimit
  now?: () => number
}

const READS = { max: 120, windowMs: 60_000, waitMs: 60_000 }
const WRITES = { max: 30, windowMs: 60_000, waitMs: 60_000 }
const SITE_LINKS = { max: 10, windowMs: 10 * 60_000, waitMs: 10 * 60_000 }
const DIAGNOSTIC = 'diagnostico'
const SITE = 'site'
const SERVICES = 'servicos'
const SERVICE_ACT = 'servico'
const HOUSEHOLD = 'casa'

const bearerToken = (request: Request) =>
  /^Bearer ([\w.~+/-]+=*)$/i.exec(
    request.headers.get('authorization') ?? '',
  )?.[1]

/** The ChatGPT pilot has the Sessions tools only (ADR 0007). */
const opensPersonal = ({ scopes, extra }: AuthInfo) =>
  scopes.includes(FINDER_SCOPE) && extra?.chatgpt !== true

/** Her Conta and Pessoa from what the OAuth server knows of a token, or the refusal. */
function holderOf(auth: AuthInfo | null) {
  const account = auth?.extra?.account
  const owner = auth?.extra?.owner as Owner | undefined
  if (!auth || typeof account !== 'string' || !owner)
    return reply({ error: 'unauthorized' }, 401)
  if (!opensPersonal(auth)) return reply({ error: 'insufficient_scope' }, 403)
  return {
    account,
    owner,
    clientId: auth.clientId,
    grantedAt: auth.extra?.grantedAt,
  }
}

/** Her Conta and Pessoa from a `finder` token, or the refusal. */
async function holder(request: Request, verify: PersonalDeps['verify']) {
  const token = bearerToken(request)
  if (!token) return reply({ error: 'unauthorized' }, 401)
  return holderOf(await verify(token).catch(() => null))
}

/** Her Estatísticas as the site's page has them (#3195). */
async function readWholeStats(url: URL, engine: Engine, self: string) {
  const people = await visibleTo(engine)
  const part =
    people &&
    (await readStatsPart(
      { engine, self, people, account: true },
      Object.fromEntries(url.searchParams),
    ))
  if (part === 'invalid') return reply({ error: 'invalid_request' }, 400)
  if (part === 'unknown') return reply({ error: 'not_found' }, 404)
  return part ? reply(part) : reply({ error: 'unavailable' }, 503)
}

/** With `como`, the page's; the APKs from before it ask for the summary. */
const readStats = (url: URL, engine: Engine, { owner }: SocialCaller) =>
  (url.searchParams.has('como') ? readWholeStats : readStatsSummary)(
    url,
    engine,
    owner.person,
  )

/** The Retrospectiva a read asks for, with the kind it tells (#3323): null
 * for none, undefined for a kind that is not one. */
function reviewAsked({ searchParams }: URL) {
  if (searchParams.get('retrospectiva') !== '1') return null
  const word = searchParams.get('alvo')
  if (word === null) return { kind: null }
  const kind = statsKindOf(word)
  return kind && { kind }
}

/** What a query of the summary asks for; null for one no app sends. */
function summaryAsked(url: URL) {
  const year = yearOf(url)
  const review = reviewAsked(url)
  const household = url.searchParams.get('casa')
  const people = url.searchParams.get('p')
  if (year === undefined || review === undefined) return null
  if (review && year === null) return null
  if (household !== null && people !== null) return null
  return { year, review, household, people }
}

async function readStatsSummary(url: URL, engine: Engine, self: string) {
  const asked = summaryAsked(url)
  if (!asked) return reply({ error: 'invalid_request' }, 400)
  const { year, review, household, people } = asked
  const stats =
    household !== null
      ? await readHouseholdPeriod(engine, self, household, year, !!review)
      : await readPersonalStats(engine, self, year, people, undefined, review)
  if (stats === 'unknown') return reply({ error: 'not_found' }, 404)
  return stats ? reply(stats) : reply({ error: 'unavailable' }, 503)
}

async function readProgress(url: URL, engine: Engine, { owner }: SocialCaller) {
  const id = url.searchParams.get('id')
  if (!id) return reply({ error: 'invalid_request' }, 400)
  if (url.searchParams.get('mostrar') === 'episodios')
    return reply({
      person: owner.person,
      choices: await trackingChoices(engine, owner.person, id),
    })
  const progress = await personalShowProgress(engine, id, owner)
  return progress ? reply(progress) : reply({ error: 'unavailable' }, 404)
}

function validTitleId(value: unknown, pattern: RegExp): value is string {
  return typeof value === 'string' && pattern.test(value)
}

async function changeProgress(
  request: Request,
  engine: Engine,
  { owner, account }: { owner: Owner; account: string },
  key: Uint8Array,
) {
  const body: unknown = await request.json().catch(() => null)
  if (!record(body) || body.person !== owner.person)
    return reply({ error: 'forbidden' }, 403)
  if (validFilmId(body.hide)) {
    const result = await engine.run(
      dismissPlayback(null, owner.person, body.hide),
    )
    return valueOrCode('dismissPlayback', result)
      ? reply({ ok: true })
      : invalid()
  }
  if (validTitleId(body.remove, /^tt[0-9]+$/))
    return removeEpisode(engine, owner, body.remove)
  if (body.tracking === true)
    return (await trackEpisode(engine, owner, body))
      ? reply({ ok: true })
      : reply({ error: 'invalid_request' }, 400)
  return changeEpisodes(body, engine, owner, account, key)
}

async function removeEpisode(engine: Engine, owner: Owner, episode: string) {
  const result = await engine.run(
    correctEpisode({
      person: owner.person,
      author: { name: owner.name, email: owner.email },
      episode,
    }),
  )
  return result.exitCode === 0
    ? reply({ ok: true })
    : reply({ error: 'forbidden' }, 403)
}

/** Her Para ver (#3682), by the words of the site's address. */
async function readToWatch(url: URL, engine: Engine, { owner }: SocialCaller) {
  const page = await ownToWatch(
    engine,
    { person: owner.person },
    Object.fromEntries(url.searchParams),
  )
  if (page.exitCode === 0) return reply(page.output)
  return page.output.error.code === 'invalid_usage' ? invalid() : unavailable()
}

const READERS = {
  progresso: readProgress,
  'para-ver': readToWatch,
  ...SOCIAL_READERS,
  ...SESSION_READERS,
  estatisticas: readStats,
  // Her connected services (#4231): of her Conta alone, never in a profile a
  // device opened (`opensToCasa`).
  [SERVICES]: async (_url, _engine, { owner }) =>
    reply(await phoneServices(owner)),
} satisfies Record<
  string,
  (url: URL, engine: Engine, caller: SocialCaller) => Promise<Response>
>

const isRead = (action: string): action is keyof typeof READERS =>
  Object.hasOwn(READERS, action)

/** Whether `limit` lets her Conta go on now, counting this one. */
function allowed(limit: RequestLimit, account: string, time: number) {
  if (limit.waiting(account, time)) return false
  limit.count(account, time)
  return true
}

/** `POST /api/pessoal/site` (#2173): `{ path }` gives `{ url }`, a link the phone opens in the browser. Each one
 * counts, a refused path too. */
async function siteLinkFor(
  request: Request,
  { account, owner }: { account: string; owner: Owner },
  deps: PersonalDeps,
) {
  const { siteLink, siteLinks = appSiteLinks, now = Date.now } = deps
  if (!siteLink) return reply({ error: 'unavailable' }, 503)
  if (!allowed(siteLinks, account, now())) return reply({ error: 'busy' }, 429)
  const body: unknown = await request.json().catch(() => null)
  const path =
    body && typeof body === 'object' && 'path' in body ? body.path : undefined
  const url =
    typeof path === 'string'
      ? siteLink({ account, email: owner.email }, path)
      : null
  return url ? reply({ url }) : reply({ error: 'invalid_request' }, 400)
}

function isWrite(action: string) {
  return (
    isSessionAction(action) ||
    isSocialAction(action) ||
    [
      'pacote',
      'exportar',
      'importar',
      'editar',
      'marcar',
      'aparencia',
      HOUSEHOLD,
      'autorizar-perfil',
      'relatorios',
      SERVICE_ACT,
      SITE,
      DIAGNOSTIC,
    ].includes(action)
  )
}

type Holder = Exclude<ReturnType<typeof holderOf>, Response>

async function confirmedZip(
  request: Request,
  as: Engine,
  signed: Holder,
  { verify, now = Date.now }: PersonalDeps,
) {
  const confirmation = request.headers.get('X-Finder-Confirmation')
  if (!confirmation || confirmation === bearerToken(request))
    return reply({}, 403)
  const second = holderOf(await verify(confirmation).catch(() => null))
  if (
    second instanceof Response ||
    second.clientId === signed.clientId ||
    typeof second.grantedAt !== 'number' ||
    second.grantedAt <= now() - 300_000 ||
    second.account !== signed.account ||
    second.owner.person !== signed.owner.person
  )
    return reply({}, 403)
  return accountZip(as, signed.account, signed.owner, await importBody(request))
}

async function edited(
  request: Request,
  as: Engine,
  owner: Owner,
  deps: PersonalDeps,
) {
  const edit = (await request.json()) as import('@filmes/finder/edits').Edit
  return reply(
    await applyEdit(edit, {
      owner,
      engine: as,
      path: deps.editLock ?? serverEnv().AUTH_DATABASE_PATH + '.edits.lock',
    }),
  )
}

async function reportSettings(request: Request, as: Engine, person: string) {
  const body: unknown = await request.json().catch(() => null)
  return record(body)
    ? failureReportSettings(as, person, body)
    : reply({ error: 'invalid_request' }, 400)
}

/** Whether her sign-in still stands, asked again before it gives something
 * away or keeps it. */
const stillSigned =
  (request: Request, signed: Holder, { verify }: PersonalDeps) =>
  async () => {
    const again = await holder(request, verify)
    return (
      !(again instanceof Response) &&
      again.account === signed.account &&
      again.owner.person === signed.owner.person
    )
  }

/** What she does with a connected service (#4231). Her password of one passes
 * here once, and no answer nor log has it. */
async function serviceAct(
  request: Request,
  signed: Holder,
  deps: PersonalDeps,
) {
  const body: unknown = await request.json().catch(() => null)
  if (!record(body)) return invalid()
  const { person, email } = signed.owner
  const done = await phoneServiceAct(
    { person, email, live: stillSigned(request, signed, deps) },
    body,
  )
  return reply(done, 'error' in done ? 400 : 200)
}

/** Entrar na Casa of a Casa of hers (#3206). */
async function sharedHousehold(
  request: Request,
  engine: Engine,
  signed: Holder,
  deps: PersonalDeps,
) {
  const { body, status } = await phoneHouseholdShare({
    engine,
    person: signed.owner.person,
    body: await request.json().catch(() => null),
    live: stillSigned(request, signed, deps),
  })
  return reply(body, status)
}

/** What a device does in a profile of its Casa besides the reads, the Sessões and Amigos. What is not here takes her
 * own sign-in: her data, a page of the site, an approval, the Casa's password, what her Conta chose to report. */
const OPEN_TO_CASA = new Set(['importar', 'editar', 'marcar', 'aparencia'])

const opensToCasa = (action: string) =>
  (isRead(action) && action !== SERVICES) ||
  isSessionAction(action) ||
  isSocialAction(action) ||
  OPEN_TO_CASA.has(action)

/** One request of a device in the profile of `person`. */
async function openedRequest(
  request: Request,
  action: string,
  person: string,
  deps: PersonalDeps,
) {
  const { engine, cursorKey, now = Date.now } = deps
  const read = isRead(action)
  if (!opensToCasa(action)) return reply({ error: BORROWED_PROFILE }, 403)
  const profile = await deviceProfile(engine, bearerToken(request), person)
  if (profile instanceof Response) return profile
  const { owner, as } = profile
  // Apart from her own phone's, which nobody here can hold back.
  const key = 'casa:' + person
  const limit = read ? deps.reads : (deps.writes ?? appWrites)
  if (!allowed(limit, key, now())) return reply({ error: 'busy' }, 429)
  const url = new URL(request.url)
  const asked = read
    ? Object.fromEntries(url.searchParams)
    : action === 'importar'
      ? undefined
      : ((await request
          .clone()
          .json()
          .catch(() => null)) as unknown)
  return withinLimit(profile, asked, () =>
    read
      ? READERS[action](url, as, {
          owner,
          account: key,
          ...cursorsOf(cursorKey, key),
        })
      : ordinaryWrite(request, action, as, { owner, account: key }, deps),
  )
}

/** What she does with what is hers, whoever opened her profile. */
async function ordinaryWrite(
  request: Request,
  action: string,
  as: Engine,
  signed: Pick<Holder, 'owner' | 'account'>,
  deps: PersonalDeps,
) {
  const { owner } = signed
  if (action === 'importar')
    return finderImport(as, owner, await importBody(request))
  if (action === 'editar') return edited(request, as, owner, deps)
  if (action === 'marcar')
    return changeProgress(request, as, signed, deps.cursorKey)
  if (action === 'aparencia') return saveAppearance(request, as, owner.person)
  if (isSocialAction(action)) return socialAction(action, request, as, owner)
  return isSessionAction(action)
    ? sessionAction(action, request, as, owner)
    : invalid()
}

/** One request of an app under `/api/pessoal`: a GET reads, a POST does. */
export async function personalRequest(
  request: Request,
  action: string,
  deps: PersonalDeps,
) {
  const { verify, engine, reads, cursorKey, now = Date.now } = deps
  const read = isRead(action)
  if (!read && !isWrite(action)) return reply({ error: 'not_found' }, 404)
  if (request.method !== (read ? 'GET' : 'POST'))
    return reply({ error: 'method' }, 405)
  const opened = request.headers.get(PAGE_PROFILE)
  if (opened !== null) return openedRequest(request, action, opened, deps)
  const signed = await holder(request, verify)
  if (signed instanceof Response) return signed
  if (action === SITE) return siteLinkFor(request, signed, deps)
  const as = asHolder(engine, signed)
  if (!read) {
    if (!allowed(deps.writes ?? appWrites, signed.account, now()))
      return reply({ error: 'busy' }, 429)
    if (action === DIAGNOSTIC)
      return playbackReport(
        as,
        signed.owner,
        await request.json().catch(() => {
          // Parsing details can contain private input. Only the 400 matters.
          return null
        }),
      )
    if (action === 'pacote') return confirmedZip(request, as, signed, deps)
    if (action === 'exportar')
      return personCsv(
        as,
        signed.account,
        signed.owner.person,
        await request.json().catch(() => null),
      )
    if (action === 'relatorios')
      return reportSettings(request, as, signed.owner.person)
    if (action === HOUSEHOLD) return sharedHousehold(request, as, signed, deps)
    if (action === SERVICE_ACT) return serviceAct(request, signed, deps)
    if (action === 'autorizar-perfil')
      return approveOwnProfile(
        engine,
        signed.owner,
        await request.json().catch(() => null),
      )
    return ordinaryWrite(request, action, as, signed, deps)
  }
  if (!allowed(reads, signed.account, now()))
    return reply({ error: 'busy' }, 429)
  deps.opened?.(signed.owner.person)
  return READERS[action](new URL(request.url), as, {
    ...signed,
    ...cursorsOf(cursorKey, signed.account),
  })
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

async function saveAppearance(
  request: Request,
  engine: Engine,
  person: string,
) {
  const body: unknown = await request.json().catch(() => null)
  if (!record(body) || body.person !== person)
    return reply({ error: 'forbidden' }, 403)
  if (!record(body.appearance)) return reply({ error: 'invalid_request' }, 400)
  const saved = await engine.run(
    subtitleAppearanceSet({ person, appearance: { ...body.appearance } }),
  )
  return saved.exitCode === 0
    ? reply({ ok: true })
    : reply({ error: 'invalid_request' }, 400)
}

const appReads = requestLimit(READS)
const appWrites = requestLimit(WRITES)
const appSiteLinks = requestLimit(SITE_LINKS)

/** `personalRequest` with the app's OAuth server and engine, which the caller gives (`mcp-endpoint.ts`). */
export function servePersonal(
  request: Request,
  action: string,
  engine: Engine,
) {
  const auth = authFromEnvironment()
  const { oauth } = auth
  const cursorKey = episodeKey()
  if (!oauth || !cursorKey) return reply({ error: 'unavailable' }, 503)
  return personalRequest(request, action, {
    verify: (token) => oauth.verifyAccessToken(token),
    engine,
    reads: appReads,
    writes: appWrites,
    cursorKey,
    siteLink: (holder, path) => auth.siteLink(holder, path),
    siteLinks: appSiteLinks,
    opened: readServicesSoon,
  })
}
