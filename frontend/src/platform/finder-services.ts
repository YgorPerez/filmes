import {
  isServiceId,
  SERVICE_IDS,
  type ServiceId,
} from '@filmes/engine/service-ids'
import type {
  AppServices,
  ServiceActDone,
  ServiceError,
  TvCodeState,
  TvServiceCode,
  TvServices,
} from '@filmes/finder/service-connections'
import type {
  AppVisitor,
  CodeAttempt,
  ConnectedService,
  ServiceIdentity,
} from './connected-service'
import { accessFailure } from './connected-service'
import { serverEnv } from './server-env'
import {
  answerCreate,
  answerStop,
  connectionOf,
  dismiss,
  forgetIts,
  identityServices,
  summaryOf,
  syncAsked,
  undoSends,
  withPatience,
  type StepDone,
} from './service-pages'

// The connected services in the app (#4231). The phone, signed in with her own Conta, does what `/servicos` does, by the same
// steps. The TV is nobody's: with her approval on her own Conta (`server/administration.ts`), it only says what is connected and
// connects a service that gives a code to type elsewhere. Who asks is settled before anything here runs.

const connectionTo = (service: ServiceId): ConnectedService | null =>
  connectionOf(service, serverEnv())

const waysOf = (service: ServiceId) => {
  const connection: ConnectedService | null = connectionTo(service)
  return connection?.ways ?? { login: 'page', code: false }
}

/** The phone's screen. */
export async function phoneServices(
  identity: ServiceIdentity,
): Promise<AppServices> {
  const { child, services } = await identityServices(identity)
  return {
    child,
    services: services.map((view) => ({
      ...view,
      login: waysOf(view.service).login,
    })),
  }
}

const text = (value: unknown) => (typeof value === 'string' ? value : null)

/** Whether she is a child, who connects and syncs nothing; null when the engine
 * did not say, and then nobody does. */
const isChild = async (person: string, service: ServiceId) =>
  (await summaryOf(person, service))?.child ?? null

async function disconnected(
  connection: ConnectedService,
  { person, email }: ServiceIdentity,
  service: ServiceId,
): Promise<StepDone> {
  try {
    const forgotten = await connection.disconnect({ person, email }, () =>
      forgetIts(person, service),
    )
    return forgotten ? {} : { erro: 'apagar' }
  } catch (error) {
    console.warn(`${service} disconnect failed: ${accessFailure(error)}`)
    return { erro: 'falha' }
  }
}

/** Her password there, typed on the phone. */
async function signedIn(
  connection: ConnectedService,
  visitor: AppVisitor,
  { consent, username, password }: Record<string, unknown>,
): Promise<StepDone> {
  if (consent !== true) return { erro: 'consentimento' }
  const erro = await connection.connectByPassword(visitor, {
    username,
    password,
  })
  if (erro !== null) return { erro }
  await withPatience(syncAsked(visitor.person))
  return {}
}

/** One step of hers. Nothing, for one the screen would no longer offer: it
 * comes back as it is. */
async function step(
  visitor: AppVisitor,
  service: ServiceId,
  body: Record<string, unknown>,
): Promise<StepDone> {
  const { person } = visitor
  const { action } = body
  // It may have come by a file, with nothing connected.
  if (action === 'dispensar') return dismiss(person, service, text(body.key))
  const connection = connectionTo(service)
  if (!connection) return {}
  // What she had from before she became a child's profile, she may take out.
  if (action === 'desconectar')
    return disconnected(connection, visitor, service)
  const child = await isChild(person, service)
  if (child !== false) return child === null ? { erro: 'falha' } : {}
  if (action === 'entrar') return signedIn(connection, visitor, body)
  if (!connection.connected(visitor)) return {}
  if (action === 'responder')
    return answerStop(person, service, text(body.stop), text(body.answer))
  if (action === 'criar')
    return answerCreate(person, service, text(body.answer), body.ids)
  if (action === 'desfazer') return undoSends(person, service)
  if (action !== 'sincronizar') return { erro: 'falha' }
  await withPatience(syncAsked(person))
  return {}
}

/** What she does on the phone: what came of it, or why not. */
export async function phoneServiceAct(
  visitor: AppVisitor,
  body: Record<string, unknown>,
): Promise<ServiceActDone | { readonly error: ServiceError }> {
  const service = text(body.service)
  if (service === null || !isServiceId(service)) return { error: 'falha' }
  const { feito, erro } = await step(visitor, service, body)
  if (erro) return { error: erro }
  return { notice: feito ?? null, page: await phoneServices(visitor) }
}

/** What the TV shows: no title, no number and no name of what waits. */
export async function tvServices(
  identity: ServiceIdentity,
): Promise<TvServices> {
  const { child, services } = await identityServices(identity)
  return {
    child,
    services: services.map(
      ({ service, way, connected, syncing, endsAt, endsSoon }) => ({
        service,
        way,
        connected,
        syncing,
        code: !child && way !== 'file' && waysOf(service).code,
        endsAt: endsSoon ? endsAt : null,
      }),
    ),
  }
}

/** A login by code that a TV has on its way. */
export interface TvCode {
  readonly service: ServiceId
  readonly attempt: CodeAttempt
  /** No question goes to the service before it. */
  next: number
  every: number
}

/** A code for `service`, or null: it gives none, or she may not connect it. */
export async function startTvCode(
  identity: ServiceIdentity,
  asked: unknown,
  now: number,
): Promise<TvCode | null> {
  const service = SERVICE_IDS.find((id) => id === asked)
  if (!service || (await isChild(identity.person, service)) !== false)
    return null
  const connection: ConnectedService | null = connectionTo(service)
  const attempt = await connection?.startCode(identity)
  return attempt
    ? { service, attempt, next: now + attempt.every, every: attempt.every }
    : null
}

export const shownCode = (
  { attempt: { code, page, link, until } }: TvCode,
  every: number,
): TvServiceCode => ({
  code,
  page,
  link,
  every,
  left: Math.max(0, until - Date.now()),
})

/** Whether she said yes to it by now. */
export async function askTvCode(
  visitor: AppVisitor,
  code: TvCode,
  now: number,
): Promise<TvCodeState> {
  // A TV that asks too soon would only have the service ask for more time.
  if (now < code.next) return 'waiting'
  code.next = now + code.every
  const connection: ConnectedService | null = connectionTo(code.service)
  if (!connection || (await isChild(visitor.person, code.service)) !== false)
    return 'over'
  const answer = await connection.askCode(visitor, code.attempt)
  if (answer === 'slow') {
    // RFC 8628: 5 seconds more, from here on.
    code.every += 5000
    code.next = now + code.every
    return 'waiting'
  }
  if (answer === 'connected') await withPatience(syncAsked(visitor.person))
  return answer
}

/** She left the TV's page before she said yes. */
export const dropTvCode = (
  identity: ServiceIdentity,
  { service, attempt }: TvCode,
) => {
  const connection: ConnectedService | null = connectionTo(service)
  return connection?.dropCode(identity, attempt)
}
