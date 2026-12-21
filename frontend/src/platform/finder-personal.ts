// The Entrada pessoal of the Android phone (#2102, map #2090): what a phone signed in with her own Conta reads and
// does under `/api/pessoal/<action>`. Você, Amigos and Listas (#2155) are the site's own view models
// (`finder-social.ts`), and her Estatísticas their compact summary. The token comes from the MCP connector's OAuth
// server (`owners.ts`) through its device flow, with the `finder` scope only, so it never opens the MCP, and an MCP
// token never opens these. Only the bearer counts: no cookie, so no other site can make a browser ask. Each read and
// action runs as her Conta, as the web's, and the engine's `canSee` rules stay the engine's. A TV never holds such a
// token: it pairs with a Casa (ADR 0014).

import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
} from 'node:crypto'
import {
  markEpisodes,
  unmarkEpisodes,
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
import { approveOwnProfile } from './households'
import { personalShowProgress } from './title-page'
import { reply } from './app-reply'
import { readPersonalStats, yearOf } from './finder-personal-stats'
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
import { accountZip } from '../../server/account-zip'
import { personCsv } from '../../server/person-csv'
import { serverEnv } from './server-env'
import { signingKey } from './session-link'

import { finderImport } from './finder-import'
import { applyEdit } from './personal-edits'
export type PersonalDeps = {
  editLock?: string
  /** The OAuth server's check: a live access token and its Conta. */
  verify: (token: string) => Promise<AuthInfo>
  engine: Engine
  /** Reads per Conta, in this process. */
  reads: RequestLimit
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
const SITE = 'site'

/** A sealed `next` of Amigos: the engine's key, up to 300, encrypted, in base64url. */
const SEALED_MAX = 512
const NONCE_BYTES = 12
const TAG_BYTES = 16

// The engine's `next` of the Feed and of the Resenhas is its own key, which no client should forge: the phone gets it
// encrypted with a key of this purpose, bound to the read and to her Conta, an opaque `next` that only this server
// opens, and only for her.

const cursorCipherKey = (key: Uint8Array) =>
  createHmac('sha256', key).update('personal-cursor:v1').digest()

function sealCursor(key: Uint8Array, bound: string, cursor: string | null) {
  if (cursor === null) return null
  const nonce = randomBytes(NONCE_BYTES)
  const cipher = createCipheriv('aes-256-gcm', cursorCipherKey(key), nonce)
  cipher.setAAD(Buffer.from(bound))
  const body = Buffer.concat([cipher.update(cursor, 'utf8'), cipher.final()])
  return Buffer.concat([nonce, cipher.getAuthTag(), body]).toString('base64url')
}

/** The engine's key inside a sealed `next` this server gave her for this read, or null. */
function openCursor(key: Uint8Array, bound: string, sealed: string) {
  const bytes = Buffer.from(sealed, 'base64url')
  if (bytes.length <= NONCE_BYTES + TAG_BYTES) return null
  try {
    const decipher = createDecipheriv(
      'aes-256-gcm',
      cursorCipherKey(key),
      bytes.subarray(0, NONCE_BYTES),
    )
    decipher.setAAD(Buffer.from(bound))
    decipher.setAuthTag(bytes.subarray(NONCE_BYTES, NONCE_BYTES + TAG_BYTES))
    return Buffer.concat([
      decipher.update(bytes.subarray(NONCE_BYTES + TAG_BYTES)),
      decipher.final(),
    ]).toString('utf8')
  } catch {
    return null
  }
}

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

/** The engine as her Conta: every call, the site's builders' too, runs as she does on the site. */
const asHolder = (
  engine: Engine,
  { account, owner }: { account: string; owner: Owner },
): Engine => ({
  run: (effect, options) =>
    engine.run(effect, { owner: owner.person, account, ...options }),
  dispose: engine.dispose,
})

/** The sealing of the Amigos cursors, bound to her Conta. */
function cursorsOf(key: Uint8Array, account: string) {
  return {
    openCursor: (read: string, sealed: string | null) => {
      if (sealed === null) return undefined
      if (sealed.length > SEALED_MAX) return null
      return openCursor(key, `${read}\0${account}`, sealed)
    },
    sealCursor: (read: string, next: string | null) =>
      sealCursor(key, `${read}\0${account}`, next),
  }
}

async function readStats(url: URL, engine: Engine, caller: SocialCaller) {
  const year = yearOf(url)
  if (year === undefined) return reply({ error: 'invalid_request' }, 400)
  const stats = await readPersonalStats(
    engine,
    { account: caller.account, person: caller.owner.person },
    year,
  )
  return stats ? reply(stats) : reply({ error: 'unavailable' }, 503)
}

async function readProgress(url: URL, engine: Engine, { owner }: SocialCaller) {
  const id = url.searchParams.get('id')
  if (!id) return reply({ error: 'invalid_request' }, 400)
  const progress = await personalShowProgress(engine, id, owner)
  return progress ? reply(progress) : reply({ error: 'unavailable' }, 404)
}

function progressAction({ show, upTo, undo }: Record<string, unknown>) {
  if (typeof show !== 'string' || !/^tt[0-9]+$/.test(show)) return
  if (typeof undo === 'string' && upTo === undefined) return { show, undo }
  if (typeof upTo === 'string' && undo === undefined) return { show, upTo }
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
  const action = progressAction(body)
  const invalid = () => reply({ error: 'invalid_request' }, 400)
  if (!action) return invalid()
  const { show, upTo, undo } = action
  const by = {
    person: owner.person,
    author: { name: owner.name, email: owner.email },
  }
  // Bind the exact additions to this account and show. An undo never accepts a caller's episode list.
  const bound = 'mark:' + account + '\0' + owner.person + '\0' + show
  if (undo !== undefined) {
    const ids = openCursor(key, bound, undo)
    if (!ids) return invalid()
    const result = await engine.run(
      unmarkEpisodes({ ...by, episodes: ids.split(',') }),
    )
    return result.exitCode === 0 ? reply({ ok: true }) : invalid()
  }
  const result = await engine.run(markEpisodes({ ...by, show, upTo }))
  if (result.exitCode !== 0) return invalid()
  const added = result.output.marked.map((item) => item.episode)
  return reply({
    ok: true,
    undo: sealCursor(key, bound, added.length ? added.join(',') : null),
  })
}

const READERS = {
  progresso: readProgress,
  ...SOCIAL_READERS,
  ...SESSION_READERS,
  estatisticas: readStats,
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
      'autorizar-perfil',
      SITE,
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

/** One request of a phone with the Entrada pessoal: a GET reads, a POST does. */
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
  const signed = await holder(request, verify)
  if (signed instanceof Response) return signed
  if (action === SITE) return siteLinkFor(request, signed, deps)
  const as = asHolder(engine, signed)
  if (!read) {
    if (!allowed(deps.writes ?? appWrites, signed.account, now()))
      return reply({ error: 'busy' }, 429)
    if (action === 'pacote') return confirmedZip(request, as, signed, deps)
    if (action === 'importar')
      return finderImport(as, signed.owner, await importBody(request))
    if (action === 'editar')
      return reply(
        await applyEdit(
          (await request.json()) as import('@filmes/finder/edits').Edit,
          {
            owner: signed.owner,
            engine: as,
            path:
              deps.editLock ?? serverEnv().AUTH_DATABASE_PATH + '.edits.lock',
          },
        ),
      )
    if (action === 'exportar')
      return personCsv(
        as,
        signed.account,
        signed.owner.person,
        await request.json().catch(() => null),
      )
    if (action === 'marcar')
      return changeProgress(request, as, signed, cursorKey)
    if (action === 'aparencia')
      return saveAppearance(request, as, signed.owner.person)
    if (action === 'autorizar-perfil')
      return approveOwnProfile(
        engine,
        signed.owner,
        await request.json().catch(() => null),
      )
    return isSocialAction(action)
      ? socialAction(action, request, as, signed.owner)
      : sessionAction(action, request, as, signed.owner)
  }
  if (!allowed(reads, signed.account, now()))
    return reply({ error: 'busy' }, 429)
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
  const cursorKey = signingKey(serverEnv(process.env).AUTH_DATABASE_PATH, true)
  if (!oauth || !cursorKey) return reply({ error: 'unavailable' }, 503)
  return personalRequest(request, action, {
    verify: (token) => oauth.verifyAccessToken(token),
    engine,
    reads: appReads,
    writes: appWrites,
    cursorKey,
    siteLink: (holder, path) => auth.siteLink(holder, path),
    siteLinks: appSiteLinks,
  })
}
