import { createServerFn } from '@tanstack/react-start'
import { within } from './form-fields'
import { ownerMiddleware, requireOwner } from './owner'

/** What a form did. */
const OPERATIONS_NOTICES = [
  'avaliando',
  'repetindo',
  'enviado',
  // A Casa let play, or stopped (#2610).
  'liberada',
  'bloqueada',
  // The Chaves do Finder and the Casas that may use them (#3448).
  'chave-salva',
  'chave-movida',
  'chave-removida',
  'autorizada',
  'desautorizada',
  // The answers to a Pedido da Chave do Finder (#4022).
  'pedido-aprovado',
  'pedido-recusado',
] as const
export type OperationsNotice = (typeof OPERATIONS_NOTICES)[number]
export type PlatformKeyNotice = Extract<
  OperationsNotice,
  `chave-${string}` | `pedido-${string}` | 'autorizada' | 'desautorizada'
>
export const isOperationsNotice = within(OPERATIONS_NOTICES)

/** Why a form did nothing. */
const OPERATIONS_REFUSALS = [
  'em-andamento',
  'sem-pasta',
  'pedido',
  'indisponivel',
  // The engine failed in a way waiting does not fix (#258).
  'falha',
  // A Chave do Finder its service did not take, or a Casa that plays nothing
  // authorized to use it (#3448).
  'chave-recusada',
  'servico-fora',
  'sem-reproducao',
  // A Pedido da Chave do Finder another admin answered first (#4022).
  'pedido-respondido',
] as const
export type OperationsRefusal = (typeof OPERATIONS_REFUSALS)[number]
/** What the sections of the keys and of the Casas say themselves. */
export type PlatformKeyRefusal = Extract<
  OperationsRefusal,
  'chave-recusada' | 'servico-fora' | 'sem-reproducao' | 'pedido-respondido'
>
export const isOperationsRefusal = within(OPERATIONS_REFUSALS)

/** The SQL a query asks the console for: the text, or undefined when there
 * is none. */
export const consultSql = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() !== '' ? value : undefined

/** The push banner of the Dono pages: the status while pushes keep failing,
 * for an admin; null for anyone else. */
export const readPushAlert = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .handler(async ({ context }) => {
    requireOwner(context.owner)
    const { appPushAlert } = await import('#/platform/operations')
    return appPushAlert(context.owner)
  })

/** Cached push alert query for `_owner` and `/filme/$id` so navigations
 * reuse the banner state for 60s without re-fetching. */
export const pushAlertQuery = {
  queryKey: ['push-alert'] as const,
  queryFn: () => readPushAlert(),
  staleTime: 60_000,
  revalidateIfStale: true,
}

/** Where Meu gosto's "Avisos neste aparelho" posts its changes (#582). */
export const PUSH_PATH = '/avisos/inscricao'

/** Where the Session link's "Quer um lembrete" posts (#583). */
export const LINK_PUSH_PATH = '/participar/avisos'

/** Where the browser reads the VAPID public key (#577). */
export const PUSH_KEY_PATH = '/avisos/chave'
