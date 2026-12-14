import { createServerFn } from '@tanstack/react-start'
import { within } from './form-fields'
import { ownerMiddleware, requireOwner, requireAdmin, pathSlug } from './owner'
import { getRequest, setResponseHeader } from '@tanstack/react-start/server'

// "Restaurar de um pacote" (#642), beside "Baixar meus dados" on Meu
// gosto: the upload posts to `RESTORE_PATH`, which comes back with the
// preview's token (`?restaurar=`), then with what the confirm did
// (`?restauro=`, `?restauro-erro=`). Shared by the page and the server.

export const RESTORE_PATH = '/meus-dados/restaurar'

/** Why a restore did not go through, in `?restauro-erro=`. */
const RESTORE_REFUSALS = [
  'sem-arquivo',
  'nao-e-pacote',
  'versao',
  'sem-conta',
  'expirou',
  'falha',
  'indisponivel',
] as const

export type RestoreRefusal = (typeof RESTORE_REFUSALS)[number]

/** A preview's token: what `crypto.randomUUID` gives. */
const TOKEN = /^[0-9a-f-]{36}$/u

/** Meu gosto's search params of the restore. */
export const restoreSearch = (search: Record<string, unknown>) => ({
  restaurar:
    typeof search.restaurar === 'string' && TOKEN.test(search.restaurar)
      ? search.restaurar
      : undefined,
  restauro: search.restauro === 'feito' ? ('feito' as const) : undefined,
  'restauro-erro': within(RESTORE_REFUSALS)(search['restauro-erro'])
    ? search['restauro-erro']
    : undefined,
})

/** What the package uploaded under `token` would bring, for her Conta;
 * null once it is gone. */
export const readRestorePreview = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((token: unknown) => (typeof token === 'string' ? token : ''))
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appRestorePreview } = await import('#/platform/account-delete')
    return appRestorePreview(data)
  })

/** What a form did. */
const OPERATIONS_NOTICES = ['avaliando', 'repetindo', 'enviado'] as const
export type OperationsNotice = (typeof OPERATIONS_NOTICES)[number]
export const isOperationsNotice = within(OPERATIONS_NOTICES)

/** Why a form did nothing. */
const OPERATIONS_REFUSALS = [
  'em-andamento',
  'sem-pasta',
  'pedido',
  'indisponivel',
  // The engine failed in a way waiting does not fix (#258).
  'falha',
] as const
export type OperationsRefusal = (typeof OPERATIONS_REFUSALS)[number]
export const isOperationsRefusal = within(OPERATIONS_REFUSALS)

/** The SQL a query asks the console for: the text, or undefined when there
 * is none. */
export const consultSql = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() !== '' ? value : undefined

/** What `/operacoes` shows (`operationsPage`), with the console's answer
 * when the query has `sql`. Only an admin: the page gate does not protect
 * a server function. */
export const readOperationsPage = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((data: unknown) => {
    const query = data as { sql?: unknown } | undefined
    return { sql: consultSql(query?.sql) }
  })
  .handler(async ({ context, data }) => {
    requireAdmin(context.owner)
    const { appOperationsPage } = await import('#/platform/operations')
    return appOperationsPage(data.sql)
  })

/** The evaluation's progress, which the page reads again while it runs. */
export const readEvaluationPanel = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .handler(async ({ context }) => {
    requireAdmin(context.owner)
    const { appEvaluationPanel } = await import('#/platform/operations')
    return appEvaluationPanel()
  })

/** The replay of the Sessions (#553), which the page reads again while
 * it runs in the admin worker (#1032). */
export const readReplayJob = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .handler(async ({ context }) => {
    requireAdmin(context.owner)
    const { appReplayJob } = await import('#/platform/operations')
    return appReplayJob()
  })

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

/** Meu gosto's "Avisos neste aparelho" (#582): the logged-in Dono's
 * browsers. Null when the engine cannot run. */
export const readPushSettings = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .handler(async ({ context }) => {
    requireOwner(context.owner)
    const { appPushSettings } = await import('#/platform/push')
    return appPushSettings(context.owner.person)
  })

// The Stremio add-on's parts of the pages (#698), read on the server: her
// ficha on her page, and her questions on the home. Apart from
// `stremio.ts`, which the server's add-on imports too.

/** Her Stremio ficha (`appStremioPanel`), as the logged-in Dono sees it. */
export const readStremioPanel = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(pathSlug)
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appStremioPanel } = await import('#/platform/stremio')
    return appStremioPanel(data, context.owner.person)
  })

export const readTraktPage = createServerFn({ method: 'GET' }).handler(
  async () => {
    const { traktPage } = await import('#/platform/trakt-page')
    setResponseHeader('Cache-Control', 'private, no-store')
    return traktPage(getRequest())
  },
)
