import type { PlatformKey } from '@filmes/engine'
import {
  HOUSEHOLDS,
  type DebridAccount,
  type DebridService,
  type ServiceStatus,
} from '@filmes/finder/administration'
import { createServerFn } from '@tanstack/react-start'
import { requestContext } from '#/platform/form-post'
import { submit } from './form-fields'
import { ownerMiddleware, requireAdmin } from './owner'

// The Chaves do Finder on Operações (#3448): what the page reads and what
// its forms post. No read gives a key.

export type { PlatformKey }

/** A key's account as its service answers now, or `unreadable`: the server's
 * secret changed and the key no longer opens. */
export type PlatformKeyStatus =
  | ServiceStatus<DebridAccount>
  | { state: 'unreadable' }
export type PlatformKeyStatuses = {
  [Service in DebridService]?: PlatformKeyStatus
}

export type PlatformKeyAction =
  | { kind: 'save'; service: DebridService; key: string }
  | { kind: 'move'; service: DebridService; by: -1 | 1 }
  | { kind: 'remove'; service: DebridService }
  | { kind: 'authorize'; household: string; enabled: boolean }

/** The keys in their order; null when they did not load. */
export const readPlatformKeys = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .handler(async ({ context }) => {
    requireAdmin(context.owner)
    const { appPlatformKeys } = await import('#/platform/platform-keys')
    return appPlatformKeys()
  })

/** Each key's account, read after the page: a service may take seconds. */
export const readPlatformKeyStatuses = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .handler(async ({ context }) => {
    requireAdmin(context.owner)
    const { appPlatformKeyStatuses } = await import('#/platform/platform-keys')
    return appPlatformKeyStatuses()
  })

const isService = (value: unknown): value is DebridService =>
  typeof value === 'string' &&
  Object.hasOwn(HOUSEHOLDS.page.debridServices, value)

type Fields = Record<'acao' | 'servico' | 'chave' | 'casa', string>

/** The action the fields ask for: `acao` and what it needs; null for what no
 * form of the page posts. */
function actionOf(fields: Partial<Fields> | null): PlatformKeyAction | null {
  const { acao, servico, chave, casa } = fields ?? {}
  if (acao === 'autorizar' || acao === 'desautorizar')
    return typeof casa === 'string' && casa
      ? { kind: 'authorize', household: casa, enabled: acao === 'autorizar' }
      : null
  if (!isService(servico)) return null
  switch (acao) {
    case 'salvar': {
      const key = typeof chave === 'string' ? chave.trim() : ''
      return key ? { kind: 'save', service: servico, key } : null
    }
    case 'subir':
      return { kind: 'move', service: servico, by: -1 }
    case 'descer':
      return { kind: 'move', service: servico, by: 1 }
    case 'remover':
      return { kind: 'remove', service: servico }
    default:
      return null
  }
}

const platformKeyMutation = createServerFn({ method: 'POST' })
  .validator(actionOf)
  .handler(async ({ data }) => {
    const { servePlatformKeyAction } = await import('#/platform/platform-keys')
    return servePlatformKeyAction({ ...requestContext(), action: data })
  })

/** Where the forms of the keys post. */
export const PLATFORM_KEYS_PATH = '/operacoes/chaves'
export const platformKeySubmit = submit(
  platformKeyMutation,
  (form) => Object.fromEntries(form) as Partial<Fields>,
)
