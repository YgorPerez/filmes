// Meu gosto's "Avisos neste aparelho" (#582, map #457): the logged-in
// Pessoa's Inscrições de aviso [pushSubscription], read for the page and
// changed by the browser's `fetch` to `/avisos/inscricao` (JSON, this
// site only). She changes only her own: an endpoint of another Pessoa is
// `not_found` (#578). The device label comes from the request's user
// agent (`deviceLabel`). Server only.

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
} from '@filmes/engine'
import { currentOwner } from './auth'
import { appEngine, logEngineError } from './engine'
import { serverEnv } from './server-env'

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

const KINDS = NOTIFICATION_KINDS.map((kind) => kind.name)

const viewOf = (list: ReadonlyArray<PushSubscription>): PushSettingsView => ({
  ready: serverEnv().FILMES_VAPID_CHAVE !== undefined,
  kinds: KINDS,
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
): Promise<PushSettingsView | null> {
  const outcome = await engine.run(pushSubscriptions(person))
  if (outcome.exitCode === 0) return viewOf(outcome.output)
  logEngineError(outcome)
  return null
}

type PushRequest =
  | {
      action: 'subscribe'
      subscription: { endpoint: string; keys: { p256dh: string; auth: string } }
    }
  | { action: 'unsubscribe'; endpoint: string }
  | { action: 'kinds'; endpoint: string; kinds: string[] | null }

export const isText = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0

export const record = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null
    ? (value as Record<string, unknown>)
    : {}

/** The browser's subscription in a posted body, or null. */
export const subscriptionOf = (value: unknown) => {
  const s = record(value)
  const keys = record(s.keys)
  return isText(s.endpoint) && isText(keys.p256dh) && isText(keys.auth)
    ? { endpoint: s.endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } }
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
export const answer = (status: number, body: unknown) =>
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
export async function pushAction(
  request: Request,
  engine: Engine,
  owner: { person: string } | null,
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
  const now = await pushSettings(owner.person, engine)
  return now === null
    ? answer(503, { error: 'indisponível' })
    : answer(200, now)
}

// --- the app's -----------------------------------------------------------------

/** Her browsers, for Meu gosto. */
export const appPushSettings = (person: string) =>
  pushSettings(person, appEngine())

/** `/avisos/inscricao`, for the app. */
export const servePush = async (request: Request) =>
  pushAction(
    request,
    appEngine(),
    await currentOwner(request),
    serverEnv().APP_ORIGIN,
  )
