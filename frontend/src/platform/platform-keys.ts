import {
  approvePlatformKeyRequest,
  movePlatformKey,
  platformKeyCredentials,
  platformKeys,
  refusePlatformKeyRequest,
  removePlatformKey,
  setHouseholdPlatformKey,
  setPlatformKey,
  type DebridService,
  type Engine,
  type PlatformKey,
} from '@filmes/engine'
import type { OperationsRefusal, PlatformKeyNotice } from '#/content/operations'
import type {
  PlatformKeyAction,
  PlatformKeyStatuses,
} from '#/content/platform-keys'
import { debridStatus } from '../../server/debrid-account'
import { keySaved } from '../../server/debrid-clients'
import { appEngine, logEngineError } from './engine'
import {
  authorize,
  destination,
  identity,
  isResult,
  rejected,
  type Mutation,
  type Result,
} from './form-post'
import {
  cachedStatus,
  checkService,
  forgetServiceStatus,
  SYSTEM_CLOCK,
  type ServiceClock,
} from './household-services'

// The Chaves do Finder on Operações (#3448, ADR 0020). The engine refuses
// anyone but an admin on its own; a clear key leaves this file only to its
// own service.

export type { PlatformKeyAction }

/** Where the cached status of a Chave do Finder is kept, beside the Casas':
 * no Casa's slug has a colon. */
const scopeOf = (service: DebridService) => `finder:${service}`

/** The keys in their order; null for anyone but an admin, or when the engine
 * cannot answer. */
export async function platformKeysPage(
  engine: Pick<Engine, 'run'>,
): Promise<readonly PlatformKey[] | null> {
  const outcome = await engine.run(platformKeys)
  if (outcome.exitCode === 0) return outcome.output
  if (outcome.output.error.reason !== 'not_admin') logEngineError(outcome)
  return null
}

/** Each key's account as its service answers now; null as in
 * `platformKeysPage`. */
export async function platformKeyStatuses(
  engine: Pick<Engine, 'run'>,
  clock: ServiceClock,
): Promise<PlatformKeyStatuses | null> {
  const outcome = await engine.run(platformKeyCredentials)
  if (outcome.exitCode !== 0) {
    if (outcome.output.error.reason !== 'not_admin') logEngineError(outcome)
    return null
  }
  const each = await Promise.all(
    outcome.output.map(async ({ service, key }) => [
      service,
      key === null
        ? ({ state: 'unreadable' } as const)
        : await cachedStatus(
            scopeOf(service),
            'debrid',
            (signal) => debridStatus(service, key, signal),
            clock,
          ),
    ]),
  )
  return Object.fromEntries(each) as PlatformKeyStatuses
}

const keysBack = (query: string) =>
  destination(`/operacoes?${query}#chaves-do-finder`)
const casasBack = (query: string) =>
  destination(`/operacoes?${query}#reproducao`)

/** The write of each action, with what the page says of it. */
type Change = {
  write: Parameters<Engine['run']>[0]
  done: PlatformKeyNotice
}

function change(action: PlatformKeyAction): Change {
  switch (action.kind) {
    case 'save':
      return { write: setPlatformKey(action), done: 'chave-salva' }
    case 'move':
      return { write: movePlatformKey(action), done: 'chave-movida' }
    case 'remove':
      return { write: removePlatformKey(action), done: 'chave-removida' }
    case 'authorize':
      return {
        write: setHouseholdPlatformKey(action),
        done: action.enabled ? 'autorizada' : 'desautorizada',
      }
    case 'answer':
      return action.approve
        ? { write: approvePlatformKeyRequest(action), done: 'pedido-aprovado' }
        : { write: refusePlatformKeyRequest(action), done: 'pedido-recusado' }
  }
}

/** Why the key's service does not take it; null when it does. */
async function refusalOf(
  { service, key }: { service: DebridService; key: string },
  clock: ServiceClock,
): Promise<OperationsRefusal | null> {
  const { state } = await checkService(
    'debrid',
    (signal) => debridStatus(service, key, signal),
    clock,
  )
  if (state === 'active') return null
  return state === 'refused' ? 'chave-recusada' : 'servico-fora'
}

/** An admin saves, orders or removes a key, or lets a Casa use them, from
 * this site only. A key is kept only when its service takes it. */
export async function platformKeyAction(
  request: Pick<Mutation, 'headers'> & { action: PlatformKeyAction | null },
  owner: { admin: boolean } | null,
  engine: Pick<Engine, 'run'>,
  origin: string | undefined,
  clock: ServiceClock,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  if (!poster.admin) return rejected('Só para admin', 403)
  const { action } = request
  if (!action) return keysBack('erro=pedido')
  const back =
    action.kind === 'authorize' || action.kind === 'answer'
      ? casasBack
      : keysBack
  if (action.kind === 'save') {
    const refusal = await refusalOf(action, clock)
    if (refusal) return back(`erro=${refusal}`)
  }
  const { write, done } = change(action)
  const outcome = await engine.run(write)
  if (outcome.exitCode !== 0) {
    if (outcome.output.error.reason === 'playback_off')
      return back('erro=sem-reproducao')
    if (outcome.output.error.reason === 'key_request_answered')
      return back('erro=pedido-respondido')
    logEngineError(outcome)
    return back('erro=falha')
  }
  if (action.kind === 'save') keySaved(action)
  if ('service' in action)
    forgetServiceStatus(scopeOf(action.service), 'debrid')
  return back(`feito=${done}`)
}

export const appPlatformKeys = () => platformKeysPage(appEngine())
export const appPlatformKeyStatuses = () =>
  platformKeyStatuses(appEngine(), SYSTEM_CLOCK)

/** The forms' route for the app: the logged-in Dono, the process's engine. */
export async function servePlatformKeyAction(
  request: Pick<Mutation, 'http' | 'headers'> & {
    action: PlatformKeyAction | null
  },
) {
  const { owner, origin } = await identity(request.http)
  return platformKeyAction(request, owner, appEngine(), origin, SYSTEM_CLOCK)
}
