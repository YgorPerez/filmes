import { createHash, randomBytes, randomInt } from 'node:crypto'
import { renderSVG } from 'uqr'
import {
  type Engine,
  type Outcome,
  type TvViewer,
  pairTv,
  revokeTv,
  tvProfiles,
  tvSession,
  tvShelves,
  tvTonight,
  tvWatched,
} from '@filmes/engine'
import { type TvCommand } from '#/content/lists'
import { householdPath } from '#/content/session-request'
import { appEngine, appLinkEngine, type PersonIdentity } from './engine'
import {
  authorize,
  destination,
  identity,
  isResult,
  type Result,
} from './form-post'
import {
  attemptLimit,
  type AttemptLimit,
  clientIp,
} from './client-limits'
import { serverEnv } from './server-env'

const response = (body: unknown, status = 200) =>
  Response.json(body, {
    status,
    headers: { 'Cache-Control': 'private, no-store' },
  })
const invalid = () => response({ error: 'invalid_request' }, 400)
const expired = () => response({ error: 'expired' }, 410)
const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
const lifetime = 600
type Pending = {
  client: string
  expires: number
  pollToken: string
  confirming: boolean
  grant?: { deviceToken: string; id: string }
}

type Exchange = {
  readonly now: () => number
  readonly pending: Map<string, Pending>
  readonly attempts: AttemptLimit
}

function prune({ now, pending }: Exchange) {
  const time = now()
  for (const [code, entry] of pending)
    if (time >= entry.expires) pending.delete(code)
}

function newCode(pending: Map<string, Pending>) {
  let code: string
  do {
    code = Array.from(
      { length: 8 },
      () => alphabet[randomInt(alphabet.length)],
    ).join('')
  } while (pending.has(code))
  return code
}

function start(exchange: Exchange, origin: string, client: string) {
  prune(exchange)
  const { pending, now } = exchange
  const mine = [...pending.values()].filter((e) => e.client === client)
  if (pending.size >= 512 || mine.length >= 10)
    return response({ error: 'busy' }, 429)
  const code = newCode(pending)
  const pollToken = randomBytes(32).toString('base64url')
  pending.set(code, {
    client,
    expires: now() + lifetime * 1000,
    pollToken,
    confirming: false,
  })
  const url = origin + '/tv?codigo=' + code
  return response({
    code,
    pollToken,
    url,
    qrSvg: renderSVG(url),
    expiresIn: lifetime,
    interval: 5,
  })
}

function poll(exchange: Exchange, token: string) {
  prune(exchange)
  for (const [code, entry] of exchange.pending) {
    if (entry.pollToken !== token) continue
    if (!entry.grant) return response({ status: 'pending' }, 202)
    exchange.pending.delete(code)
    return response(entry.grant)
  }
  return expired()
}

async function confirm(
  exchange: Exchange,
  { code, household }: { code: string; household: string },
  owner: PersonIdentity,
  engine: Engine,
) {
  prune(exchange)
  const { pending, attempts, now } = exchange
  const entry = pending.get(code)
  if (attempts.waiting(owner.person, now()))
    return destination('/tv?erro=limite')
  if (!entry || entry.confirming || entry.grant) {
    attempts.wrong(owner.person, now())
    return destination('/tv?erro=codigo')
  }
  // Reserve synchronously before yielding to the Casa write.
  entry.confirming = true
  try {
    const paired = await engine.run(pairTv(household), {
      owner: owner.person,
    })
    if (paired.exitCode !== 0) return destination('/tv?erro=casa')
    entry.grant = paired.output
    return destination(householdPath(household) + '?feito=tv')
  } finally {
    entry.confirming = false
  }
}

/** One server process owns the short handshake. Only the Casa grant
 * survives a restart. Never put the poll token or device token in a URL. */
export function tvPairing(now: () => number = Date.now) {
  const exchange: Exchange = {
    now,
    pending: new Map(),
    attempts: attemptLimit({ max: 5, windowMs: 60_000, waitMs: 60_000 }),
  }
  return {
    start: (origin: string, client: string) => start(exchange, origin, client),
    poll: (token: string) => poll(exchange, token),
    confirm: (
      code: string,
      household: string,
      owner: PersonIdentity,
      engine: Engine,
    ) => confirm(exchange, { code, household }, owner, engine),
  }
}

const pairing = tvPairing()

export async function tvAction(
  request: Pick<TvCommand, 'headers' | 'data'>,
  owner: PersonIdentity | null,
  origin: string | undefined,
  engine: Engine,
  exchange: ReturnType<typeof tvPairing>,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const { code, household, device } = request.data
  if (!household || !/^[a-z0-9-]+$/.test(household))
    return destination('/tv?erro=casa')
  if (device) {
    const result = await engine.run(revokeTv(household, device), {
      owner: poster.person,
    })
    return destination(
      result.exitCode === 0
        ? householdPath(household) + '?feito=desconectada'
        : '/tv?erro=casa',
    )
  }
  return exchange.confirm(
    code?.trim().toUpperCase() ?? '',
    household,
    poster,
    engine,
  )
}

export async function serveTvAction(request: TvCommand) {
  const { owner, origin } = await identity(request.http)
  return tvAction(request, owner, origin, appEngine(), pairing)
}

function result(done: Outcome<unknown>) {
  if (done.exitCode === 0) return response(done.output)
  switch (done.output.error.code) {
    case 'not_found':
      return response({ error: 'unauthorized' }, 401)
    case 'invalid_usage':
    case 'unknown_target':
    case 'closed_session':
      return invalid()
    default:
      return response({ error: 'unavailable' }, 503)
  }
}

const object = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const viewer = (v: unknown): v is TvViewer =>
  object(v) &&
  typeof v.person === 'string' &&
  (v.rating === undefined || typeof v.rating === 'number')
const strings = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((a) => typeof a === 'string')

type Play = (
  engine: Engine,
  token: string,
  body: Record<string, unknown>,
) => Promise<Response>

/** The POST operations of a paired TV, by the last segment of the path. */
const PLAY: Readonly<Record<string, Play>> = {
  prateleiras: async (engine, token, { person }) =>
    typeof person === 'string'
      ? result(await engine.run(tvShelves(token, person)))
      : invalid(),
  sessao: async (engine, token, { attendees }) =>
    strings(attendees)
      ? result(await engine.run(tvSession(token, attendees)))
      : invalid(),
  hoje: async (engine, token, { session, film }) =>
    typeof session === 'string' && typeof film === 'string'
      ? result(await engine.run(tvTonight(token, session, film)))
      : invalid(),
  assistida: async (engine, token, { film, viewers }) =>
    typeof film === 'string' && Array.isArray(viewers) && viewers.every(viewer)
      ? result(await engine.run(tvWatched(token, film, viewers)))
      : invalid(),
}

function play(engine: Engine, action: string, token: string, body: unknown) {
  const handle = Object.hasOwn(PLAY, action) ? PLAY[action] : undefined
  if (!handle) return response({ error: 'not_found' }, 404)
  return object(body) ? handle(engine, token, body) : invalid()
}

/** The Casa's debrid service and key (#1812, built apart). Until it
 * lands, a paired TV reads `{debrid: null}`; #1812 reads the service and
 * key of `household` only, never another Casa's. */
async function debrid(engine: Engine, token: string) {
  const profiles = await engine.run(tvProfiles(token))
  if (profiles.exitCode !== 0) return result(profiles)
  return response({ debrid: null })
}

export async function tvRequest(
  request: Request,
  action: string,
  engine: Engine,
  exchange: ReturnType<typeof tvPairing>,
  origin: string | undefined,
) {
  const read = action === 'perfis' || action === 'debrid'
  if (request.method !== (read ? 'GET' : 'POST'))
    return response({ error: 'method' }, 405)
  if (action === 'codigo')
    return origin
      ? exchange.start(
          origin,
          createHash('sha256').update(clientIp(request)).digest('hex'),
        )
      : response({ error: 'unavailable' }, 503)
  const token = /^Bearer ([\w.-]+)$/i.exec(
    request.headers.get('authorization') ?? '',
  )?.[1]
  if (!token) return response({ error: 'unauthorized' }, 401)
  if (action === 'token') return exchange.poll(token)
  if (!/^[a-z0-9-]+\.[\w-]{43}$/.test(token))
    return response({ error: 'unauthorized' }, 401)
  if (action === 'perfis') return result(await engine.run(tvProfiles(token)))
  if (action === 'debrid') return debrid(engine, token)
  const body: unknown = await request.json().catch(() => null)
  return play(engine, action, token, body)
}

export const serveTv = (request: Request, action: string) =>
  tvRequest(request, action, appLinkEngine(), pairing, serverEnv().APP_ORIGIN)
